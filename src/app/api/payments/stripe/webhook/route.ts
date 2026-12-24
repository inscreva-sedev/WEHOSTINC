import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { connectDB } from '@/lib/mongodb';
import OrderModel from '@/lib/models/Order';
import { StoreProductModel } from '@/lib/models/StoreProduct';

function verifyStripeSignature(payload: string, sigHeader: string, secret: string): boolean {
  const parts = sigHeader.split(',').reduce<Record<string, string>>((acc, item) => {
    const [k, v] = item.split('=');
    if (k && v) acc[k.trim()] = v.trim();
    return acc;
  }, {});

  const timestamp = parts['t'];
  const signature = parts['v1'];
  if (!timestamp || !signature) return false;

  // Rejeitar eventos com mais de 5 minutos (proteção contra replay)
  const tsSeconds = parseInt(timestamp, 10);
  if (Number.isNaN(tsSeconds) || Math.abs(Date.now() / 1000 - tsSeconds) > 300) {
    return false;
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${payload}`, 'utf8')
    .digest('hex');

  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    const sigHeader = request.headers.get('stripe-signature') || '';

    // Fail-closed: sem secret configurado o webhook não pode ser validado
    if (!webhookSecret) {
      console.error('[Stripe Webhook] STRIPE_WEBHOOK_SECRET não configurado - bloqueando (fail-closed).');
      return NextResponse.json({ error: 'Webhook not configured' }, { status: 500 });
    }

    if (!sigHeader || !verifyStripeSignature(rawBody, sigHeader, webhookSecret)) {
      return NextResponse.json({ error: 'Invalid Stripe signature' }, { status: 400 });
    }

    const event = JSON.parse(rawBody);
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      const session = event.data?.object;
      const orderRef = session?.client_reference_id || session?.metadata?.orderReference;
      if (orderRef && session?.payment_status === 'paid') {
        try {
          await connectDB();
          const nowIso = new Date().toISOString();
          const updatedOrder: any = await OrderModel.findOneAndUpdate(
            { $or: [{ reference: orderRef }, { id: orderRef }] },
            {
              $set: {
                status: 'completed',
                paymentMethod: 'card',
                paidAt: nowIso,
              },
            },
            { new: true }
          );

          if (updatedOrder) {
            try {
              const { creditAffiliateCommissionForOrder } = await import('@/lib/affiliateCommissions');
              await creditAffiliateCommissionForOrder(updatedOrder);
            } catch (affErr) {
              console.warn('[Stripe Webhook] Falha não impeditiva ao processar comissão de afiliado:', affErr);
            }
          }

          if (
            updatedOrder?.metadata?.type === 'store_order' &&
            !updatedOrder.metadata.stockDeducted &&
            Array.isArray(updatedOrder.metadata.items)
          ) {
            for (const item of updatedOrder.metadata.items) {
              const pid = String(item?.productId || '').trim();
              const qty = Math.max(1, Math.floor(Number(item?.quantity) || 1));
              if (!pid) continue;
              const prod = await StoreProductModel.findOne({ id: pid });
              if (prod) {
                prod.stock = Math.max(0, (prod.stock || 0) - qty);
                prod.updatedAt = nowIso;
                await prod.save();
              }
            }
            await OrderModel.updateOne(
              { id: updatedOrder.id },
              {
                $set: {
                  valorFaturado: updatedOrder.amount,
                  valorPorFaturar: 0,
                  'metadata.stockDeducted': true,
                  'metadata.fulfillmentStatus': 'ready_to_ship',
                },
              }
            );
          }
        } catch (dbErr) {
          console.warn('[Stripe Webhook] DB update warning:', dbErr);
        }
      }
    }

    return NextResponse.json({ received: true });
  } catch (error: any) {
    console.error('[Stripe Webhook] Error:', error);
    return NextResponse.json({ error: error?.message || 'Webhook error' }, { status: 400 });
  }
}
