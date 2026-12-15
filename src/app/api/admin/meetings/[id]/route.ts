import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/mongodb';
import { requireAdmin } from '@/lib/serverAuth';
import ClientMeeting from '@/models/ClientMeeting';
import MeetingReminder from '@/models/MeetingReminder';
import {
  cancelMeetingReminders,
  parseMaputoDateTime,
  syncMeetingReminders,
} from '@/lib/meetingReminders';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    await connectDB();
    const { id } = params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, error: 'ID de reunião inválido.' },
        { status: 400 }
      );
    }
    const body = await req.json();

    const existing = await ClientMeeting.findById(id);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Reunião não encontrada.' },
        { status: 404 }
      );
    }

    const allowedFields = [
      'title',
      'meetingCategory',
      'clientName',
      'clientNationality',
      'clientEmail',
      'clientPhone',
      'clientCompany',
      'clientWebsite',
      'durationMinutes',
      'meetingType',
      'locationOrLink',
      'status',
      'priority',
      'reminderMinutesBefore',
      'timePending',
      'notes',
      'outcomeNotes',
      'outcomeFeedback',
    ] as const;

    for (const field of allowedFields) {
      if (body[field] !== undefined) {
        (existing as any)[field] = body[field];
      }
    }

    let rescheduled = false;
    if (body.scheduledAt !== undefined) {
      const nextDate = parseMaputoDateTime(body.scheduledAt);
      if (Number.isNaN(nextDate.getTime())) {
        return NextResponse.json(
          { success: false, error: 'Data/hora inválida.' },
          { status: 400 }
        );
      }
      if (nextDate.getTime() !== new Date(existing.scheduledAt).getTime()) {
        const previousDate = new Date(existing.scheduledAt);
        const direction = nextDate.getTime() < previousDate.getTime() ? 'adiantada' : 'adiada';
        existing.scheduledAt = nextDate;
        existing.reminderSent = false;
        existing.dayReminderSent = false;
        existing.rescheduleCount = (existing.rescheduleCount || 0) + 1;
        existing.rescheduleHistory = [
          ...(existing.rescheduleHistory || []),
          {
            fromDate: previousDate,
            toDate: nextDate,
            direction,
            reason: body.rescheduleReason ? String(body.rescheduleReason).trim() : undefined,
            changedAt: new Date(),
            changedBy: auth.user.email,
          },
        ];
        rescheduled = true;
      }
    }

    await existing.save();
    await syncMeetingReminders(existing, { resetIfRescheduled: rescheduled });

    const reminders = await MeetingReminder.find({ meetingId: existing._id })
      .sort({ offsetMinutes: -1 })
      .lean();

    return NextResponse.json({
      success: true,
      meeting: {
        ...existing.toObject(),
        id: String(existing._id),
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
    });
  } catch (error: any) {
    console.error('[API Meetings PATCH] Erro:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Erro ao atualizar reunião' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    await connectDB();
    if (!mongoose.Types.ObjectId.isValid(params.id)) {
      return NextResponse.json(
        { success: false, error: 'ID de reunião inválido.' },
        { status: 400 }
      );
    }
    const deleted = await ClientMeeting.findByIdAndDelete(params.id);
    if (!deleted) {
      return NextResponse.json(
        { success: false, error: 'Reunião não encontrada.' },
        { status: 404 }
      );
    }

    await cancelMeetingReminders(params.id);
    await MeetingReminder.deleteMany({ meetingId: params.id });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[API Meetings DELETE] Erro:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Erro ao remover reunião' },
      { status: 500 }
    );
  }
}
