import { NextRequest, NextResponse } from 'next/server';
import { processAbandonedCheckoutRecoveries } from '@/lib/abandonedCartProcessor';
import { hasValidInternalAuth, requireAdmin, requireCronSecret } from '@/lib/serverAuth';

export async function POST(request: NextRequest) {
  if (!hasValidInternalAuth(request) && requireCronSecret(request) !== null) {
    const adminAuth = await requireAdmin(request);
    if (adminAuth.error) return adminAuth.error;
  }

  try {
    const summary = await processAbandonedCheckoutRecoveries();
    return NextResponse.json({
      success: true,
      ...summary,
    });
  } catch (error: any) {
    console.error('[Abandoned Cart Process] Fatal error:', error);
    return NextResponse.json(
      { error: 'Failed to process abandoned carts', details: error.message },
      { status: 500 }
    );
  }
}
