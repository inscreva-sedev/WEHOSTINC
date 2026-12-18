import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { getSessionUser } from '@/lib/serverAuth';
import Affiliate from '@/lib/models/Affiliate';
import AffiliateEvent, {
  AffiliateEventType,
  buildAnonymizedVisitorLabel,
  sanitizeEventMetadata,
} from '@/lib/models/AffiliateEvent';

export const dynamic = 'force-dynamic';

const VALID_EVENT_TYPES = new Set<AffiliateEventType>([
  'link_click',
  'page_view',
  'store_visit',
  'domain_search',
  'product_view',
  'signup',
  'add_to_cart',
  'checkout_start',
  'purchase_completed',
  'other',
]);

function deriveStageLabel(events: { eventType: AffiliateEventType }[]): {
  stage: string;
  stageKey: AffiliateEventType;
} {
  const types = new Set(events.map((e) => e.eventType));
  if (types.has('purchase_completed')) return { stage: 'Compra Concluída', stageKey: 'purchase_completed' };
  if (types.has('checkout_start')) return { stage: 'Foi ao Checkout', stageKey: 'checkout_start' };
  if (types.has('add_to_cart')) return { stage: 'Adicionou ao Carrinho', stageKey: 'add_to_cart' };
  if (types.has('signup')) return { stage: 'Criou Conta', stageKey: 'signup' };
  if (types.has('store_visit')) return { stage: 'Entrou na Loja', stageKey: 'store_visit' };
  if (types.has('domain_search')) return { stage: 'Pesquisou Domínio', stageKey: 'domain_search' };
  if (types.has('product_view')) return { stage: 'Viu Produto/Serviço', stageKey: 'product_view' };
  if (types.has('page_view')) return { stage: 'Navegando na Plataforma', stageKey: 'page_view' };
  return { stage: 'Clicou no Link', stageKey: 'link_click' };
}

