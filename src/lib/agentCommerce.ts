import { connectDB } from '@/lib/mongodb';
import { hostingPlans } from '@/lib/catalog';
import { DOMAIN_PRICES, getDomainPrice, sanitizeDomainName } from '@/lib/domains';
import {
  StoreProductModel,
  DEFAULT_STORE_PRODUCTS,
  ensureDefaultStoreData,
} from '@/lib/models/StoreProduct';
import { extractRegistrableDomain } from '@/lib/domainTools/validators';

export const AGENT_BASE_URL = 'https://www.wehosthere.com';

export interface AgentCatalogOptions {
  category?: string;
  query?: string;
}

export async function getAgentCatalog(options: AgentCatalogOptions = {}) {
  const category = (options.category || 'all').toLowerCase().trim();
  const query = (options.query || '').toLowerCase().trim();

  let storeProductsRaw: any[] = DEFAULT_STORE_PRODUCTS;
  try {
    await connectDB();
    await ensureDefaultStoreData();
    const dbProducts = await StoreProductModel.find({ active: true })
      .sort({ isFeatured: -1, createdAt: 1 })
      .lean();
    if (dbProducts.length > 0) {
      storeProductsRaw = dbProducts;
    }
  } catch {
    // Fallback para catálogo padrão se DB indisponível
  }

  const filterByQuery = (text: string) => !query || text.toLowerCase().includes(query);

  const hosting =
    category === 'all' || category === 'hosting' || category === 'hospedagem'
      ? hostingPlans
          .filter((p) =>
            filterByQuery(`${p.id} ${p.name} ${p.description} ${(p.features || []).join(' ')}`)
          )
          .map((p) => ({
            id: p.id,
            type: 'hosting',
            name: p.name,
            description: p.description,
            priceMonthlyMzn: p.price,
            priceAnnualMzn: p.priceAnnual,
            currency: 'MZN',
            popular: Boolean(p.popular),
            features: p.features || [],
            checkoutUrl: `${AGENT_BASE_URL}/checkout?plan=${encodeURIComponent(p.id)}`,
          }))
      : [];

  const domains =
    category === 'all' || category === 'domains' || category === 'dominios'
      ? DOMAIN_PRICES.filter((d) =>
          filterByQuery(`${d.tld} ${d.description || ''}`)
        ).map((d) => ({
          id: `domain-${d.tld.replace(/^\./, '')}`,
          type: 'domain',
          tld: d.tld,
          priceAnnualMzn: d.price,
          currency: 'MZN',
          popular: Boolean(d.popular),
          description: d.description || `Registo oficial de domínio ${d.tld}`,
          searchUrl: `${AGENT_BASE_URL}/dominios`,
        }))
      : [];

  const store =
    category === 'all' || category === 'store' || category === 'loja'
      ? storeProductsRaw
          .filter((p) =>
            filterByQuery(`${p.id} ${p.name} ${p.category} ${p.description}`)
          )
          .map((p) => ({
            id: String(p.id),
            slug: String(p.slug || p.id),
            type: 'store',
            name: String(p.name),
            category: String(p.category || 'Equipamentos'),
            description: String(p.description || ''),
            priceMzn: Number(p.priceMzn || 0),
            compareAtPriceMzn: p.compareAtPriceMzn ? Number(p.compareAtPriceMzn) : null,
            currency: 'MZN',
            stock: Number(p.stock ?? 0),
            inStock: Number(p.stock ?? 0) > 0,
            deliveryEstimate: String(p.deliveryEstimate || 'Envio imediato - Entrega 24h-48h'),
            specs: Array.isArray(p.specs) ? p.specs : [],
            url: `${AGENT_BASE_URL}/loja`,
          }))
      : [];

  return {
    merchant: {
      name: 'WEHOSTHERE',
      url: AGENT_BASE_URL,
      country: 'MZ',
      currency: 'MZN',
      paymentMethods: ['M-Pesa', 'e-Mola', 'Visa/Mastercard', 'Transferência Bancária'],
      checkoutModel: 'agent-to-human-handoff',
      supportWhatsApp: '+258 84 833 5618',
      affiliateProgram: {
        commissionRatePercent: 30,
        attributionParam: 'affiliateCode',
      },
    },
    counts: {
      hosting: hosting.length,
      domains: domains.length,
      store: store.length,
    },
    catalog: {
      hosting,
      domains,
      store,
    },
    generatedAt: new Date().toISOString(),
  };
}

export interface BuildCheckoutLinkInput {
  type: 'hosting' | 'domain' | 'store';
  planId?: string;
  domain?: string;
  billingCycle?: 'monthly' | 'annual';
  productId?: string;
  affiliateCode?: string;
  coupon?: string;
}

