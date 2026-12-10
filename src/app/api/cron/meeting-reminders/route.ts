import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { requireCronSecret } from '@/lib/serverAuth';
import { processDueMeetingReminders } from '@/lib/meetingReminders';

export const dynamic = 'force-dynamic';

/**
 * Cron: Lembretes automáticos persistentes de reuniões com clientes
 * Executa os lembretes agendados (24h, 10h, 5h, 1h, 10min antes) em Africa/Maputo.
 */
export async function GET(req: Request) {
  const cronAuthError = requireCronSecret(req);
  if (cronAuthError) return cronAuthError;

  try {
    await connectDB();
    const result = await processDueMeetingReminders();

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error('[Cron MeetingReminders] Erro:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Erro no cron de reuniões' },
      { status: 500 }
    );
  }
}
