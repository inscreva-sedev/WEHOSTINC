import { connectDB } from '@/lib/mongodb';
import AbandonedCart from '@/lib/models/AbandonedCart';
import OrderModel from '@/lib/models/Order';
import { dispatchMessage } from '@/lib/notifications';

const FIRST_RECOVERY_WAIT_MS = 15 * 60 * 1000; // 15 minutos após sair/abandonar
const SECOND_RECOVERY_WAIT_MS = 24 * 60 * 60 * 1000; // 24 horas
const THIRD_RECOVERY_WAIT_MS = 72 * 60 * 60 * 1000; // 72 horas

export async function processAbandonedCheckoutRecoveries() {
  await connectDB();

  const fifteenMinAgo = new Date(Date.now() - FIRST_RECOVERY_WAIT_MS);

  const abandonedCarts = await AbandonedCart.find({
    status: 'active',
    lastActivity: { $lt: fifteenMinAgo },
    $or: [
      { recoveryEmailsSent: 0 },
      {
        $and: [
          { recoveryEmailsSent: 1 },
          { lastRecoveryEmailSent: { $lt: new Date(Date.now() - SECOND_RECOVERY_WAIT_MS) } },
        ],
      },
      {
        $and: [
          { recoveryEmailsSent: 2 },
          { lastRecoveryEmailSent: { $lt: new Date(Date.now() - THIRD_RECOVERY_WAIT_MS) } },
        ],
      },
    ],
  });

  const processedCarts: Array<{ cartId: any; userEmail: string; recoveryEmailNumber: number }> = [];
  const errors: Array<{ cartId: any; error: string }> = [];

  for (const cart of abandonedCarts) {
    try {
      // Verificar se o cliente já concluiu ou criou pedido após a criação do carrinho
      const existingOrder = await OrderModel.exists({
        $or: [
          ...(cart.userId ? [{ userId: cart.userId }] : []),
          { customerEmail: String(cart.userEmail || '').toLowerCase().trim() },
        ],
        createdAt: { $gte: cart.createdAt },
        status: { $in: ['active', 'paid', 'pending', 'awaiting_verification'] },
      });

      if (existingOrder) {
        cart.status = 'recovered';
        cart.recoveredAt = new Date();
        await cart.save();
        continue;
      }

      const cooldownMs =
        cart.recoveryEmailsSent === 0
          ? FIRST_RECOVERY_WAIT_MS
          : cart.recoveryEmailsSent === 1
          ? SECOND_RECOVERY_WAIT_MS
          : THIRD_RECOVERY_WAIT_MS;

      const lastEmailTime = cart.lastRecoveryEmailSent || cart.lastActivity;
      const timeSinceLastEmail = Date.now() - new Date(lastEmailTime).getTime();
      if (timeSinceLastEmail < cooldownMs) {
        continue;
      }

      if (cart.recoveryEmailsSent >= 3) {
        cart.status = 'expired';
        await cart.save();
        continue;
      }

      const itemsList = (cart.items || [])
        .map((item: any) => `- ${item.serviceName} (${item.serviceType}): ${item.price * item.quantity} MZN`)
        .join('\n');

      const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.wehosthere.com';
      const resumeLink = cart.checkoutUrl
        ? cart.checkoutUrl.startsWith('http')
          ? cart.checkoutUrl
          : `${siteUrl}${cart.checkoutUrl.startsWith('/') ? '' : '/'}${cart.checkoutUrl}`
        : `${siteUrl}/checkout`;

      await dispatchMessage({
        recipientEmail: cart.userEmail,
        recipientName: cart.userName || 'Cliente',
        templateId: 'abandoned-cart-recovery',
        variables: {
          nome_cliente: cart.userName || 'Cliente',
          lista_itens: itemsList,
          total_valor: String(cart.totalAmount || 0),
          link_carrinho: resumeLink,
        },
        isAutomatic: true,
        eventType: 'abandoned_cart_recovery',
        channel: 'email',
      });

      cart.recoveryEmailsSent += 1;
      cart.recoveryAttempts += 1;
      cart.lastRecoveryEmailSent = new Date();
      await cart.save();

      processedCarts.push({
        cartId: cart._id,
        userEmail: cart.userEmail,
        recoveryEmailNumber: cart.recoveryEmailsSent,
      });
    } catch (error: any) {
      console.error(`[Abandoned Cart Process] Error processing cart ${cart._id}:`, error);
      errors.push({
        cartId: cart._id,
        error: error?.message || 'Unknown error',
      });
    }
  }

  return {
    totalChecked: abandonedCarts.length,
    processed: processedCarts.length,
    errors: errors.length,
    details: { processedCarts, errors },
  };
}
