import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import OrderModel from '@/lib/models/Order';
import { sendOrderFollowUpEmail } from '@/lib/orderFollowUp';
import { requireAdmin } from '@/lib/serverAuth';

export async function POST(req: NextRequest) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    const body = await req.json().catch(() => ({}));
    const orderId = String(body.orderId || '').trim();
    const action = body.action === 'pause' || body.action === 'resume' ? body.action : 'send';

    if (!orderId) {
      return NextResponse.json({ error: 'orderId é obrigatório' }, { status: 400 });
    }

    await connectDB();
    const order = await OrderModel.findOne({ id: orderId });
    if (!order) {
      return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
    }

    if (action === 'pause') {
      order.followUpPaused = true;
      await order.save();
      return NextResponse.json({
        success: true,
        orderId: order.id,
        followUpCount: order.followUpCount || 0,
        lastFollowUpAt: order.lastFollowUpAt || null,
        followUpPaused: true,
      });
    }

    if (action === 'resume') {
      order.followUpPaused = false;
      await order.save();
      return NextResponse.json({
        success: true,
        orderId: order.id,
        followUpCount: order.followUpCount || 0,
        lastFollowUpAt: order.lastFollowUpAt || null,
        followUpPaused: false,
      });
    }

    if (order.status !== 'pending') {
      return NextResponse.json(
        { error: 'Apenas pedidos pendentes podem receber follow-up.' },
        { status: 400 }
      );
    }

    if (!order.clientEmail) {
      return NextResponse.json(
        { error: 'Este pedido não possui e-mail do cliente.' },
        { status: 400 }
      );
    }

    await sendOrderFollowUpEmail(order, 'manual');

    const currentCount = typeof order.followUpCount === 'number'
      ? order.followUpCount
      : order.cartRecoverySent
        ? 1
        : 0;
    const nextCount = Math.min(2, currentCount + 1);

    order.followUpCount = nextCount;
    order.lastFollowUpAt = new Date().toISOString();
    order.cartRecoverySent = true;
    await order.save();

    return NextResponse.json({
      success: true,
      orderId: order.id,
      followUpCount: order.followUpCount,
      lastFollowUpAt: order.lastFollowUpAt,
      followUpPaused: Boolean(order.followUpPaused),
    });
  } catch (error) {
    console.error('[Admin Order Follow-up] Erro:', error);
    return NextResponse.json({ error: 'Erro ao processar follow-up' }, { status: 500 });
  }
}
