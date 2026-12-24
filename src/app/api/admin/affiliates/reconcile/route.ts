import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { requireAdmin } from '@/lib/serverAuth';
import OrderModel from '@/lib/models/Order';
import Affiliate from '@/lib/models/Affiliate';
import {
  creditAffiliateCommissionForOrder,
  recalculateAffiliateTotals,
} from '@/lib/affiliateCommissions';

export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/affiliates/reconcile
 * Reconcilia retroativamente todos os pedidos já concluídos/pagos de clientes
 * que foram indicados por um afiliado (User.referredBy ou affiliateCode no pedido),
 * criando comissões ausentes de forma 100% idempotente e recalculando saldos/totais.
 */
export async function POST(req: NextRequest) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    await connectDB();

    const body = await req.json().catch(() => ({}));
    const sendNotifications = Boolean(body?.sendNotifications);

    const paidOrders = await OrderModel.find({
      status: { $in: ['completed', 'paid', 'approved', 'active'] },
    })
      .sort({ createdAt: 1 })
      .lean();

    let createdCount = 0;
    let duplicateCount = 0;
    let skippedCount = 0;
    const createdCommissions: Array<{
      orderId: string;
      affiliateCode?: string;
      commissionAmount?: number;
      customerEmail?: string;
    }> = [];

    for (const order of paidOrders as any[]) {
      const res = await creditAffiliateCommissionForOrder(order, undefined, {
        skipNotifications: !sendNotifications,
        note: `Comissão reconciliada retroativamente para o pedido #${order.id}`,
      });

      if (res.created) {
        createdCount++;
        createdCommissions.push({
          orderId: String(order.id),
          affiliateCode: res.affiliateCode,
          commissionAmount: res.commissionAmount,
          customerEmail: order.clientEmail || order.userEmail,
        });
      } else if (res.duplicate) {
        duplicateCount++;
      } else {
        skippedCount++;
      }
    }

    // Recalcular totais exatos de todos os afiliados
    const affiliates = await Affiliate.find({}).select('userId').lean();
    const updatedAffiliates: any[] = [];
    for (const aff of affiliates as any[]) {
      const totals = await recalculateAffiliateTotals(String(aff.userId));
      if (totals) updatedAffiliates.push(totals);
    }

    return NextResponse.json({
      success: true,
      scannedOrders: paidOrders.length,
      createdCount,
      duplicateCount,
      skippedCount,
      createdCommissions,
      recalculatedAffiliates: updatedAffiliates.length,
      affiliates: updatedAffiliates,
    });
  } catch (error: any) {
    console.error('[Affiliate Reconcile] Erro:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Erro interno ao reconciliar comissões.' },
      { status: 500 }
    );
  }
}
