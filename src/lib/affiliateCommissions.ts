import Affiliate from '@/lib/models/Affiliate';
import Commission from '@/lib/models/Commission';
import AffiliateClick from '@/lib/models/AffiliateClick';
import AffiliateEvent, { buildAnonymizedVisitorLabel } from '@/lib/models/AffiliateEvent';
import { getAffiliateSettings } from '@/lib/models/AffiliateSettings';
import UserModel from '@/lib/models/User';
import affiliateCache, { CacheKeys } from '@/lib/affiliateCache';
import { addAdminNotification } from '@/lib/notifications';

export interface CreditCommissionResult {
  created: boolean;
  duplicate?: boolean;
  skipped?: boolean;
  reason?: string;
  commissionId?: string;
  affiliateCode?: string;
  affiliateId?: string;
  commissionAmount?: number;
  commissionRate?: number;
}

/**
 * Normaliza taxas antigas (ex: 0.30) e percentuais (ex: 30) para percentagem (0-100).
 */
export function normalizeCommissionRatePercent(rawRate: number): number {
  const n = Number(rawRate);
  if (!Number.isFinite(n) || n <= 0) return 30;
  return n <= 1 ? Math.round(n * 10000) / 100 : n;
}

/**
 * Recalcula todos os totais do afiliado diretamente a partir das coleções reais
 * (Commission + AffiliateClick), garantindo consistência matemática absoluta:
 * - totalEarnings: soma das comissões não rejeitadas (pending + approved + paid)
 * - availableBalance: soma das comissões atualmente 'approved' (prontas para saque)
 * - totalConversions: número de comissões não rejeitadas
 * - conversionRate: (totalConversions / totalClicks) * 100
 */
export async function recalculateAffiliateTotals(affiliateUserId: string) {
  const affiliate = await Affiliate.findOne({ userId: affiliateUserId });
  if (!affiliate) return null;

  const [commissions, clickCount] = await Promise.all([
    Commission.find({ affiliateId: affiliate.userId }).lean(),
    AffiliateClick.countDocuments({ affiliateId: affiliate.userId }),
  ]);

  const validCommissions = commissions.filter((c: any) => c.status !== 'rejected');
  const approvedCommissions = commissions.filter((c: any) => c.status === 'approved');

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const totalEarnings = round2(
    validCommissions.reduce((sum: number, c: any) => sum + Number(c.commissionAmount || 0), 0)
  );
  const availableBalance = round2(
    approvedCommissions.reduce((sum: number, c: any) => sum + Number(c.commissionAmount || 0), 0)
  );
  const totalConversions = validCommissions.length;
  const effectiveClicks = Math.max(clickCount, affiliate.totalClicks || 0);
  const conversionRate =
    effectiveClicks > 0 ? round2((totalConversions / effectiveClicks) * 100) : 0;

  await Affiliate.findByIdAndUpdate(affiliate._id, {
    $set: {
      totalEarnings,
      availableBalance,
      totalConversions,
      conversionRate,
    },
  });

  // Limpar cache do dashboard do afiliado
  try {
    affiliateCache.delete(CacheKeys.AFFILIATE_DASHBOARD(affiliate.userId));
  } catch {
    // silencioso
  }

  return {
    affiliateId: affiliate.userId,
    affiliateCode: affiliate.affiliateCode,
    totalEarnings,
    availableBalance,
    totalConversions,
    conversionRate,
  };
}

/**
 * Credita comissão de afiliado de forma idempotente para qualquer pedido confirmado.
 * Descobre o código de afiliado por:
 *   1. explicitAffiliateCode
 *   2. orderData.affiliateCode / orderData.metadata?.affiliateCode
 *   3. User.referredBy (via clientEmail / userEmail / userId)
 *
 * A comissão nasce como `pending` (já aparece em Ganhos Totais, Vendas/Conversões
 * e Comissões) e passa a `availableBalance` assim que o admin aprovar.
 */
