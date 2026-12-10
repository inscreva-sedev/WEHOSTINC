import mongoose from 'mongoose';
import ClientMeeting, { IClientMeeting } from '@/models/ClientMeeting';
import MeetingReminder from '@/models/MeetingReminder';
import { addAdminNotification } from '@/lib/notifications';
import { sendPushToAdmins } from '@/lib/pushService';
import { sendEmail } from '@/lib/sendgrid';
import { SITE_URL } from '@/lib/siteConfig';
import CommunicationLog from '@/lib/models/CommunicationLog';

export const MAPUTO_TIMEZONE = 'Africa/Maputo';

export const DEFAULT_REMINDER_OFFSETS = [
  { offsetMinutes: 1440, label: '24 horas antes' },
  { offsetMinutes: 600, label: '10 horas antes' },
  { offsetMinutes: 300, label: '5 horas antes' },
  { offsetMinutes: 60, label: '1 hora antes' },
  { offsetMinutes: 10, label: '10 minutos antes' },
] as const;

export function formatMaputoDateTime(dateInput: Date | string): string {
  const d = new Date(dateInput);
  return d.toLocaleString('pt-PT', {
    timeZone: MAPUTO_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Converte uma string de data/hora sem offset explícito (ex: input datetime-local "2026-12-11T15:00")
 * assumindo o fuso horário de Moçambique (Africa/Maputo, UTC+2).
 */
export function parseMaputoDateTime(dateInput: string | Date): Date {
  if (dateInput instanceof Date) return dateInput;
  const trimmed = String(dateInput || '').trim();
  if (!trimmed) return new Date(NaN);

  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  if (hasOffset) {
    return new Date(trimmed);
  }
  const normalized = trimmed.length === 16 ? `${trimmed}:00` : trimmed;
  return new Date(`${normalized}+02:00`);
}

/**
 * Cria, atualiza ou cancela os 5 lembretes persistentes na base de dados
 * (24h, 10h, 5h, 1h e 10m antes) para uma reunião.
 */
export async function syncMeetingReminders(
  meeting: Pick<IClientMeeting, '_id' | 'scheduledAt' | 'status' | 'timezone'>,
  options: { resetIfRescheduled?: boolean } = {}
) {
  const meetingObjectId =
    meeting._id instanceof mongoose.Types.ObjectId
      ? meeting._id
      : new mongoose.Types.ObjectId(String(meeting._id));

  if (meeting.status === 'cancelada' || meeting.status === 'concluida') {
    await MeetingReminder.updateMany(
      { meetingId: meetingObjectId, status: { $in: ['pending', 'processing'] } },
      { $set: { status: 'cancelled' } }
    );
    return;
  }

  const now = Date.now();
  const scheduledAtMs = new Date(meeting.scheduledAt).getTime();
  const tz = meeting.timezone || MAPUTO_TIMEZONE;

  for (const preset of DEFAULT_REMINDER_OFFSETS) {
    const scheduledFor = new Date(scheduledAtMs - preset.offsetMinutes * 60_000);
    // Se o horário do lembrete já passou há mais de 15 minutos, marcar como skipped para não disparar atrasado
    const isPastWindow = scheduledFor.getTime() < now - 15 * 60_000;
    const targetStatus = isPastWindow ? 'skipped' : 'pending';

    const existing = await MeetingReminder.findOne({
      meetingId: meetingObjectId,
      offsetMinutes: preset.offsetMinutes,
    });

    if (!existing) {
      await MeetingReminder.create({
        meetingId: meetingObjectId,
        offsetMinutes: preset.offsetMinutes,
        label: preset.label,
        scheduledFor,
        timezone: tz,
        status: targetStatus,
      });
    } else if (
      options.resetIfRescheduled ||
      existing.scheduledFor.getTime() !== scheduledFor.getTime() ||
      existing.status === 'cancelled'
    ) {
      await MeetingReminder.updateOne(
        { _id: existing._id },
        {
          $set: {
            scheduledFor,
            timezone: tz,
            label: preset.label,
            status: targetStatus,
            sentAt: undefined,
            errorMessage: undefined,
            channels: [],
            deliveryDetails: {},
          },
        }
      );
    }
  }
}

export async function cancelMeetingReminders(meetingId: string | mongoose.Types.ObjectId) {
  const id =
    meetingId instanceof mongoose.Types.ObjectId
      ? meetingId
      : new mongoose.Types.ObjectId(String(meetingId));

  await MeetingReminder.updateMany(
    { meetingId: id, status: { $in: ['pending', 'processing'] } },
    { $set: { status: 'cancelled' } }
  );
}

/**
 * Processa todos os lembretes pendentes cujo horário (Africa/Maputo) já chegou.
 * Usa claim atómico (status: 'pending' -> 'processing') para impedir duplicados.
 */
export async function processDueMeetingReminders() {
  const now = new Date();
  const staleCutoff = new Date(now.getTime() - 24 * 60 * 60_000);

  const candidates = await MeetingReminder.find({
    status: 'pending',
    scheduledFor: { $lte: now, $gte: staleCutoff },
  })
    .sort({ scheduledFor: 1 })
    .limit(50)
    .select('_id')
    .lean();

  let sentCount = 0;
  let cancelledCount = 0;
  let failedCount = 0;

  const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || 'info@wehosthere.com';

  for (const candidate of candidates) {
    // Claim atómico para evitar execuções paralelas duplicadas
    const reminder = await MeetingReminder.findOneAndUpdate(
      { _id: candidate._id, status: 'pending' },
      { $set: { status: 'processing' } },
      { new: true }
    );

    if (!reminder) continue;

    try {
      const meeting = await ClientMeeting.findById(reminder.meetingId).lean() as IClientMeeting | null;
      if (
        !meeting ||
        meeting.status === 'cancelada' ||
        meeting.status === 'concluida'
      ) {
        await MeetingReminder.updateOne(
          { _id: reminder._id },
          { $set: { status: 'cancelled' } }
        );
        cancelledCount++;
        continue;
      }

      const formattedTime = formatMaputoDateTime(meeting.scheduledAt);
      const title = `⏰ Lembrete (${reminder.label}): ${meeting.title}`;
      const message = `${meeting.clientName}${
        meeting.clientCompany ? ` (${meeting.clientCompany})` : ''
      } • ${formattedTime} (Maputo)`;

      const channels: string[] = [];
      const deliveryDetails: {
        adminNotificationId?: string;
        pushSentCount?: number;
        emailStatus?: string;
      } = {};

      // 1. Notificação no Painel Admin (MongoDB + SSE)
      const adminNotif = await addAdminNotification({
        title,
        message,
        type: 'system',
        link: '/admin/agenda',
        userName: meeting.clientName,
        userEmail: meeting.clientEmail || undefined,
        metadata: {
          meetingId: String(meeting._id),
          reminderId: String(reminder._id),
          offsetMinutes: reminder.offsetMinutes,
          label: reminder.label,
        },
      });
      channels.push('admin_notification');
      deliveryDetails.adminNotificationId = adminNotif.id;

      // 2. Notificação Push para dispositivos dos administradores
      try {
        const pushRes = await sendPushToAdmins({
          title,
          message,
          url: '/admin/agenda',
          tag: `meeting-reminder-${meeting._id}-${reminder.offsetMinutes}`,
        });
        channels.push('push');
        deliveryDetails.pushSentCount = pushRes.sentCount || 0;
      } catch (pushErr) {
        console.warn('[MeetingReminders] Falha no push:', pushErr);
      }

      // 3. E-mail de lembrete + Registo em CommunicationLog
      const emailSubject = `${title} - WEHOSTHERE`;
      const emailHtml = `
        <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
          <div style="background:linear-gradient(135deg,#2563eb,#4f46e5);padding:24px;text-align:center;color:#fff;">
            <h2 style="margin:0;font-size:20px;">⏰ Lembrete de Compromisso</h2>
            <p style="margin:6px 0 0;opacity:0.95;font-size:13px;font-weight:600;">${reminder.label} • Fuso horário Africa/Maputo</p>
          </div>
          <div style="padding:24px;color:#0f172a;">
            <p style="margin:0 0 12px;font-size:16px;font-weight:700;">${meeting.title}</p>
            <p style="margin:0 0 6px;font-size:14px;"><strong>Participante:</strong> ${meeting.clientName}${meeting.clientNationality ? ` (${meeting.clientNationality})` : ''}</p>
            ${meeting.clientCompany ? `<p style="margin:0 0 6px;font-size:14px;"><strong>Empresa:</strong> ${meeting.clientCompany}</p>` : ''}
            ${meeting.clientWebsite ? `<p style="margin:0 0 6px;font-size:14px;"><strong>Website:</strong> <a href="${meeting.clientWebsite}" style="color:#2563eb;">${meeting.clientWebsite}</a></p>` : ''}
            <p style="margin:0 0 6px;font-size:14px;"><strong>Data/Hora (Maputo):</strong> ${formattedTime} (${meeting.durationMinutes} min)</p>
            <p style="margin:0 0 6px;font-size:14px;"><strong>Formato:</strong> ${meeting.meetingType}</p>
            ${meeting.locationOrLink ? `<p style="margin:0 0 6px;font-size:14px;"><strong>Link/Local:</strong> ${meeting.locationOrLink}</p>` : ''}
            ${meeting.clientPhone ? `<p style="margin:0 0 6px;font-size:14px;"><strong>Telefone:</strong> ${meeting.clientPhone}</p>` : ''}
            ${meeting.notes ? `<p style="margin:12px 0 0;padding:12px;background:#f8fafc;border-radius:8px;font-size:13px;color:#475569;"><strong>Notas / Pauta:</strong> ${meeting.notes}</p>` : ''}
            <div style="margin-top:20px;text-align:center;">
              <a href="${SITE_URL}/admin/agenda" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:10px 20px;border-radius:10px;font-weight:700;font-size:14px;">Abrir Agenda no Painel</a>
            </div>
          </div>
        </div>
      `;

      let emailSentOk = false;
      let emailErrorMsg: string | null = null;
      try {
        const res = await sendEmail({
          to: adminEmail,
          subject: emailSubject,
          html: emailHtml,
        });
        emailSentOk = Boolean(res?.success !== false);
        if (!emailSentOk) {
          emailErrorMsg = res?.error || 'Falha ao enviar email';
        }
      } catch (emailErr: any) {
        emailErrorMsg = emailErr?.message || 'Erro ao enviar email';
      }

      channels.push('email');
      deliveryDetails.emailStatus = emailSentOk ? 'sent' : 'failed';

      await CommunicationLog.create({
        recipientEmail: adminEmail,
        recipientName: 'Administrador WEHOSTHERE',
        subject: emailSubject,
        body: message,
        channel: 'email',
        status: emailSentOk ? 'sent' : 'failed',
        isAutomatic: true,
        eventType: `meeting_reminder_${reminder.offsetMinutes}m`,
        sentAt: new Date(),
        error: emailErrorMsg,
      });

      await MeetingReminder.updateOne(
        { _id: reminder._id },
        {
          $set: {
            status: 'sent',
            sentAt: new Date(),
            channels,
            deliveryDetails,
          },
        }
      );

      // Atualizar flags de compatibilidade na reunião
      if (reminder.offsetMinutes === 1440) {
        await ClientMeeting.updateOne({ _id: meeting._id }, { $set: { dayReminderSent: true } });
      } else if (reminder.offsetMinutes <= 60) {
        await ClientMeeting.updateOne({ _id: meeting._id }, { $set: { reminderSent: true } });
      }

      sentCount++;
    } catch (err: any) {
      console.error('[MeetingReminders] Erro ao processar lembrete:', err);
      await MeetingReminder.updateOne(
        { _id: reminder._id },
        {
          $set: {
            status: 'failed',
            errorMessage: err?.message || 'Erro desconhecido',
          },
        }
      );
      failedCount++;
    }
  }

  return {
    checked: candidates.length,
    sentCount,
    cancelledCount,
    failedCount,
  };
}
