import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { processPendingOrderFollowUps } from '@/lib/orderFollowUp';
import { requireCronSecret } from '@/lib/serverAuth';

// Vercel Cron / Render Internal Cron
export async function GET(req: Request) {
  const cronAuthError = requireCronSecret(req);
  if (cronAuthError) return cronAuthError;

  try {
    await connectDB();
    const result = await processPendingOrderFollowUps();

    return NextResponse.json({
      success: true,
      ...result,
      message: `Follow-up processado: ${result.stage1Sent} (1h) + ${result.stage2Sent} (24h) enviados de ${result.checked} pedidos pendentes recentes.`,
    });
  } catch (error) {
    console.error('[Cron] Erro no job de follow-up de pedidos pendentes:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
