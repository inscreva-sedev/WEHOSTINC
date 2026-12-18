import { NextRequest, NextResponse } from 'next/server';
import { buildAgentCheckoutLink } from '@/lib/agentCommerce';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const result = await buildAgentCheckoutLink({
      type: body?.type,
      planId: body?.planId,
      domain: body?.domain,
      billingCycle: body?.billingCycle,
      productId: body?.productId,
      affiliateCode: body?.affiliateCode,
      coupon: body?.coupon,
    });

    if (!result.success) {
      return NextResponse.json(result, {
        status: 400,
        headers: { 'Access-Control-Allow-Origin': '*' },
      });
    }

    return NextResponse.json(result, {
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  } catch (error) {
    console.error('[Agent Checkout Link API Error]:', error);
    return NextResponse.json(
      { success: false, error: 'Erro ao gerar link de checkout.' },
      { status: 500 }
    );
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}
