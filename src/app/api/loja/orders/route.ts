import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { connectDB } from '@/lib/mongodb';
import OrderModel from '@/lib/models/Order';
import { StoreProductModel, ensureDefaultStoreData } from '@/lib/models/StoreProduct';
import { rateLimit, getRateLimitIdentifier } from '@/lib/rateLimiter';
import { requireAdmin } from '@/lib/serverAuth';

export const dynamic = 'force-dynamic';

interface OrderItemInput {
  productId: string;
  quantity: number;
}

const WEHOST_WHATSAPP_NUMBER = (process.env.WEHOST_WHATSAPP_NUMBER || '258847877405').replace(/\D/g, '');

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  vpay: 'VPay (M-Pesa / e-Mola / Cartão)',
  card: 'Cartão Bancário (Stripe)',
  mpesa: 'M-Pesa Direto (Push USSD)',
  emola: 'e-Mola',
  bank_transfer: 'Transferência Bancária / Comprovativo',
  cash_on_delivery: 'Pagamento na Entrega (Maputo/Matola)',
};

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildStoreOrderWhatsAppMessage(params: {
  orderId: string;
  paymentMethod: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  address: string;
  notes: string;
  mapsUrl?: string;
  items: Array<{ name: string; quantity: number; unitPriceMzn: number; subtotalMzn: number }>;
  totalMzn: number;
}): string {
  const itemsLines = params.items
    .map(
      (i) =>
        `- ${i.quantity}x ${i.name} - ${i.subtotalMzn.toLocaleString('pt-MZ')} MZN`
    )
    .join('\n');

  const lines = [
    `*NOVA ENCOMENDA - LOJA WEHOSTHERE*`,
    `--------------------------------`,
    `*Pedido:* ${params.orderId}`,
    `*Pagamento:* ${PAYMENT_METHOD_LABELS[params.paymentMethod] || params.paymentMethod}`,
    `*Total:* ${params.totalMzn.toLocaleString('pt-MZ')} MZN`,
    ``,
    `*Produtos:*`,
    itemsLines,
    ``,
    `*Dados do Cliente:*`,
    `- Nome: ${params.name}`,
    `- E-mail: ${params.email}`,
    `- Telefone/WhatsApp: ${params.phone}`,
    ``,
    `*Entrega:*`,
    `- Província: ${params.city}`,
    `- Endereço: ${params.address}`,
    ...(params.mapsUrl ? [`- Mapa GPS: ${params.mapsUrl}`] : []),
    ...(params.notes ? [`- Observações: ${params.notes}`] : []),
    `--------------------------------`,
    `Enviado via wehosthere.com/loja`,
  ];

  return lines.join('\n');
}

