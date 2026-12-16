import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import OrderModel from '@/lib/models/Order';
import { rateLimit, getRateLimitIdentifier } from '@/lib/rateLimiter';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip') ||
      'unknown';
    const rl = rateLimit(getRateLimitIdentifier(clientIp, 'loja_track'), 30, 60_000);
    if (!rl.success) {
      return NextResponse.json(
        { success: false, error: 'Muitas consultas. Aguarde um momento.' },
        { status: 429 }
      );
    }

    const orderId = (req.nextUrl.searchParams.get('orderId') || '').trim().toUpperCase();
    const contact = (req.nextUrl.searchParams.get('contact') || '').trim().toLowerCase();

    if (!orderId || !contact) {
      return NextResponse.json(
        {
          success: false,
          error: 'Informe o código da encomenda (ex.: ORD-LOJA-...) e o seu e-mail ou telefone.',
        },
        { status: 400 }
      );
    }

    await connectDB();
    const order: any = await OrderModel.findOne({
      id: orderId,
      'metadata.type': 'store_order',
    }).lean();

    if (!order) {
      return NextResponse.json(
        { success: false, error: 'Encomenda não encontrada. Verifique o código informado.' },
        { status: 404 }
      );
    }

    const emailMatch = String(order.clientEmail || '').trim().toLowerCase() === contact;
    const contactDigits = contact.replace(/\D/g, '');
    const orderPhoneDigits = String(order.clientPhone || '').replace(/\D/g, '');
    const phoneMatch =
      contactDigits.length >= 7 &&
      orderPhoneDigits.length >= 7 &&
      orderPhoneDigits.slice(-9) === contactDigits.slice(-9);

    if (!emailMatch && !phoneMatch) {
      return NextResponse.json(
        {
          success: false,
          error: 'O e-mail ou telefone informado não corresponde a esta encomenda.',
        },
        { status: 403 }
      );
    }

    return NextResponse.json({
      success: true,
      order: {
        id: order.id,
        clientName: order.clientName,
        amount: Number(order.amount || 0),
        currency: order.currency || 'MZN',
        status: order.status,
        paymentMethod: order.paymentMethod,
        fulfillmentStatus: order.metadata?.fulfillmentStatus || 'awaiting_payment',
        city: order.metadata?.shipping?.city || '',
        items: Array.isArray(order.metadata?.items) ? order.metadata.items : [],
        whatsappUrl: order.metadata?.whatsappUrl || '',
        createdAt: order.createdAt,
        paidAt: order.paidAt || null,
      },
    });
  } catch (error) {
    console.error('[Loja Track GET] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Erro ao consultar o estado da encomenda.' },
      { status: 500 }
    );
  }
}
