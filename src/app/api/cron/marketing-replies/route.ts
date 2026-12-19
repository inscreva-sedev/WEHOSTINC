import { NextRequest, NextResponse } from 'next/server';
import { requireCronSecret } from '@/lib/serverAuth';
import {
  checkAndNotifyFollowupDueLeads,
  syncMarketingRepliesViaImap,
} from '@/lib/marketingReplyDetector';

export const maxDuration = 60;

async function handleCron(request: NextRequest) {
  const authError = requireCronSecret(request);
  if (authError) return authError;

  try {
    const [result, followupResult] = await Promise.all([
      syncMarketingRepliesViaImap(),
      checkAndNotifyFollowupDueLeads(),
    ]);

    return NextResponse.json({
      success: !result.error,
      ...result,
      followupReminder: followupResult,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[Cron Marketing Replies] Erro:', err);
    return NextResponse.json(
      { error: err?.message || 'Falha ao verificar respostas de marketing.' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleCron(request);
}

export async function POST(request: NextRequest) {
  return handleCron(request);
}
