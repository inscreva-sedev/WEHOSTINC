import { NextResponse } from 'next/server';
import { requireCronSecret } from '@/lib/serverAuth';
import { runDueMarketingFollowUps } from '@/lib/marketingFollowups';

export async function GET(request: Request) {
  const cronAuthError = requireCronSecret(request);
  if (cronAuthError) return cronAuthError;

  try {
    const summary = await runDueMarketingFollowUps(25);
    return NextResponse.json({ success: true, ...summary });
  } catch (err: any) {
    console.error('[Cron Marketing Followups] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao executar follow-ups.' },
      { status: 500 }
    );
  }
}
