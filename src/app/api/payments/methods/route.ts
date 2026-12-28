import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { getSessionUser, isAdminRole, requireAdmin } from '@/lib/serverAuth';
import PaymentSettingsModel, {
  CheckoutPaymentMethodsMap,
  DEFAULT_CHECKOUT_PAYMENT_METHODS,
  getCheckoutPaymentMethods,
} from '@/lib/models/PaymentSettings';

export const dynamic = 'force-dynamic';

function getGatewayConfigHealth() {
  return {
    mpesa: Boolean(process.env.MPESA_API_KEY && process.env.MPESA_PUBLIC_KEY),
    emola: Boolean(process.env.EMOLA_API_KEY || process.env.EMOLA_CLIENT_ID || process.env.KIVORA_API_KEY),
    card: Boolean(process.env.STRIPE_SECRET_KEY),
    bank_transfer: true,
    vpay: Boolean(
      process.env.VPAY_CLIENT_ID ||
        process.env.VPAY_API_KEY ||
        process.env.VPAY_MERCHANT_ID ||
        process.env.VPAY_BASE_URL
    ),
  };
}

// GET /api/payments/methods - Retorna os métodos habilitados no checkout (e saúde das chaves para admin)
export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const { methods, updatedBy, updatedAt } = await getCheckoutPaymentMethods();

    const sessionUser = await getSessionUser(req).catch(() => null);
    const isAdmin = Boolean(sessionUser && isAdminRole(sessionUser.role));

    return NextResponse.json(
      {
        success: true,
        methods,
        ...(isAdmin
          ? {
              gatewayConfig: getGatewayConfigHealth(),
              updatedBy: updatedBy || null,
              updatedAt: updatedAt || null,
            }
          : {}),
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  } catch (err: any) {
    console.error('[Payments Methods GET] Erro:', err);
    return NextResponse.json(
      {
        success: true,
        methods: { ...DEFAULT_CHECKOUT_PAYMENT_METHODS },
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  }
}

// PUT /api/payments/methods - Permite ao admin ativar/desativar métodos de pagamento no checkout
export async function PUT(req: NextRequest) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    await connectDB();
    const body = await req.json().catch(() => ({}));
    const rawMethods = body?.methods || body || {};

    const current = await getCheckoutPaymentMethods();
    const nextMethods: CheckoutPaymentMethodsMap = {
      mpesa: typeof rawMethods.mpesa === 'boolean' ? rawMethods.mpesa : current.methods.mpesa,
      emola: typeof rawMethods.emola === 'boolean' ? rawMethods.emola : current.methods.emola,
      card: typeof rawMethods.card === 'boolean' ? rawMethods.card : current.methods.card,
      bank_transfer:
        typeof rawMethods.bank_transfer === 'boolean'
          ? rawMethods.bank_transfer
          : current.methods.bank_transfer,
      vpay: typeof rawMethods.vpay === 'boolean' ? rawMethods.vpay : current.methods.vpay,
    };

    const hasAnyEnabled = Object.values(nextMethods).some(Boolean);
    if (!hasAnyEnabled) {
      return NextResponse.json(
        {
          success: false,
          error: 'Pelo menos 1 método de pagamento deve permanecer ativo no checkout.',
        },
        { status: 400 }
      );
    }

    const updated = await PaymentSettingsModel.findOneAndUpdate(
      { key: 'checkout_payment_methods' },
      {
        $set: {
          key: 'checkout_payment_methods',
          methods: nextMethods,
          updatedBy: adminAuth.user.email,
        },
      },
      { upsert: true, new: true }
    ).lean();

    return NextResponse.json({
      success: true,
      methods: updated?.methods || nextMethods,
      gatewayConfig: getGatewayConfigHealth(),
      updatedBy: adminAuth.user.email,
      updatedAt: updated?.updatedAt || new Date(),
    });
  } catch (err: any) {
    console.error('[Payments Methods PUT] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao guardar métodos de pagamento.' },
      { status: 500 }
    );
  }
}