export async function buildAgentCheckoutLink(input: BuildCheckoutLinkInput) {
  const type = input.type;
  const affiliateCode = (input.affiliateCode || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const coupon = (input.coupon || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');

  let checkoutPath = '/checkout';
  let summary = '';
  let estimatedTotalMzn = 0;

  if (type === 'hosting') {
    const plan = hostingPlans.find(
      (p) => p.id.toLowerCase() === String(input.planId || '').toLowerCase()
    );
    if (!plan) {
      return {
        success: false,
        error: `Plano inválido. Planos disponíveis: ${hostingPlans.map((p) => p.id).join(', ')}`,
      };
    }

    const cycle = input.billingCycle === 'annual' ? 'annual' : 'monthly';
    estimatedTotalMzn = cycle === 'annual' ? plan.priceAnnual : plan.price;

    const params = new URLSearchParams({
      plan: plan.id,
      billingCycle: cycle,
    });

    if (input.domain) {
      const cleanDomain = extractRegistrableDomain(input.domain);
      const { extension } = sanitizeDomainName(cleanDomain);
      const domainPrice = getDomainPrice(extension);
      params.set('domain', cleanDomain);
      params.set('domainPrice', String(domainPrice));
      estimatedTotalMzn += domainPrice;
      summary = `Plano ${plan.name} (${cycle === 'annual' ? 'Anual' : 'Mensal'}) + Domínio ${cleanDomain}`;
    } else {
      summary = `Plano ${plan.name} (${cycle === 'annual' ? 'Anual' : 'Mensal'})`;
    }

    if (coupon) params.set('coupon', coupon);
    checkoutPath = `/checkout?${params.toString()}`;
  } else if (type === 'domain') {
    if (!input.domain) {
      return { success: false, error: 'O campo "domain" é obrigatório para checkout de domínio.' };
    }
    const cleanDomain = extractRegistrableDomain(input.domain);
    const { extension } = sanitizeDomainName(cleanDomain);
    const domainPrice = getDomainPrice(extension);
    estimatedTotalMzn = domainPrice;

    const params = new URLSearchParams({
      plan: 'none',
      domain: cleanDomain,
      domainPrice: String(domainPrice),
    });
    if (coupon) params.set('coupon', coupon);
    checkoutPath = `/checkout?${params.toString()}`;
    summary = `Registo de Domínio ${cleanDomain} (1 ano)`;
  } else if (type === 'store') {
    let product: any = null;
    try {
      await connectDB();
      await ensureDefaultStoreData();
      if (input.productId) {
        product = await StoreProductModel.findOne({
          active: true,
          $or: [{ id: input.productId }, { slug: input.productId }],
        }).lean();
      }
    } catch {
      product = DEFAULT_STORE_PRODUCTS.find(
        (p) => p.id === input.productId || p.slug === input.productId
      );
    }

    if (!product) {
      return {
        success: false,
        error: 'Produto da loja não encontrado ou inativo. Consulte /api/agent/catalog?category=store.',
      };
    }

    if (Number(product.stock ?? 0) <= 0) {
      return {
        success: false,
        error: `O produto "${product.name}" está temporariamente sem stock.`,
      };
    }

    estimatedTotalMzn = Number(product.priceMzn || 0);
    const params = new URLSearchParams({ product: String(product.slug || product.id) });
    checkoutPath = `/loja?${params.toString()}`;
    summary = `${product.name} (Loja WEHOSTHERE)`;
  } else {
    return {
      success: false,
      error: 'Tipo inválido. Use "hosting", "domain" ou "store".',
    };
  }

  const finalUrl = affiliateCode
    ? `${AGENT_BASE_URL}/ref/${encodeURIComponent(affiliateCode)}?to=${encodeURIComponent(checkoutPath)}`
    : `${AGENT_BASE_URL}${checkoutPath}`;

  return {
    success: true,
    checkoutUrl: finalUrl,
    summary,
    estimatedTotalMzn,
    currency: 'MZN',
    paymentMethods: ['M-Pesa', 'e-Mola', 'Visa/Mastercard', 'Transferência Bancária'],
    handoffNote:
      'Envie este link ao utilizador para concluir o pagamento de forma segura (M-Pesa, e-Mola ou Cartão). Nunca solicite PIN do M-Pesa ou dados de cartão no chat.',
    affiliateAttributed: Boolean(affiliateCode),
  };
}

export async function getAgentOrderStatus(rawRef: string) {
  const ref = (rawRef || '').trim();
  if (!ref || ref.length < 3 || ref.length > 80) {
    return { success: false, error: 'Referência de pedido inválida.' };
  }

  await connectDB();
  const OrderModel = (await import('@/lib/models/Order')).default;
  const StoreOrderModel = (await import('@/lib/models/StoreOrder')).default;

  const escaped = ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`^${escaped}$`, 'i');

  const [serviceOrder, storeOrder] = await Promise.all([
    OrderModel.findOne({
      $or: [{ id: rx }, { reference: rx }, { vpayOrderId: rx }],
    })
      .select('id reference status amount currency serviceName plan createdAt')
      .lean() as Promise<any>,
    StoreOrderModel.findOne({
      $or: [{ orderId: rx }, { reference: rx }],
    })
      .select('orderId status paymentStatus totalMzn deliveryStatus createdAt')
      .lean() as Promise<any>,
  ]);

  if (serviceOrder) {
    return {
      success: true,
      orderType: 'service',
      orderId: serviceOrder.id || serviceOrder.reference,
      status: serviceOrder.status || 'pending',
      service: serviceOrder.serviceName || serviceOrder.plan || 'Serviço WEHOSTHERE',
      amountMzn: Number(serviceOrder.amount || 0),
      currency: serviceOrder.currency || 'MZN',
      createdAt: serviceOrder.createdAt,
    };
  }

  if (storeOrder) {
    return {
      success: true,
      orderType: 'store',
      orderId: storeOrder.orderId,
      status: storeOrder.status || 'pending',
      paymentStatus: storeOrder.paymentStatus || 'pending',
      deliveryStatus: storeOrder.deliveryStatus || 'processing',
      amountMzn: Number(storeOrder.totalMzn || 0),
      currency: 'MZN',
      createdAt: storeOrder.createdAt,
    };
  }

  return {
    success: false,
    error: 'Pedido não encontrado com essa referência.',
  };
}
