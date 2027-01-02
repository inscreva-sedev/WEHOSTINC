import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { processPendingOrderFollowUps } from '@/lib/orderFollowUp';
import { processAbandonedCheckoutRecoveries } from '@/lib/abandonedCartProcessor';
import { requireCronSecret } from '@/lib/serverAuth';

// Vercel Cron / Render Internal Cron
export async function GET(req: Request) {
  const cronAuthError = requireCronSecret(req);
  if (cronAuthError) return cronAuthError;

  try {
    await connectDB();
    const [orderFollowUps, checkoutRecoveries] = await Promise.all([
      processPendingOrderFollowUps(),
      processAbandonedCheckoutRecoveries(),
    ]);

    return NextResponse.json({
      success: true,
      ...orderFollowUps,
      checkoutRecoveries,
      message: `Follow-up processado: ${orderFollowUps.stage1Sent} (1h) + ${orderFollowUps.stage2Sent} (24h) pedidos pendentes e ${checkoutRecoveries.processed} checkouts abandonados recuperados.`,
    });
  } catch (error) {
    console.error('[Cron] Erro no job de follow-up de pedidos pendentes:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
