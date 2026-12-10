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

    // Resumo geral
    const allActive = await ClientMeeting.find({
      status: { $in: ['agendada', 'confirmada', 'adiada'] },
    })
      .select('scheduledAt status')
      .lean();

    const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    let todayCount = 0;
    let upcoming24hCount = 0;
    let overdueCount = 0;

    for (const m of allActive) {
      const d = new Date(m.scheduledAt);
      if (d >= startOfToday && d <= endOfToday) todayCount++;
      if (d >= now && d <= in24Hours) upcoming24hCount++;
      if (d < now) overdueCount++;
    }

    const completedCount = await ClientMeeting.countDocuments({ status: 'concluida' });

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
        totalActive: allActive.length,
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
