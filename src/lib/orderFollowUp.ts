import OrderModel, { IOrder } from '@/lib/models/Order';
import { dispatchMessage } from '@/lib/notifications';
import { sendEmail } from '@/lib/sendgrid';

const ONE_HOUR_MS = 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const MAX_STAGE1_AGE_MS = 48 * 60 * 60 * 1000;
const MAX_STAGE2_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export async function sendOrderFollowUpEmail(
  order: Pick<IOrder, 'id' | 'clientName' | 'clientEmail' | 'serviceName' | 'amount' | 'valorPorFaturar' | 'currency'>,
  stage: 1 | 2 | 'manual'
): Promise<void> {
  if (!order.clientEmail) {
    throw new Error('Pedido sem e-mail de cliente.');
  }

  const amountVal = Number(order.valorPorFaturar ?? order.amount ?? 0);
  const currency = order.currency || 'MZN';
  const formattedAmount = `${amountVal.toLocaleString('pt-MZ')} ${currency === 'MZN' ? 'MT' : currency}`;
  const clientName = order.clientName || 'Cliente';
  const serviceName = order.serviceName || 'Plano / Serviço';

  if (stage === 2) {
    const subject = `Último lembrete: o seu pedido #${order.id} (${serviceName}) ainda aguarda conclusão — WEHOSTHERE`;
    const text = [
      `Olá ${clientName},`,
      '',
      `Passaram 24 horas desde que iniciou o pedido #${order.id} para "${serviceName}" (${formattedAmount}), e reparámos que o pagamento ainda não foi concluído.`,
      '',
      'Se encontrou alguma dificuldade técnica no M-Pesa, VPay ou transferência bancária, responda a este e-mail ou fale connosco diretamente para ajudarmos a concluir em poucos minutos.',
      '',
      'Concluir o seu pedido agora:',
      'https://www.wehosthere.com/dashboard/billing',
      '',
      'Com os melhores cumprimentos,',
      'Equipa WEHOSTHERE',
    ].join('\n');

    const emailRes = await sendEmail({
      to: order.clientEmail,
      subject,
      text,
    });
    if (!emailRes.success) {
      throw new Error(emailRes.error || 'Falha ao enviar e-mail de follow-up (24h).');
    }
    return;
  }

  const dispatchRes = await dispatchMessage({
    recipientEmail: order.clientEmail,
    recipientName: clientName,
    templateId: 'abandoned-cart',
    variables: {
      numero_pedido: order.id,
      valor: formattedAmount,
      servico: serviceName,
    },
    isAutomatic: stage !== 'manual',
    eventType: stage === 'manual' ? 'manual_order_followup' : 'abandoned_cart_recovery',
  });
  if (!dispatchRes.success) {
    throw new Error(dispatchRes.error || 'Falha ao enviar e-mail de follow-up.');
  }
}

export async function processPendingOrderFollowUps(): Promise<{
  checked: number;
  stage1Sent: number;
  stage2Sent: number;
  errors: number;
}> {
  const nowMs = Date.now();
  const sevenDaysAgoIso = new Date(nowMs - MAX_STAGE2_AGE_MS).toISOString();

  const pendingOrders = await OrderModel.find({
    status: 'pending',
    followUpPaused: { $ne: true },
    clientEmail: { $exists: true, $ne: '' },
    createdAt: { $gte: sevenDaysAgoIso },
  });

  let stage1Sent = 0;
  let stage2Sent = 0;
  let errors = 0;

  for (const order of pendingOrders) {
    const createdMs = new Date(order.createdAt).getTime();
    if (!Number.isFinite(createdMs)) continue;

    const ageMs = nowMs - createdMs;
    const currentCount = typeof order.followUpCount === 'number'
      ? order.followUpCount
      : order.cartRecoverySent
        ? 1
        : 0;

    if (currentCount >= 2) continue;

    try {
      // 1.º Follow-up: 1 hora após criação (até 48h para não disparar em pedidos antigos)
      if (currentCount === 0 && ageMs >= ONE_HOUR_MS && ageMs <= MAX_STAGE1_AGE_MS) {
        await sendOrderFollowUpEmail(order, 1);
        order.followUpCount = 1;
        order.lastFollowUpAt = new Date(nowMs).toISOString();
        order.cartRecoverySent = true;
        await order.save();
        stage1Sent++;
        continue;
      }

      // 2.º Follow-up: 24 horas após o 1.º envio (ou criação se legado)
      if (currentCount === 1) {
        const refMs = order.lastFollowUpAt
          ? new Date(order.lastFollowUpAt).getTime()
          : createdMs;
        if (Number.isFinite(refMs) && nowMs - refMs >= TWENTY_FOUR_HOURS_MS && ageMs <= MAX_STAGE2_AGE_MS) {
          await sendOrderFollowUpEmail(order, 2);
          order.followUpCount = 2;
          order.lastFollowUpAt = new Date(nowMs).toISOString();
          order.cartRecoverySent = true;
          await order.save();
          stage2Sent++;
        }
      }
    } catch (err) {
      errors++;
      console.error(`[OrderFollowUp] Erro ao enviar follow-up para pedido ${order.id}:`, err);
    }
  }

  return {
    checked: pendingOrders.length,
    stage1Sent,
    stage2Sent,
    errors,
  };
}