export async function creditAffiliateCommissionForOrder(
  orderData: any,
  explicitAffiliateCode?: string,
  options?: { skipNotifications?: boolean; note?: string; sessionId?: string }
): Promise<CreditCommissionResult> {
  try {
    const orderId = String(orderData?.id || orderData?.reference || '').trim();
    if (!orderId) {
      return { created: false, skipped: true, reason: 'missing_order_id' };
    }

    // Idempotência: nunca criar duas comissões para o mesmo pedido
    const existing = await Commission.findOne({ orderId }).lean();
    if (existing) {
      return { created: false, duplicate: true, reason: 'already_exists' };
    }

    const customerEmail = String(orderData?.clientEmail || orderData?.userEmail || '')
      .trim()
      .toLowerCase();
    const customerName = String(orderData?.clientName || orderData?.userName || customerEmail || 'Cliente').trim();

    // Resolver utilizador comprador (se existir)
    let customerUser: any = null;
    if (customerEmail) {
      const escapedEmail = customerEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      customerUser = await UserModel.findOne({
        email: { $regex: new RegExp(`^${escapedEmail}$`, 'i') },
      })
        .select('id name email referredBy')
        .lean();
    } else if (orderData?.userId) {
      customerUser = await UserModel.findOne({ id: String(orderData.userId) })
        .select('id name email referredBy')
        .lean();
    }

    // 1. Determinar o código de afiliado
    const candidateCode = String(
      explicitAffiliateCode ||
        orderData?.affiliateCode ||
        orderData?.metadata?.affiliateCode ||
        customerUser?.referredBy ||
        ''
    ).trim();

    if (!candidateCode) {
      return { created: false, skipped: true, reason: 'no_affiliate_code' };
    }

    const escapedCode = candidateCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const affiliate = await Affiliate.findOne({
      affiliateCode: { $regex: new RegExp(`^${escapedCode}$`, 'i') },
    });

    if (!affiliate) {
      return { created: false, skipped: true, reason: 'affiliate_not_found' };
    }

    if (affiliate.status !== 'active') {
      return { created: false, skipped: true, reason: 'affiliate_not_active' };
    }

    // Evitar auto-indicação
    const affiliateUser = await UserModel.findOne({
      $or: [
        { id: affiliate.userId },
        ...(affiliate.userId.includes('@') ? [{ email: affiliate.userId.toLowerCase() }] : []),
      ],
    })
      .select('id name email')
      .lean();

    if (
      (customerUser?.id && affiliate.userId === customerUser.id) ||
      (customerEmail && affiliateUser?.email && affiliateUser.email.toLowerCase() === customerEmail)
    ) {
      return { created: false, skipped: true, reason: 'self_referral' };
    }

    // 2. Valor elegível do pedido
    const orderAmount = Number(
      orderData?.amount ?? orderData?.valorFaturado ?? orderData?.valorPorFaturar ?? 0
    );
    if (!Number.isFinite(orderAmount) || orderAmount <= 0) {
      return { created: false, skipped: true, reason: 'invalid_amount' };
    }

    // 3. Taxa configurada (padrão 30%, sempre em percentagem 0-100)
    const settings = await getAffiliateSettings().catch(() => ({ defaultCommissionRate: 30 }));
    const ratePercent = normalizeCommissionRatePercent(settings?.defaultCommissionRate || 30);
    const commissionAmount = Math.round(orderAmount * (ratePercent / 100) * 100) / 100;

    if (commissionAmount <= 0) {
      return { created: false, skipped: true, reason: 'zero_commission' };
    }

    const nowIso = new Date().toISOString();
    let createdDoc: any;
    try {
      createdDoc = await Commission.create({
        affiliateId: affiliate.userId,
        orderId,
        orderAmount,
        commissionRate: ratePercent,
        commissionAmount,
        status: 'pending',
        statusHistory: [
          {
            status: 'pending',
            changedAt: nowIso,
            changedBy: 'system',
            note:
              options?.note ||
              `Comissão criada automaticamente (${ratePercent}%) após confirmação do pedido #${orderId}`,
          },
        ],
        referredCustomerEmail: customerEmail || 'nao-informado',
        referredCustomerName: customerName,
        referredCustomerId: customerUser?.id || customerEmail || undefined,
        createdAt: nowIso,
        validatedAt: nowIso,
        isConsistent: true,
      });
    } catch (createErr: any) {
      // Proteção contra condição de corrida (índice único em orderId)
      if (createErr?.code === 11000) {
        return { created: false, duplicate: true, reason: 'duplicate_key' };
      }
      throw createErr;
    }

    // 4. Atualizar clique não convertido (se existir)
    await AffiliateClick.updateMany(
      {
        affiliateCode: affiliate.affiliateCode,
        convertedToSale: false,
      },
      {
        convertedToSale: true,
        conversionOrderId: orderId,
        conversionDate: nowIso,
        abandonedCheckout: false,
      }
    ).catch(() => {});

    // 5. Recalcular totais exatos do afiliado (totalEarnings, availableBalance, totalConversions, conversionRate)
    await recalculateAffiliateTotals(affiliate.userId);

    // 6. Registar evento na jornada do afiliado
    try {
      const sid = options?.sessionId || `order-${orderId}`;
      await AffiliateEvent.create({
        affiliateId: affiliate.userId,
        affiliateCode: affiliate.affiliateCode,
        sessionId: sid,
        visitorLabel: buildAnonymizedVisitorLabel(sid),
        eventType: 'purchase_completed',
        page: '/checkout',
        productName: String(orderData?.serviceName || 'Serviço WeHostHere'),
        metadata: {
          amount: orderAmount,
          commissionRate: ratePercent,
          commissionAmount,
          orderId,
        },
        createdAt: nowIso,
      });
    } catch {
      // não impeditivo
    }

    // 7. Notificações (email + push para afiliado + alerta admin)
    if (!options?.skipNotifications) {
      try {
        if (affiliateUser?.email) {
          const { sendAffiliateCommissionEmail } = await import('@/lib/affiliateEmails');
          await sendAffiliateCommissionEmail(
            affiliateUser.email,
            affiliateUser.name || 'Parceiro Afiliado',
            orderAmount,
            commissionAmount,
            customerName,
            orderId
          ).catch(() => {});
        }

        const pushTarget = [affiliateUser?.email, affiliate.userId].filter(Boolean) as string[];
        if (pushTarget.length > 0) {
          const { sendPushToUser } = await import('@/lib/pushService');
          await sendPushToUser(pushTarget, {
            title: '💸 Nova Comissão Recebida!',
            message: `Ganhou ${commissionAmount.toLocaleString('pt-MZ')} MZN (${ratePercent}%) na venda de ${orderData?.serviceName || 'serviço'} (#${orderId}). Estado: Pendente de aprovação.`,
            url: '/dashboard/affiliates',
            tag: `affiliate-sale-${orderId}`,
          });
        }

        await addAdminNotification({
          title: `🤝 Nova Comissão de Afiliado: ${commissionAmount.toLocaleString('pt-MZ')} MT`,
          message: `Pedido #${orderId} (${customerName}) gerou comissão pendente de ${commissionAmount.toLocaleString('pt-MZ')} MT (${ratePercent}%) para ${affiliateUser?.name || affiliate.affiliateCode}.`,
          type: 'affiliate_commission',
          userEmail: affiliateUser?.email,
          userName: affiliateUser?.name,
          link: '/admin/affiliates',
          metadata: { orderId, affiliateCode: affiliate.affiliateCode, commissionAmount, ratePercent },
        });
      } catch (notifErr) {
        console.warn('[Affiliate Commission] Erro não impeditivo ao notificar:', notifErr);
      }
    }

    return {
      created: true,
      commissionId: createdDoc?._id?.toString(),
      affiliateCode: affiliate.affiliateCode,
      affiliateId: affiliate.userId,
      commissionAmount,
      commissionRate: ratePercent,
    };
  } catch (error) {
    console.error('[creditAffiliateCommissionForOrder] Erro:', error);
    return { created: false, skipped: true, reason: 'unexpected_error' };
  }
}
