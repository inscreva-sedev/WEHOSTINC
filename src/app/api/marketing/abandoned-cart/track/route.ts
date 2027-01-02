import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import AbandonedCart from '@/lib/models/AbandonedCart';
import User from '@/lib/models/User';
import { sendPushToAdmins } from '@/lib/pushService';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      action,
      userId,
      email,
      name,
      phone,
      checkoutUrl,
      items,
      metadata,
      abandonedOnExit,
    } = body;

    await connectDB();

    const cleanEmail = String(email || '').toLowerCase().trim();

    if (action === 'mark_recovered') {
      const filter: Record<string, unknown> = { status: 'active' };
      if (userId && cleanEmail) {
        filter.$or = [{ userId }, { userEmail: cleanEmail }];
      } else if (userId) {
        filter.userId = userId;
      } else if (cleanEmail) {
        filter.userEmail = cleanEmail;
      } else {
        return NextResponse.json({ success: true, recovered: 0 });
      }

      const res = await AbandonedCart.updateMany(filter, {
        $set: { status: 'recovered', recoveredAt: new Date() },
      });
      return NextResponse.json({ success: true, recovered: res.modifiedCount || 0 });
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'items are required' }, { status: 400 });
    }

    let resolvedUserId: string | undefined = userId ? String(userId) : undefined;
    let resolvedEmail = cleanEmail;
    let resolvedName = String(name || '').trim();

    if (resolvedUserId) {
      const user = await User.findById(resolvedUserId).select('email name').lean() as any;
      if (user) {
        resolvedEmail = resolvedEmail || String(user.email || '').toLowerCase().trim();
        resolvedName = resolvedName || String(user.name || '').trim();
      } else {
        resolvedUserId = undefined;
      }
    }

    if (!resolvedEmail || !EMAIL_REGEX.test(resolvedEmail)) {
      return NextResponse.json({ error: 'Valid email or userId is required' }, { status: 400 });
    }

    if (!resolvedName) {
      resolvedName = resolvedEmail.split('@')[0];
    }

    const totalAmount = items.reduce(
      (sum: number, item: any) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1),
      0
    );

    const existingCart = await AbandonedCart.findOne({
      status: 'active',
      ...(resolvedUserId ? { $or: [{ userId: resolvedUserId }, { userEmail: resolvedEmail }] } : { userEmail: resolvedEmail }),
    });

    let cart;
    if (existingCart) {
      existingCart.userEmail = resolvedEmail;
      existingCart.userName = resolvedName;
      if (resolvedUserId) existingCart.userId = resolvedUserId as any;
      if (phone) existingCart.phone = String(phone).trim();
      if (checkoutUrl) existingCart.checkoutUrl = String(checkoutUrl).trim();
      existingCart.items = items;
      existingCart.totalAmount = totalAmount;
      existingCart.lastActivity = new Date();
      existingCart.metadata = { ...(existingCart.metadata || {}), ...(metadata || {}) };
      await existingCart.save();
      cart = existingCart;
    } else {
      cart = await AbandonedCart.create({
        ...(resolvedUserId ? { userId: resolvedUserId } : {}),
        userEmail: resolvedEmail,
        userName: resolvedName,
        phone: String(phone || '').trim(),
        checkoutUrl: String(checkoutUrl || '').trim(),
        items,
        totalAmount,
        currency: 'MZN',
        status: 'active',
        lastActivity: new Date(),
        recoveryEmailsSent: 0,
        recoveryAttempts: 0,
        metadata: metadata || { source: 'checkout' },
      });
    }

    // Se o cliente saiu/voltou do checkout antes de concluir, avisar admins via Push (uma vez por carrinho)
    if (abandonedOnExit && !cart.adminAlertSent) {
      cart.adminAlertSent = true;
      await cart.save();
      const itemsLabel = items.map((i: any) => i.serviceName).filter(Boolean).join(' + ');
      try {
        await sendPushToAdmins({
          title: `Checkout Abandonado: ${itemsLabel || 'Serviço'}`,
          message: `${resolvedName} (${resolvedEmail}${phone ? ` · ${phone}` : ''}) saiu do checkout (${totalAmount} MT). Follow-up automático agendado!`,
          url: '/admin',
          tag: `abandoned-checkout-${cart._id}`,
        });
      } catch (pushErr) {
        console.warn('[AbandonedCart Track] Falha ao enviar push:', pushErr);
      }
    }

    return NextResponse.json({
      success: true,
      cart: {
        id: cart._id,
        items: cart.items,
        totalAmount: cart.totalAmount,
        status: cart.status,
        lastActivity: cart.lastActivity,
      },
    });
  } catch (error: any) {
    console.error('[Abandoned Cart Track] Error:', error);
    return NextResponse.json(
      { error: 'Failed to track abandoned cart', details: error.message },
      { status: 500 }
    );
  }
}
