import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { syncMarketingRepliesViaImap } from '@/lib/marketingReplyDetector';

export async function POST(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    const body = await req.json().catch(() => ({}));
    const result = await syncMarketingRepliesViaImap({
      email: body?.email,
      password: body?.password,
    });

    if (result.error) {
      return NextResponse.json(
        { success: false, error: result.error, result },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    console.error('[Admin Marketing Sync Replies] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao verificar respostas.' },
      { status: 500 }
    );
  }
}
