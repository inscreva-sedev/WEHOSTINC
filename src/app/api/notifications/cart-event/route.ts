import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { addAdminNotification } from '@/lib/notifications';
import { getSessionUser } from '@/lib/serverAuth';
import { getClientIp, getRateLimitIdentifier, rateLimit } from '@/lib/rateLimiter';

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rl = rateLimit(getRateLimitIdentifier(ip, 'cart_event'), 15, 60000);
    if (!rl.success) {
      return NextResponse.json({ success: false, error: 'Too many requests' }, { status: 429 });
    }

    const body = await req.json().catch(() => ({}));
    const rawProductName = String(body.productName || '').trim().slice(0, 140);
    const rawDomain = body.domain ? String(body.domain).trim().toLowerCase().slice(0, 120) : undefined;
    const rawProductId = body.productId ? String(body.productId).trim().slice(0, 64) : undefined;
    const stage = body.stage === 'checkout_step2' ? 'checkout_step2' : 'cart_added';
    const customerName = body.customerName ? String(body.customerName).trim().slice(0, 120) : undefined;
    const customerEmail = body.customerEmail ? String(body.customerEmail).trim().slice(0, 140) : undefined;
    const customerPhone = body.customerPhone ? String(body.customerPhone).trim().slice(0, 40) : undefined;
    const numericValue = Number(body.value);
    const value = Number.isFinite(numericValue) && numericValue >= 0 ? Math.min(numericValue, 10000000) : undefined;

    if (!rawProductName && !rawDomain) {
      return NextResponse.json({ success: false, error: 'productName or domain required' }, { status: 400 });
    }

    const sessionUser = await getSessionUser(req).catch(() => null);
    const userEmail = customerEmail || sessionUser?.email || undefined;
    const userName = customerName || sessionUser?.name || undefined;

    const itemLabel = rawProductName || `Domínio ${rawDomain}`;
    const valueText = value && value > 0 ? ` (${value.toLocaleString('pt-MZ')} MT)` : '';
    const contactParts = [customerPhone, userEmail].filter(Boolean).join(' · ');
    const whoText = userName
      ? `${userName}${contactParts ? ` (${contactParts})` : ''}`
      : userEmail
        ? `Utilizador (${contactParts || userEmail})`
        : `Visitante (${ip})`;

    await connectDB();

    if (stage === 'checkout_step2') {
      await addAdminNotification({
        title: `⚡ Checkout Passo 2: ${itemLabel}`,
        message: `${whoText} preencheu os dados e avançou para o pagamento de "${itemLabel}"${valueText}.`,
        type: 'cart_added',
        userEmail,
        userName,
        link: rawDomain ? '/admin/domain-search-logs?filter=checkout' : '/admin?tab=orders',
        metadata: {
          stage,
          productId: rawProductId,
          productName: itemLabel,
          domain: rawDomain,
          customerPhone,
          value,
          ip,
        },
      });

      try {
        const { sendPushToAdmins } = await import('@/lib/pushService');
        await sendPushToAdmins({
          title: `⚡ Cliente no Pagamento: ${itemLabel}`,
          message: `${whoText} avançou para escolher o método de pagamento${valueText}.`,
          url: '/admin?tab=orders',
          tag: `checkout-step2-${rawProductId || rawDomain || Date.now()}`,
        });
      } catch (pushErr) {
        console.warn('[Cart Event API] Falha não impeditiva ao disparar push:', pushErr);
      }

      return NextResponse.json({ success: true });
    }

    await addAdminNotification({
      title: `🛒 Adicionado ao carrinho: ${itemLabel}`,
      message: `${whoText} adicionou "${itemLabel}" ao carrinho${valueText}.`,
      type: 'cart_added',
      userEmail,
      userName,
      link: rawDomain ? '/admin/domain-search-logs?filter=checkout' : '/admin?tab=orders',
      metadata: {
        stage,
        productId: rawProductId,
        productName: itemLabel,
        domain: rawDomain,
        value,
        ip,
      },
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.warn('[Cart Event API] Erro não impeditivo:', err);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
