import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { requireAdmin } from '@/lib/serverAuth';
import ClientMeeting from '@/models/ClientMeeting';
import MeetingReminder from '@/models/MeetingReminder';
import { addAdminNotification } from '@/lib/notifications';
import UserModel from '@/lib/models/User';
import ManualClientModel from '@/lib/models/ManualClient';
import {
  formatMaputoDateTime,
  MAPUTO_TIMEZONE,
  parseMaputoDateTime,
  syncMeetingReminders,
} from '@/lib/meetingReminders';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    await connectDB();

    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') || '';
    const search = (searchParams.get('search') || '').trim();
    const range = searchParams.get('range') || 'all';
    const includeClients = searchParams.get('includeClients') === 'true';

    const query: Record<string, unknown> = {};

    if (status && status !== 'all') {
      query.status = status;
    }

    const now = new Date();
    // Calcular início e fim do dia atual no fuso de Maputo (UTC+2)
    const maputoNow = new Date(now.getTime() + 2 * 60 * 60_000);
    const startOfToday = new Date(
      Date.UTC(maputoNow.getUTCFullYear(), maputoNow.getUTCMonth(), maputoNow.getUTCDate(), -2, 0, 0, 0)
    );
    const endOfToday = new Date(
      Date.UTC(maputoNow.getUTCFullYear(), maputoNow.getUTCMonth(), maputoNow.getUTCDate(), 21, 59, 59, 999)
    );

    if (range === 'today') {
      query.scheduledAt = { $gte: startOfToday, $lte: endOfToday };
    } else if (range === 'upcoming') {
      query.scheduledAt = { $gte: now };
    } else if (range === 'past') {
      query.scheduledAt = { $lt: now };
    }

    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      query.$or = [
        { title: regex },
        { clientName: regex },
        { clientEmail: regex },
        { clientPhone: regex },
        { clientCompany: regex },
        { clientNationality: regex },
        { clientWebsite: regex },
        { notes: regex },
      ];
    }

    const meetings = await ClientMeeting.find(query)
      .sort({ scheduledAt: 1 })
      .lean();

    const meetingIds = meetings.map((m: any) => m._id);
    const reminders = meetingIds.length
      ? await MeetingReminder.find({ meetingId: { $in: meetingIds } })
          .sort({ offsetMinutes: -1 })
          .lean()
      : [];

    const remindersByMeeting = new Map<string, any[]>();
    for (const r of reminders as any[]) {
      const key = String(r.meetingId);
      if (!remindersByMeeting.has(key)) remindersByMeeting.set(key, []);
      remindersByMeeting.get(key)!.push({
        id: String(r._id),
        offsetMinutes: r.offsetMinutes,
        label: r.label,
        scheduledFor: r.scheduledFor,
        status: r.status,
        sentAt: r.sentAt,
        channels: r.channels || [],
        errorMessage: r.errorMessage,
      });
    }

    // Resumo geral e Relatório de Desempenho
    const [allMeetings, reminderStatsRaw] = await Promise.all([
      ClientMeeting.find({})
        .select('title clientName clientCompany scheduledAt timePending status outcomeFeedback outcomeNotes')
        .sort({ scheduledAt: -1 })
        .lean(),
      MeetingReminder.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    let todayCount = 0;
    let upcoming24hCount = 0;
    let overdueCount = 0;
    let completedCount = 0;
    let cancelledCount = 0;
    let postponedCount = 0;
    let advancedCount = 0;
    let scheduledOrConfirmedCount = 0;
    let timePendingCount = 0;

    const feedbackCounts = {
      sucesso: 0,
      atrasou_cliente: 0,
      atrasou_admin: 0,
      nao_compareceu: 0,
      parcial: 0,
      sem_feedback: 0,
    };

    const overdueMeetings: Array<{
      id: string;
      title: string;
      clientName: string;
      clientCompany?: string;
      scheduledAt: string;
      minutesOverdue: number;
    }> = [];

    const delayedFeedbackMeetings: Array<{
      id: string;
      title: string;
      clientName: string;
      clientCompany?: string;
      scheduledAt: string;
      outcomeFeedback: string;
    }> = [];

    for (const m of allMeetings as any[]) {
      const d = new Date(m.scheduledAt);
      const isActive =
        m.status === 'agendada' ||
        m.status === 'confirmada' ||
        m.status === 'adiada' ||
        m.status === 'adiantada';

      if (m.timePending && isActive) {
        timePendingCount++;
      }

      if (isActive) {
        scheduledOrConfirmedCount++;
        if (d >= startOfToday && d <= endOfToday) todayCount++;
        if (d >= now && d <= in24Hours) upcoming24hCount++;
        if (d < now && !m.timePending) {
          overdueCount++;
          overdueMeetings.push({
            id: String(m._id),
            title: m.title,
            clientName: m.clientName,
            clientCompany: m.clientCompany,
            scheduledAt: m.scheduledAt,
            minutesOverdue: Math.max(1, Math.round((now.getTime() - d.getTime()) / 60000)),
          });
        }
      } else if (m.status === 'concluida') {
        completedCount++;
        const fb = m.outcomeFeedback as keyof typeof feedbackCounts | undefined;
        if (fb && fb in feedbackCounts) {
          feedbackCounts[fb]++;
          if (fb === 'atrasou_cliente' || fb === 'atrasou_admin' || fb === 'nao_compareceu') {
            delayedFeedbackMeetings.push({
              id: String(m._id),
              title: m.title,
              clientName: m.clientName,
              clientCompany: m.clientCompany,
              scheduledAt: m.scheduledAt,
              outcomeFeedback: fb,
            });
          }
        } else {
          // Concluída sem feedback explícito conta como sucesso padrão
          feedbackCounts.sem_feedback++;
        }
      } else if (m.status === 'cancelada') {
        cancelledCount++;
      }

      if (m.status === 'adiada') {
        postponedCount++;
      } else if (m.status === 'adiantada') {
        advancedCount++;
      }
    }

    const totalFinishedOrDue = completedCount + cancelledCount + overdueCount;
    const successRate =
      totalFinishedOrDue > 0 ? Math.round((completedCount / totalFinishedOrDue) * 100) : 100;

    const totalWithOutcomeOrOverdue = completedCount + overdueCount;
    const delayedTotal =
      overdueCount +
      feedbackCounts.atrasou_admin +
      feedbackCounts.atrasou_cliente +
      feedbackCounts.nao_compareceu;
    const punctualityRate =
      totalWithOutcomeOrOverdue > 0
        ? Math.max(
            0,
            Math.round(((totalWithOutcomeOrOverdue - delayedTotal) / totalWithOutcomeOrOverdue) * 100)
          )
        : 100;

    const reminderStats = {
      pending: 0,
      sent: 0,
      cancelled: 0,
      skipped: 0,
      failed: 0,
    };
    for (const row of reminderStatsRaw as Array<{ _id: string; count: number }>) {
      if (row._id in reminderStats) {
        (reminderStats as any)[row._id] = row.count;
      }
    }

    let healthStatus: 'excelente' | 'bom' | 'atencao' = 'excelente';
    let headline = 'A sua agenda está em excelente ritmo e sem atrasos!';
    const recommendations: string[] = [];

    if (overdueCount > 0 || punctualityRate < 70 || successRate < 65) {
      healthStatus = 'atencao';
      headline =
        overdueCount > 0
          ? `Atenção: tem ${overdueCount} compromisso(s) atrasado(s) ou sem fecho.`
          : 'Há atrasos ou cancelamentos que merecem atenção.';
    } else if (postponedCount > 0 || timePendingCount > 0 || successRate < 85) {
      healthStatus = 'bom';
      headline = 'Bom desempenho geral, com alguns pontos para alinhar.';
    }

    if (overdueCount > 0) {
      recommendations.push(
        `Conclua ou reagende os ${overdueCount} compromisso(s) que já passaram da hora.`
      );
    }
    if (timePendingCount > 0) {
      recommendations.push(
        `Defina a hora exata de ${timePendingCount} reunião(ões) marcada(s) como "Hora por marcar".`
      );
    }
    if (feedbackCounts.atrasou_admin > 0) {
      recommendations.push(
        `Registou ${feedbackCounts.atrasou_admin} atraso(s) seu(s). Considere usar o lembrete de 1 hora antes para preparação.`
      );
    }
    if (feedbackCounts.atrasou_cliente > 0) {
      recommendations.push(
        `Houve ${feedbackCounts.atrasou_cliente} atraso(s) de cliente(s). Envie confirmação rápida pelo botão WhatsApp antes da reunião.`
      );
    }
    if (recommendations.length === 0) {
      recommendations.push(
        'Excelente consistência! Continue a registar o feedback pós-reunião para manter o histórico preciso.'
      );
    }

    let clients: Array<{ name: string; email?: string; phone?: string; source: string }> = [];
    if (includeClients) {
      const [users, manualClients] = await Promise.all([
        UserModel.find({ role: { $ne: 'super_admin' } })
          .select('name email phone')
          .limit(200)
          .lean(),
        ManualClientModel.find({})
          .select('name email phone')
          .limit(200)
          .lean(),
      ]);

      const seen = new Set<string>();
      for (const u of users as Array<{ name?: string; email?: string; phone?: string }>) {
        const key = (u.email || u.name || '').toLowerCase();
        if (key && !seen.has(key)) {
          seen.add(key);
          clients.push({ name: u.name || u.email || 'Cliente', email: u.email, phone: u.phone, source: 'conta' });
        }
      }
      for (const mc of manualClients as Array<{ name?: string; email?: string; phone?: string }>) {
        const key = (mc.email || mc.name || '').toLowerCase();
        if (key && !seen.has(key)) {
          seen.add(key);
          clients.push({ name: mc.name || mc.email || 'Cliente', email: mc.email, phone: mc.phone, source: 'manual' });
        }
      }
      clients.sort((a, b) => a.name.localeCompare(b.name));
    }

    return NextResponse.json({
      success: true,
      meetings: meetings.map((m: any) => ({
        ...m,
        id: String(m._id),
        reminders: remindersByMeeting.get(String(m._id)) || [],
      })),
      summary: {
        todayCount,
        upcoming24hCount,
        overdueCount,
        completedCount,
        totalActive: scheduledOrConfirmedCount,
      },
      report: {
        totalMeetings: allMeetings.length,
        completedCount,
        cancelledCount,
        postponedCount,
        advancedCount,
        overdueCount,
        timePendingCount,
        activeCount: scheduledOrConfirmedCount,
        successRate,
        punctualityRate,
        healthStatus,
        headline,
        recommendations,
        feedbackCounts,
        overdueMeetings,
        delayedFeedbackMeetings,
        reminderStats,
      },
      ...(includeClients ? { clients } : {}),
    });
  } catch (error: any) {
    console.error('[API Meetings GET] Erro:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Erro ao carregar reuniões' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    await connectDB();
    const body = await req.json();

    const title = String(body.title || '').trim();
    const clientName = String(body.clientName || '').trim();
    const scheduledAtRaw = body.scheduledAt;

    if (!title || !clientName || !scheduledAtRaw) {
      return NextResponse.json(
        { success: false, error: 'Título, nome do cliente e data/hora são obrigatórios.' },
        { status: 400 }
      );
    }

    const scheduledAt = parseMaputoDateTime(scheduledAtRaw);
    if (Number.isNaN(scheduledAt.getTime())) {
      return NextResponse.json(
        { success: false, error: 'Data/hora inválida.' },
        { status: 400 }
      );
    }

    const meeting = await ClientMeeting.create({
      title,
      meetingCategory: body.meetingCategory || 'reuniao_empresarial',
      clientName,
      clientNationality: body.clientNationality ? String(body.clientNationality).trim() : undefined,
      clientEmail: body.clientEmail ? String(body.clientEmail).trim().toLowerCase() : undefined,
      clientPhone: body.clientPhone ? String(body.clientPhone).trim() : undefined,
      clientCompany: body.clientCompany ? String(body.clientCompany).trim() : undefined,
      clientWebsite: body.clientWebsite ? String(body.clientWebsite).trim() : undefined,
      scheduledAt,
      timePending: Boolean(body.timePending),
      timezone: MAPUTO_TIMEZONE,
      durationMinutes: Number(body.durationMinutes) || 30,
      meetingType: body.meetingType || 'online',
      locationOrLink: body.locationOrLink ? String(body.locationOrLink).trim() : undefined,
      status: body.status || 'agendada',
      priority: body.priority || 'normal',
      reminderMinutesBefore:
        body.reminderMinutesBefore !== undefined ? Number(body.reminderMinutesBefore) : 10,
      notes: body.notes ? String(body.notes).trim() : undefined,
      createdBy: auth.user.email,
    });

    // Programar automaticamente os 5 lembretes (24h, 10h, 5h, 1h, 10m antes)
    await syncMeetingReminders(meeting);

    const formattedDate = formatMaputoDateTime(scheduledAt);

    await addAdminNotification({
      title: `📅 Compromisso agendado: ${title}`,
      message: `${clientName}${meeting.clientCompany ? ` (${meeting.clientCompany})` : ''} • ${formattedDate} (Maputo)`,
      type: 'system',
      link: '/admin/agenda',
      userName: clientName,
      userEmail: meeting.clientEmail || undefined,
    });

    const reminders = await MeetingReminder.find({ meetingId: meeting._id })
      .sort({ offsetMinutes: -1 })
      .lean();

    return NextResponse.json(
      {
        success: true,
        meeting: {
          ...meeting.toObject(),
          id: String(meeting._id),
          reminders: reminders.map((r: any) => ({
            id: String(r._id),
            offsetMinutes: r.offsetMinutes,
            label: r.label,
            scheduledFor: r.scheduledFor,
            status: r.status,
            sentAt: r.sentAt,
            channels: r.channels || [],
          })),
        },
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('[API Meetings POST] Erro:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Erro ao agendar reunião' },
      { status: 500 }
    );
  }
}