async function dispatchWhatsAppServerNotification(text: string): Promise<boolean> {
  // 1. Webhook customizado (ex.: Evolution API / n8n / Zapier / bot próprio)
  const webhookUrl = process.env.WHATSAPP_WEBHOOK_URL?.trim();
  if (webhookUrl) {
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: WEHOST_WHATSAPP_NUMBER,
          message: text,
          source: 'wehosthere_loja',
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) return true;
    } catch (err) {
      console.warn('[Loja WhatsApp Webhook] Falha não impeditiva:', err);
    }
  }

  // 2. Meta WhatsApp Cloud API (se configurado no .env)
  const cloudToken = process.env.WHATSAPP_CLOUD_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (cloudToken && phoneNumberId) {
    try {
      const res = await fetch(
        `https://graph.facebook.com/v19.0/${phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cloudToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: WEHOST_WHATSAPP_NUMBER,
            type: 'text',
            text: { body: text },
          }),
          signal: AbortSignal.timeout(8000),
        }
      );
      if (res.ok) return true;
    } catch (err) {
      console.warn('[Loja WhatsApp Cloud API] Falha não impeditiva:', err);
    }
  }

  return false;
}

export async function POST(req: NextRequest) {
  try {
    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip') ||
      'unknown';
    const rl = rateLimit(getRateLimitIdentifier(clientIp, 'loja_order'), 20, 60_000);
    if (!rl.success) {
      return NextResponse.json(
        { success: false, error: 'Muitas tentativas. Aguarde um momento.' },
        { status: 429 }
      );
    }

    const body = await req.json();
    const customer = body?.customer || {};
    const requestedMethod = String(body?.paymentMethod || 'vpay').trim().toLowerCase();
    const allowedMethods = new Set([
      'vpay',
      'card',
      'mpesa',
      'emola',
      'bank_transfer',
      'cash_on_delivery',
    ]);
    const paymentMethod = allowedMethods.has(requestedMethod) ? requestedMethod : 'vpay';

    const name = String(customer.name || '').trim();
    const email = String(customer.email || '').trim().toLowerCase();
    const phone = String(customer.phone || '').trim();
    const city = String(customer.city || '').trim();
    const address = String(customer.address || '').trim();
    const notes = String(customer.notes || '').trim();
    const rawCoords = customer.coords;
    const coords =
      rawCoords &&
      Number.isFinite(Number(rawCoords.lat)) &&
      Number.isFinite(Number(rawCoords.lng))
        ? { lat: Number(rawCoords.lat), lng: Number(rawCoords.lng) }
        : undefined;
    const mapsUrl = coords
      ? `https://www.google.com/maps?q=${coords.lat},${coords.lng}`
      : typeof customer.mapsUrl === 'string' && customer.mapsUrl.startsWith('https://www.google.com/maps')
      ? customer.mapsUrl
      : undefined;

    if (!name || name.length < 2) {
      return NextResponse.json(
        { success: false, error: 'Por favor, informe o seu nome completo.' },
        { status: 400 }
      );
    }
    if (!email || !email.includes('@')) {
      return NextResponse.json(
        { success: false, error: 'Por favor, informe um e-mail válido.' },
        { status: 400 }
      );
    }
    if (!phone || phone.length < 7) {
      return NextResponse.json(
        { success: false, error: 'Por favor, informe um número de telefone/WhatsApp válido.' },
        { status: 400 }
      );
    }
    if (!city || !address) {
      return NextResponse.json(
        { success: false, error: 'Cidade e endereço de entrega são obrigatórios.' },
        { status: 400 }
      );
    }

    const rawItems: OrderItemInput[] = Array.isArray(body?.items) ? body.items : [];
    if (rawItems.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Adicione pelo menos um produto à sua encomenda.' },
        { status: 400 }
      );
    }

    await connectDB();
    await ensureDefaultStoreData();

    const productIds = rawItems.map((i) => String(i.productId || '').trim()).filter(Boolean);
    const dbProducts = await StoreProductModel.find({
      id: { $in: productIds },
      active: true,
    }).lean();

    const productMap = new Map(dbProducts.map((p: any) => [String(p.id), p]));

    let totalMzn = 0;
    const verifiedItems: Array<{
      productId: string;
      name: string;
      quantity: number;
      unitPriceMzn: number;
      subtotalMzn: number;
    }> = [];

    for (const item of rawItems) {
      const pid = String(item.productId || '').trim();
      const qty = Math.max(1, Math.min(50, Math.floor(Number(item.quantity) || 1)));
      const product: any = productMap.get(pid);

      if (!product) {
        return NextResponse.json(
          { success: false, error: `Produto não encontrado ou indisponível (${pid}).` },
          { status: 400 }
        );
      }

      if (typeof product.stock === 'number' && product.stock < qty) {
        return NextResponse.json(
          {
            success: false,
            error: `Stock insuficiente para "${product.name}". Disponível: ${product.stock}.`,
          },
          { status: 400 }
        );
      }

      const unitPrice = Number(product.priceMzn);
      const subtotal = unitPrice * qty;
      totalMzn += subtotal;

      verifiedItems.push({
        productId: pid,
        name: String(product.name),
        quantity: qty,
        unitPriceMzn: unitPrice,
        subtotalMzn: subtotal,
      });
    }

    const orderId = `ORD-LOJA-${Date.now().toString().slice(-6)}${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const serviceName =
      verifiedItems.length === 1
        ? `Loja: ${verifiedItems[0].name} (x${verifiedItems[0].quantity})`
        : `Loja WEHOSTHERE (${verifiedItems.length} produtos)`;

    const whatsappMessage = buildStoreOrderWhatsAppMessage({
      orderId,
      paymentMethod,
      name,
      email,
      phone,
      city,
      address,
      notes,
      mapsUrl,
      items: verifiedItems,
      totalMzn,
    });
    const whatsappUrl = `https://wa.me/${WEHOST_WHATSAPP_NUMBER}?text=${encodeURIComponent(
      whatsappMessage
    )}`;

    const nowIso = new Date().toISOString();
    await OrderModel.create({
      id: orderId,
      reference: orderId,
      clientName: name,
      clientEmail: email,
      clientPhone: phone,
      serviceName,
      amount: totalMzn,
      currency: 'MZN',
      valorFaturado: 0,
      valorPorFaturar: totalMzn,
      paymentMethod,
      status: 'pending',
      metadata: {
        type: 'store_order',
        logisticsReady: true,
        fulfillmentStatus: 'awaiting_payment',
        stockDeducted: false,
        whatsappUrl,
        items: verifiedItems,
        shipping: {
          city,
          address,
          notes,
          ...(coords ? { coords } : {}),
          ...(mapsUrl ? { mapsUrl } : {}),
        },
      },
      createdAt: nowIso,
    });

    // Aguardar todas as notificações em paralelo antes de responder (essencial na Vercel Serverless para não cortar e-mails/push)
    const methodLabel = PAYMENT_METHOD_LABELS[paymentMethod] || paymentMethod;
    const itemsRowsHtml = verifiedItems
      .map(
        (i) =>
          `<tr><td style="padding:8px 0;border-bottom:1px solid #f3f4f6;">${i.quantity}× ${escapeHtml(i.name)}</td><td style="padding:8px 0;border-bottom:1px solid #f3f4f6;text-align:right;font-weight:700;">${i.subtotalMzn.toLocaleString('pt-MZ')} MZN</td></tr>`
      )
      .join('');

    await Promise.allSettled([
      // 1. Notificação no Centro de Notificações (sino) do Painel Admin
      (async () => {
        const { addAdminNotification } = await import('@/lib/notifications');
        await addAdminNotification({
          title: `🛒 Nova Encomenda Loja: ${orderId}`,
          message: `${name} (${phone}) · ${serviceName} · ${totalMzn.toLocaleString('pt-MZ')} MZN · ${city} (${methodLabel})`,
          type: 'order_new',
          userEmail: email,
          userName: name,
          link: '/admin/loja',
        });
      })(),

      // 2. Push notification para os Admins
      (async () => {
        const { sendPushToAdmins } = await import('@/lib/pushService');
        await sendPushToAdmins({
          title: '🛒 Nova Encomenda na Loja',
          message: `${name} (${phone}) - ${totalMzn.toLocaleString('pt-MZ')} MZN • ${city}`,
          url: '/admin/loja',
          tag: `loja-order-${orderId}`,
        });
      })(),

      // 3. WhatsApp server-side (se webhook/Cloud API configurado)
      dispatchWhatsAppServerNotification(whatsappMessage),

      // 4. E-mail de alerta para a equipa / Admin
      (async () => {
        const { sendEmail, WEHOSTHERE_EMAIL_BANNER } = await import('@/lib/sendgrid');
        const adminEmail = process.env.ADMIN_ALERT_EMAIL || 'info@wehosthere.com';
        await sendEmail({
          to: adminEmail,
          subject: `🛒 Nova Encomenda ${orderId} - ${totalMzn.toLocaleString('pt-MZ')} MZN (${name})`,
          html: `<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
            ${WEHOSTHERE_EMAIL_BANNER}
            <div style="padding:24px;color:#111827;font-size:14px;line-height:1.6;">
              <h2 style="margin:0 0 12px;font-size:18px;">Nova Encomenda na Loja WEHOSTHERE</h2>
              <p style="margin:0 0 16px;"><strong>Pedido:</strong> ${escapeHtml(orderId)} &nbsp;|&nbsp; <strong>Método:</strong> ${escapeHtml(methodLabel)}</p>
              <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">${itemsRowsHtml}</table>
              <p style="font-size:16px;font-weight:800;margin:0 0 16px;">Total: ${totalMzn.toLocaleString('pt-MZ')} MZN</p>
              <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:14px;margin-bottom:16px;">
                <p style="margin:0 0 6px;"><strong>Cliente:</strong> ${escapeHtml(name)}</p>
                <p style="margin:0 0 6px;"><strong>E-mail:</strong> ${escapeHtml(email)}</p>
                <p style="margin:0 0 6px;"><strong>Telefone / WhatsApp:</strong> ${escapeHtml(phone)}</p>
                <p style="margin:0 0 6px;"><strong>Província:</strong> ${escapeHtml(city)}</p>
                <p style="margin:0;"><strong>Endereço:</strong> ${escapeHtml(address)}${mapsUrl ? `<br/><strong>Mapa GPS:</strong> <a href="${mapsUrl}" target="_blank" style="color:#2563eb;">Abrir no Google Maps</a>` : ''}${notes ? `<br/><strong>Obs.:</strong> ${escapeHtml(notes)}` : ''}</p>
              </div>
              <p style="margin:0;"><a href="https://www.wehosthere.com/admin/loja" style="display:inline-block;background:#111827;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:700;">Gerir no Painel Admin</a></p>
            </div>
          </div>`,
          text: whatsappMessage,
        });
      })(),

      // 5. E-mail de confirmação para o Cliente
      (async () => {
        const { sendEmail, WEHOSTHERE_EMAIL_BANNER } = await import('@/lib/sendgrid');
        const isOnlinePayment = paymentMethod === 'vpay' || paymentMethod === 'card' || paymentMethod === 'mpesa';
        const clientInstruction =
          paymentMethod === 'cash_on_delivery'
            ? 'A sua encomenda foi registada com <strong>Pagamento na Entrega</strong>. A nossa equipa de logística entrará em contacto pelo seu telefone/WhatsApp para combinar a entrega.'
            : isOnlinePayment
            ? 'Se já concluiu o pagamento online, a nossa equipa de logística prepara o envio imediato. Caso ainda não tenha finalizado, pode concluir ou falar connosco pelo WhatsApp abaixo.'
            : 'A sua encomenda está registada e aguarda a confirmação do pagamento/comprovativo. Envie o comprovativo pelo botão de WhatsApp abaixo com a referência do pedido para despacho imediato.';

        await sendEmail({
          to: email,
          subject: `✅ Encomenda ${orderId} recebida - Loja WEHOSTHERE`,
          html: `<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
            ${WEHOSTHERE_EMAIL_BANNER}
            <div style="padding:24px;color:#111827;font-size:14px;line-height:1.6;">
              <h2 style="margin:0 0 8px;font-size:18px;">Olá, ${escapeHtml(name)}!</h2>
              <p style="margin:0 0 14px;">Recebemos a sua encomenda <strong>${escapeHtml(orderId)}</strong> na Loja WEHOSTHERE.</p>
              <p style="margin:0 0 16px;">${clientInstruction}</p>
              <table style="width:100%;border-collapse:collapse;margin-bottom:14px;">${itemsRowsHtml}</table>
              <p style="font-size:16px;font-weight:800;margin:0 0 14px;">Total: ${totalMzn.toLocaleString('pt-MZ')} MZN (${escapeHtml(methodLabel)})</p>
              <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:12px;margin-bottom:18px;font-size:13px;">
                <strong>Entrega:</strong> ${escapeHtml(city)} - ${escapeHtml(address)}
              </div>
              <p style="margin:0 0 10px;">
                <a href="${whatsappUrl}" style="display:inline-block;background:#059669;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:700;margin-right:8px;">Falar no WhatsApp (+258 84 787 7405)</a>
                <a href="https://www.wehosthere.com/loja" style="display:inline-block;background:#111827;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:700;">Acompanhar Encomenda</a>
              </p>
            </div>
          </div>`,
          text: `Olá ${name}, recebemos a sua encomenda ${orderId} no valor de ${totalMzn} MZN na Loja WEHOSTHERE. Pode acompanhar o estado em https://www.wehosthere.com/loja ou falar connosco pelo WhatsApp +258 84 787 7405.`,
        });
      })(),
    ]);

    return NextResponse.json(
      {
        success: true,
        orderId,
        serviceName,
        amount: totalMzn,
        currency: 'MZN',
        items: verifiedItems,
        whatsappUrl,
        whatsappNumber: `+${WEHOST_WHATSAPP_NUMBER}`,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[Loja Orders POST] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Erro ao registar a encomenda.' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ('error' in auth) return auth.error;

  try {
    await connectDB();
    const orders = await OrderModel.find({ 'metadata.type': 'store_order' })
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    const paidOrders = orders.filter((o: any) => o.status === 'completed');
    const pendingOrders = orders.filter((o: any) => o.status === 'pending' || o.status === 'in_progress');
    const totalRevenueMzn = paidOrders.reduce((acc: number, o: any) => acc + Number(o.amount || 0), 0);

    return NextResponse.json({
      success: true,
      orders,
      summary: {
        totalOrders: orders.length,
        paidCount: paidOrders.length,
        pendingCount: pendingOrders.length,
        totalRevenueMzn,
      },
    });
  } catch (error) {
    console.error('[Loja Orders GET] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Erro ao carregar encomendas da loja.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ('error' in auth) return auth.error;

  try {
    await connectDB();
    const body = await req.json();
    const orderId = String(body?.orderId || '').trim();
    const nextStatus = body?.status ? String(body.status).trim() : undefined;
    const nextFulfillment = body?.fulfillmentStatus ? String(body.fulfillmentStatus).trim() : undefined;

    if (!orderId) {
      return NextResponse.json(
        { success: false, error: 'ID da encomenda é obrigatório.' },
        { status: 400 }
      );
    }

    const order: any = await OrderModel.findOne({ id: orderId, 'metadata.type': 'store_order' });
    if (!order) {
      return NextResponse.json(
        { success: false, error: 'Encomenda da loja não encontrada.' },
        { status: 404 }
      );
    }

    const allowedOrderStatuses = new Set(['pending', 'in_progress', 'completed', 'cancelled']);
    const allowedFulfillment = new Set([
      'awaiting_payment',
      'ready_to_ship',
      'shipped',
      'delivered',
      'cancelled',
    ]);

    const currentMeta = order.metadata && typeof order.metadata === 'object' ? { ...order.metadata } : {};

    if (nextStatus && allowedOrderStatuses.has(nextStatus)) {
      order.status = nextStatus;
      if (nextStatus === 'completed') {
        order.paidAt = order.paidAt || new Date().toISOString();
        order.valorFaturado = order.amount;
        order.valorPorFaturar = 0;
        if (!currentMeta.fulfillmentStatus || currentMeta.fulfillmentStatus === 'awaiting_payment') {
          currentMeta.fulfillmentStatus = 'ready_to_ship';
        }
        // Abater stock de forma idempotente se ainda não foi abatido pelo webhook
        if (!currentMeta.stockDeducted && Array.isArray(currentMeta.items)) {
          for (const item of currentMeta.items) {
            const pid = String(item?.productId || '').trim();
            const qty = Math.max(1, Math.floor(Number(item?.quantity) || 1));
            if (!pid) continue;
            const prod = await StoreProductModel.findOne({ id: pid });
            if (prod) {
              prod.stock = Math.max(0, (prod.stock || 0) - qty);
              prod.updatedAt = new Date().toISOString();
              await prod.save();
            }
          }
          currentMeta.stockDeducted = true;
        }
      }
    }

    if (nextFulfillment && allowedFulfillment.has(nextFulfillment)) {
      currentMeta.fulfillmentStatus = nextFulfillment;
    }

    order.metadata = currentMeta;
    order.markModified('metadata');
    await order.save();

    return NextResponse.json({ success: true, order });
  } catch (error) {
    console.error('[Loja Orders PATCH] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Erro ao atualizar encomenda.' },
      { status: 500 }
    );
  }
}