function formatInterestLabel(ev: any): string | null {
  if (ev.eventType === 'store_visit' || (typeof ev.page === 'string' && ev.page.startsWith('/loja'))) {
    return 'Loja WEHOSTHERE';
  }
  if (ev.eventType === 'domain_search') {
    const tld = ev.metadata?.tld;
    return tld ? `Domínio ${tld}` : (ev.productName || 'Pesquisa de Domínio');
  }
  if (ev.eventType === 'product_view' || ev.eventType === 'add_to_cart') {
    const raw = (ev.productName || (typeof ev.page === 'string' ? ev.page.replace(/^\//, '').split('/')[0] : '') || '').toLowerCase();
    if (!raw) return null;
    if (raw.includes('hosting') || raw.includes('hospedagem') || raw.includes('planos')) return 'Hospedagem Web';
    if (raw.includes('domain') || raw.includes('dominio')) return 'Domínios';
    if (raw.includes('vps')) return 'Servidores VPS';
    if (raw.includes('website') || raw.includes('site')) return 'Criação de Sites';
    if (raw.includes('email')) return 'E-mail Profissional';
    if (raw.includes('ssl')) return 'Certificados SSL';
    if (raw.includes('academy') || raw.includes('curso')) return 'Cursos / Academia';
    if (raw.includes('system')) return 'Sistemas de Gestão';
    if (ev.productName) return String(ev.productName).slice(0, 40);
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
  return null;
}

const ACTION_LABELS: Record<string, string> = {
  link_click: 'clicou no seu link',
  page_view: 'navegou na plataforma',
  store_visit: 'entrou na Loja',
  domain_search: 'pesquisou um domínio',
  product_view: 'viu um serviço',
  signup: 'criou uma conta',
  add_to_cart: 'adicionou ao carrinho',
  checkout_start: 'chegou ao Checkout',
  purchase_completed: 'concluiu uma compra',
  other: 'realizou uma ação',
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const affiliateCode =
      request.cookies.get('affiliate_code')?.value ||
      (typeof body.affiliateCode === 'string' ? body.affiliateCode.trim() : '');

    if (!affiliateCode) {
      return NextResponse.json({ success: true, tracked: false });
    }

    const rawType = String(body.eventType || 'page_view') as AffiliateEventType;
    const eventType: AffiliateEventType = VALID_EVENT_TYPES.has(rawType) ? rawType : 'other';
    const sessionId =
      typeof body.sessionId === 'string' && body.sessionId.trim()
        ? body.sessionId.trim().slice(0, 64)
        : request.cookies.get('wh_aff_sid')?.value || 'anon';

    const page = typeof body.page === 'string' ? body.page.slice(0, 200) : '/';
    const productName = typeof body.productName === 'string' ? body.productName.slice(0, 120) : '';
    const metadata = sanitizeEventMetadata(body.metadata);

    await connectDB();

    const affiliate = await Affiliate.findOne({ affiliateCode, status: 'active' }).select('userId affiliateCode');
    if (!affiliate) {
      return NextResponse.json({ success: true, tracked: false });
    }

    const isHotLeadEvent = eventType === 'checkout_start' || eventType === 'signup';
    let shouldSendHotLeadPush = false;
    if (isHotLeadEvent) {
      const alreadyNotified = await AffiliateEvent.exists({
        affiliateId: affiliate.userId,
        sessionId,
        eventType,
      });
      shouldSendHotLeadPush = !alreadyNotified;
    }

    const visitorLabel = buildAnonymizedVisitorLabel(sessionId);
    const event = await AffiliateEvent.create({
      affiliateId: affiliate.userId,
      affiliateCode: affiliate.affiliateCode,
      sessionId,
      visitorLabel,
      eventType,
      page,
      productName,
      metadata,
      createdAt: new Date().toISOString(),
    });

    // Notificação Push de "Lead Quente" (1x por visitante/etapa)
    if (shouldSendHotLeadPush) {
      import('@/lib/pushService')
        .then(({ sendPushToUser }) => {
          const pushPayload =
            eventType === 'checkout_start'
              ? {
                  title: '🔥 Lead Quente no Checkout!',
                  message: `${visitorLabel} chegou ao Checkout através do seu link de afiliado.`,
                  url: '/dashboard/affiliates',
                  tag: `aff-hot-checkout-${sessionId}`,
                }
              : {
                  title: '🎉 Nova Conta pelo Seu Link!',
                  message: `${visitorLabel} acabou de criar conta através do seu link de afiliado.`,
                  url: '/dashboard/affiliates',
                  tag: `aff-hot-signup-${sessionId}`,
                };
          return sendPushToUser(affiliate.userId, pushPayload);
        })
        .catch(() => {});
    }

    return NextResponse.json({
      success: true,
      tracked: true,
      eventId: event._id,
    });
  } catch (error) {
    console.error('[Affiliate Track-Event POST Error]:', error);
    return NextResponse.json({ success: false, tracked: false }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser(request).catch(() => null);
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: 'Não autenticado' }, { status: 401 });
    }

    await connectDB();

    const { searchParams } = new URL(request.url);
    const requestedUserId = searchParams.get('userId');
    const eventTypeFilter = searchParams.get('eventType');
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '150', 10) || 150, 10), 300);

    const isAdmin = sessionUser.role === 'admin' || sessionUser.role === 'super_admin';
    if (
      requestedUserId &&
      !isAdmin &&
      requestedUserId !== sessionUser.id &&
      requestedUserId.toLowerCase() !== sessionUser.email.toLowerCase()
    ) {
      return NextResponse.json({ success: false, error: 'Acesso negado' }, { status: 403 });
    }

    const effectiveUserId = requestedUserId || sessionUser.id;
    const candidateIds = Array.from(
      new Set(
        [
          effectiveUserId,
          effectiveUserId.toLowerCase(),
          !requestedUserId ? sessionUser.email : '',
          !requestedUserId ? sessionUser.email?.toLowerCase() : '',
        ].filter(Boolean)
      )
    );
    const affiliate = await Affiliate.findOne({
      userId: { $in: candidateIds },
    }).select('userId affiliateCode');

    if (!affiliate) {
      return NextResponse.json({ success: false, error: 'Afiliado não encontrado' }, { status: 404 });
    }

    const baseAffiliateFilter: Record<string, any> = {
      $or: [
        { affiliateId: affiliate.userId },
        { affiliateCode: affiliate.affiliateCode },
      ],
    };
    const query: Record<string, any> =
      eventTypeFilter && VALID_EVENT_TYPES.has(eventTypeFilter as AffiliateEventType)
        ? { $and: [baseAffiliateFilter, { eventType: eventTypeFilter }] }
        : baseAffiliateFilter;

    const [events, allAffiliateEvents] = await Promise.all([
      AffiliateEvent.find(query)
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
      AffiliateEvent.find(baseAffiliateFilter)
        .select('sessionId eventType page productName metadata visitorLabel createdAt')
        .sort({ createdAt: -1 })
        .limit(1000)
        .lean(),
    ]);

    // Agrupar por sessionId para mostrar a jornada completa de cada utilizador anonimizado
    const journeyMap = new Map<string, any[]>();
    for (const ev of events as any[]) {
      const sid = ev.sessionId || 'anon';
      if (!journeyMap.has(sid)) journeyMap.set(sid, []);
      journeyMap.get(sid)!.push(ev);
    }

    const journeys = Array.from(journeyMap.entries()).map(([sessionId, sessionEvents]) => {
      // Ordenar cronologicamente dentro da jornada
      const chronological = [...sessionEvents].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      const { stage, stageKey } = deriveStageLabel(chronological);
      const lastEvent = chronological[chronological.length - 1];
      const visitedStore = chronological.some(
        (e: any) => e.eventType === 'store_visit' || (typeof e.page === 'string' && e.page.startsWith('/loja'))
      );
      const searchedDomain = chronological.some((e: any) => e.eventType === 'domain_search');
      const reachedCheckout = chronological.some(
        (e: any) => e.eventType === 'checkout_start' || (typeof e.page === 'string' && e.page.startsWith('/checkout'))
      );
      const addedToCart = chronological.some((e: any) => e.eventType === 'add_to_cart');
      const viewedServices = chronological.some((e: any) => e.eventType === 'product_view');
      const completedPurchase = chronological.some((e: any) => e.eventType === 'purchase_completed');

      return {
        sessionId,
        visitorLabel: chronological[0]?.visitorLabel || buildAnonymizedVisitorLabel(sessionId),
        currentStage: stage,
        stageKey,
        eventsCount: chronological.length,
        firstSeenAt: chronological[0]?.createdAt,
        lastActivityAt: lastEvent?.createdAt,
        lastPage: lastEvent?.page || '/',
        visitedStore,
        searchedDomain,
        reachedCheckout,
        addedToCart,
        viewedServices,
        completedPurchase,
        events: chronological,
      };
    });

    // Resumo completo (total de vezes + pessoas/sessões únicas) por etapa do funil
    const uniqueAll = new Set<string>();
    const uniqueStore = new Set<string>();
    const uniqueDomain = new Set<string>();
    const uniqueProduct = new Set<string>();
    const uniqueCart = new Set<string>();
    const uniqueCheckout = new Set<string>();
    const uniquePurchasers = new Set<string>();

    // Mapas para origem dos cliques e interesses mais procurados
    const sessionSourceMap = new Map<string, string>();
    const sourceStats = new Map<string, { clicks: number; sessions: Set<string> }>();
    const interestStats = new Map<string, { count: number; sessions: Set<string> }>();

    let linkClicks = 0;
    let storeVisits = 0;
    let domainSearches = 0;
    let productViews = 0;
    let signups = 0;
    let addToCarts = 0;
    let checkoutStarts = 0;
    let purchases = 0;

    for (const ev of allAffiliateEvents as any[]) {
      const sid = ev.sessionId || 'anon';
      uniqueAll.add(sid);
      const isStoreEv = ev.eventType === 'store_visit' || (typeof ev.page === 'string' && ev.page.startsWith('/loja'));
      const isDomainEv = ev.eventType === 'domain_search' || (ev.eventType === 'other' && typeof ev.productName === 'string' && ev.productName.toLowerCase().startsWith('domínio'));
      const isCheckoutEv = ev.eventType === 'checkout_start' || (typeof ev.page === 'string' && ev.page.startsWith('/checkout'));

      if (ev.eventType === 'link_click') {
        linkClicks++;
        const src = String(ev.metadata?.trafficSource || 'Direto');
        sessionSourceMap.set(sid, src);
        if (!sourceStats.has(src)) sourceStats.set(src, { clicks: 0, sessions: new Set() });
        const st = sourceStats.get(src)!;
        st.clicks++;
        st.sessions.add(sid);
      }
      if (isStoreEv) {
        storeVisits++;
        uniqueStore.add(sid);
      }
      if (isDomainEv) {
        domainSearches++;
        uniqueDomain.add(sid);
      }
      if (ev.eventType === 'product_view') {
        productViews++;
        uniqueProduct.add(sid);
      }
      if (ev.eventType === 'signup') signups++;
      if (ev.eventType === 'add_to_cart') {
        addToCarts++;
        uniqueCart.add(sid);
      }
      if (isCheckoutEv) {
        checkoutStarts++;
        uniqueCheckout.add(sid);
      }
      if (ev.eventType === 'purchase_completed') {
        purchases++;
        uniquePurchasers.add(sid);
      }

      const interestLabel = formatInterestLabel(ev);
      if (interestLabel) {
        if (!interestStats.has(interestLabel)) {
          interestStats.set(interestLabel, { count: 0, sessions: new Set() });
        }
        const ist = interestStats.get(interestLabel)!;
        ist.count++;
        ist.sessions.add(sid);
      }
    }

    const trafficSources = Array.from(sourceStats.entries())
      .map(([source, st]) => {
        let checkouts = 0;
        st.sessions.forEach((sid) => {
          if (uniqueCheckout.has(sid)) checkouts++;
        });
        return {
          source,
          clicks: st.clicks,
          uniqueVisitors: st.sessions.size,
          checkouts,
        };
      })
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, 6);

    const topInterests = Array.from(interestStats.entries())
      .map(([label, st]) => ({
        label,
        count: st.count,
        uniqueVisitors: st.sessions.size,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const meaningfulEvents = (allAffiliateEvents as any[]).filter(
      (e) => e.eventType !== 'page_view' || (typeof e.page === 'string' && e.page !== '/')
    );
    const feedSource = meaningfulEvents.length > 0 ? meaningfulEvents : (allAffiliateEvents as any[]);
    const recentFeed = feedSource.slice(0, 6).map((e) => ({
      _id: String(e._id),
      visitorLabel: e.visitorLabel || buildAnonymizedVisitorLabel(e.sessionId || 'anon'),
      eventType: e.eventType,
      actionLabel: ACTION_LABELS[e.eventType] || ACTION_LABELS.other,
      productName: e.productName || '',
      page: e.page || '/',
      createdAt: e.createdAt,
    }));

    const summary = {
      totalEvents: allAffiliateEvents.length,
      uniqueSessions: uniqueAll.size,
      linkClicks,
      storeVisits,
      uniqueStoreVisitors: uniqueStore.size,
      domainSearches,
      uniqueDomainSearchers: uniqueDomain.size,
      productViews,
      uniqueProductVisitors: uniqueProduct.size,
      signups,
      addToCarts,
      uniqueCartVisitors: uniqueCart.size,
      checkoutStarts,
      uniqueCheckoutVisitors: uniqueCheckout.size,
      purchases,
      uniquePurchasers: uniquePurchasers.size,
    };

    return NextResponse.json({
      success: true,
      summary,
      trafficSources,
      topInterests,
      recentFeed,
      journeys,
      events,
    });
  } catch (error) {
    console.error('[Affiliate Track-Event GET Error]:', error);
    return NextResponse.json(
      { success: false, error: 'Erro ao carregar eventos de monitorização.' },
      { status: 500 }
    );
  }
}
