import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { getSessionUser } from '@/lib/serverAuth';
import Affiliate from '@/lib/models/Affiliate';
import Commission from '@/lib/models/Commission';
import AffiliateClick from '@/lib/models/AffiliateClick';
import affiliateCache, { CacheKeys } from '@/lib/affiliateCache';

export async function GET(request: NextRequest) {
  try {
    await connectDB();
    
    const { searchParams } = new URL(request.url);
    let userId = searchParams.get('userId');
    const bypassCache = searchParams.get('bypassCache') === 'true';

    // Segurança: validar sessão e impedir acesso ao painel de outro afiliado
    const internalAuthHeader = request.headers.get('x-internal-auth');
    const sessionUser = await getSessionUser(request).catch(() => null);

    if (!internalAuthHeader) {
      if (!sessionUser) {
        return NextResponse.json({ success: false, error: 'Não autenticado' }, { status: 401 });
      }
      const isAdmin = sessionUser.role === 'admin' || sessionUser.role === 'super_admin';
      if (!userId) {
        userId = sessionUser.id;
      } else if (
        !isAdmin &&
        userId !== sessionUser.id &&
        userId.toLowerCase() !== sessionUser.email.toLowerCase()
      ) {
        return NextResponse.json({ success: false, error: 'Acesso negado' }, { status: 403 });
      }
    }

    console.log('[Affiliate Dashboard] Request received with userId:', userId);

    // Se não tiver userId, tentar obter do header de autenticação interna
    if (!userId) {
      const internalAuth = request.headers.get('x-internal-auth');
      if (!internalAuth) {
        console.log('[Affiliate Dashboard] No userId and no internal auth header');
        return NextResponse.json({ success: false, error: 'Afiliado não encontrado' }, { status: 404 });
      }
      
      // REMOVIDO: Fallback perigoso que selecionava o primeiro usuário ativo
      // Isso violava o isolamento de dados. Agora exige userId explícito.
      console.log('[Affiliate Dashboard] userId required - no fallback allowed');
      return NextResponse.json({ success: false, error: 'userId é obrigatório' }, { status: 400 });
    }

    const cacheKey = CacheKeys.AFFILIATE_DASHBOARD(userId);

    // Função para buscar dados do banco
    const fetchFromDatabase = async () => {
      // Get affiliate data - try by userId first, then by email as fallback
      console.log('[Affiliate Dashboard] Searching for affiliate with userId:', userId);
      let affiliate = await Affiliate.findOne({ userId });
      console.log('[Affiliate Dashboard] Affiliate found by userId:', affiliate);
      
      if (!affiliate && userId.includes('@')) {
        // Fallback: try to find by email if userId looks like an email
        console.log('[Affiliate Dashboard] Trying to find by email:', userId);
        affiliate = await Affiliate.findOne({ userId: userId.toLowerCase() });
        console.log('[Affiliate Dashboard] Affiliate found by email:', affiliate);
      }
      
      if (!affiliate) {
        console.log('[Affiliate Dashboard] Affiliate not found in database');
        throw new Error('NOT_FOUND');
      }

      console.log('[Affiliate Dashboard] Affiliate found successfully:', affiliate.affiliateCode);

      // Get commissions
      const commissions = await Commission.find({ affiliateId: affiliate.userId })
        .sort({ createdAt: -1 })
        .limit(50);

      // Get recent clicks (last 30 days)
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      
      const recentClicks = await AffiliateClick.find({
        affiliateId: affiliate.userId,
        clickedAt: { $gte: thirtyDaysAgo.toISOString() }
      }).sort({ clickedAt: -1 }).limit(100);

      // 🎯 Buscar utilizadores cadastrados pelo link deste afiliado (Leads)
      const UserModel = (await import('@/lib/models/User')).default;
      const UserPresenceModel = (await import('@/lib/models/UserPresence')).default;
      const AnalyticsVisitModel = (await import('@/lib/models/AnalyticsVisit')).default;
      const escapedAffCode = String(affiliate.affiliateCode || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const referredUsersDocs = await UserModel.find({
        referredBy: { $regex: new RegExp(`^${escapedAffCode}$`, 'i') }
      }).sort({ createdAt: -1 }).limit(100).lean();

      const referredEmails = referredUsersDocs
        .map((u: any) => String(u.email || '').toLowerCase().trim())
        .filter(Boolean);

      const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const fourteenDaysAgoMs = Date.now() - 14 * 24 * 60 * 60 * 1000;
      const onlineCutoffMs = Date.now() - 5 * 60 * 1000;

      const [presenceDocs, visitDocs] = referredEmails.length > 0
        ? await Promise.all([
            UserPresenceModel.find({ userEmail: { $in: referredEmails } })
              .select('userEmail lastSeen currentPage isOnline')
              .lean(),
            AnalyticsVisitModel.find({
              userEmail: { $in: referredEmails },
              timestamp: { $gte: thirtyDaysAgo.toISOString() },
            })
              .select('userEmail page sessionId timestamp')
              .sort({ timestamp: -1 })
              .limit(1500)
              .lean(),
          ])
        : [[], []];

      const presenceMap = new Map<string, any>(
        (presenceDocs as any[]).map((p) => [String(p.userEmail || '').toLowerCase(), p])
      );

      const visitsByEmail = new Map<string, any[]>();
      for (const v of visitDocs as any[]) {
        const em = String(v.userEmail || '').toLowerCase().trim();
        if (!em) continue;
        if (!visitsByEmail.has(em)) visitsByEmail.set(em, []);
        visitsByEmail.get(em)!.push(v);
      }

      const mapFriendlyArea = (rawPage: string): string => {
        const p = (rawPage || '/').toLowerCase();
        if (p.startsWith('/checkout')) return 'Checkout';
        if (p.startsWith('/loja')) return 'Loja';
        if (p.startsWith('/hospedagem') || p.startsWith('/hosting')) return 'Hospedagem';
        if (p.startsWith('/dominios') || p.startsWith('/dominio-co-mz') || p.startsWith('/domains')) return 'Domínios';
        if (p.startsWith('/email')) return 'E-mail Profissional';
        if (p.startsWith('/criar-site') || p.startsWith('/ai-website-builder') || p.startsWith('/site-quote')) return 'Criação de Sites';
        if (p.startsWith('/academy')) return 'Cursos / Academia';
        if (p.startsWith('/systems') || p.startsWith('/sistema-erp')) return 'Sistemas';
        if (p.startsWith('/vps')) return 'VPS';
        if (p.startsWith('/dashboard')) return 'Painel do Cliente';
        if (p.startsWith('/webmail')) return 'Webmail';
        return 'Página Inicial';
      };

      const isHighIntentPage = (rawPage: string): boolean => {
        const p = (rawPage || '').toLowerCase();
        return (
          p.startsWith('/checkout') ||
          p.startsWith('/loja') ||
          p.startsWith('/hospedagem') ||
          p.startsWith('/dominios') ||
          p.startsWith('/criar-site') ||
          p.startsWith('/vps') ||
          p.startsWith('/systems') ||
          p.startsWith('/academy') ||
          p.startsWith('/email-corporativo')
        );
      };

      const referredUsers = referredUsersDocs.map((u: any) => {
        const emailLower = String(u.email || '').toLowerCase().trim();
        const userHasConverted = commissions.some(
          c => c.referredCustomerEmail?.toLowerCase() === emailLower ||
               c.referredCustomerId === u.id
        ) || (u.plan && u.plan !== 'none');

        const pres = presenceMap.get(emailLower);
        const userVisits = visitsByEmail.get(emailLower) || [];

        // Contar sessões distintas (acessos) nos últimos 30d e 7d
        const sessions30d = new Set<string>();
        const sessions7d = new Set<string>();
        let visitedHighIntent = false;

        for (const v of userVisits) {
          const sid = v.sessionId || v.timestamp?.slice(0, 13) || 's';
          sessions30d.add(sid);
          if (v.timestamp && v.timestamp >= sevenDaysAgoIso) {
            sessions7d.add(sid);
          }
          if (isHighIntentPage(v.page)) {
            visitedHighIntent = true;
          }
        }

        const lastSeenAt = pres?.lastSeen || userVisits[0]?.timestamp || u.createdAt || null;
        const lastSeenMs = lastSeenAt ? new Date(lastSeenAt).getTime() : 0;
        const isOnline = !!(pres?.lastSeen && new Date(pres.lastSeen).getTime() >= onlineCutoffMs);
        const lastRawPage = pres?.currentPage || userVisits[0]?.page || '/';
        if (isHighIntentPage(lastRawPage)) visitedHighIntent = true;

        const visits30d = Math.max(sessions30d.size, isOnline ? 1 : 0);
        const visits7d = Math.max(sessions7d.size, isOnline ? 1 : 0);

        let temperature: 'hot' | 'warm' | 'cold' = 'cold';
        if (isOnline || visits7d >= 3 || (!userHasConverted && visitedHighIntent && visits7d >= 1)) {
          temperature = 'hot';
        } else if (lastSeenMs >= fourteenDaysAgoMs || visits30d >= 1) {
          temperature = 'warm';
        }

        const isHotLead = !userHasConverted && (isOnline || visits7d >= 2 || visitedHighIntent);

        return {
          id: u.id,
          name: u.name || 'Utilizador',
          email: u.email,
          createdAt: u.createdAt,
          status: u.status || 'active',
          plan: u.plan || 'none',
          hasConverted: userHasConverted,
          isOnline,
          lastSeenAt,
          lastArea: mapFriendlyArea(lastRawPage),
          visits30d,
          visits7d,
          temperature,
          isHotLead,
        };
      });

      // Ordenar: online primeiro, depois mais ativos/quentes, depois mais recentes
      referredUsers.sort((a: any, b: any) => {
        if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
        if (a.isHotLead !== b.isHotLead) return a.isHotLead ? -1 : 1;
        if (b.visits30d !== a.visits30d) return b.visits30d - a.visits30d;
        return new Date(b.lastSeenAt || b.createdAt || 0).getTime() - new Date(a.lastSeenAt || a.createdAt || 0).getTime();
      });

      const leadsSummary = {
        total: referredUsers.length,
        onlineNow: referredUsers.filter((u: any) => u.isOnline).length,
        activeThisWeek: referredUsers.filter((u: any) => u.visits7d > 0 || u.isOnline).length,
        hotUnconverted: referredUsers.filter((u: any) => u.isHotLead).length,
        converted: referredUsers.filter((u: any) => u.hasConverted).length,
      };

      // Calculate stats
      const pendingCommissions = commissions.filter(c => c.status === 'pending');
      const approvedCommissions = commissions.filter(c => c.status === 'approved');
      const paidCommissions = commissions.filter(c => c.status === 'paid');

      const stats = {
        totalClicks: affiliate.totalClicks,
        totalConversions: affiliate.totalConversions,
        totalReferredUsers: referredUsers.length,
        conversionRate: affiliate.conversionRate,
        totalEarnings: affiliate.totalEarnings,
        availableBalance: affiliate.availableBalance,
        pendingAmount: pendingCommissions.reduce((sum, c) => sum + c.commissionAmount, 0),
        approvedAmount: approvedCommissions.reduce((sum, c) => sum + c.commissionAmount, 0),
        paidAmount: paidCommissions.reduce((sum, c) => sum + c.commissionAmount, 0),
      };

      const MarketingMaterialModel = (await import('@/lib/models/MarketingMaterial')).default;
      const rawMaterials = await MarketingMaterialModel.find({ isActive: { $ne: false } })
        .sort({ createdAt: -1 })
        .lean();
      const baseAppUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://wehosthere.com';
      const affLink = affiliate.affiliateLink || `${baseAppUrl}/ref/${affiliate.affiliateCode}`;
      const materials = (rawMaterials as any[]).map((m) => ({
        ...m,
        content: String(m.content || '')
          .replace(/\[AFFILIATE_LINK\]/g, affLink)
          .replace(/\[AFFILIATE_CODE\]/g, affiliate.affiliateCode || ''),
      }));

      return {
        affiliate,
        commissions,
        referredUsers,
        leadsSummary,
        recentClicks,
        materials,
        stats
      };
    };

    // Usar cache apenas para afiliados já ativos/verificados; nunca servir estado pendente obsoleto
    if (!bypassCache) {
      const cachedHit = affiliateCache.get<any>(cacheKey);
      if (
        cachedHit?.affiliate?.status === 'active' &&
        Boolean(cachedHit?.affiliate?.payoutDetails?.mpesaPhone)
      ) {
        return NextResponse.json({
          success: true,
          ...cachedHit,
          cached: true,
        });
      }
    }

    try {
      const data = await fetchFromDatabase();
      if (
        data?.affiliate?.status === 'active' &&
        Boolean(data?.affiliate?.payoutDetails?.mpesaPhone)
      ) {
        affiliateCache.set(cacheKey, data, 30 * 1000);
      }
      return NextResponse.json({
        success: true,
        ...data,
        cached: false,
      });
    } catch (error) {
      if ((error as Error).message === 'NOT_FOUND') {
        return NextResponse.json({ success: false, error: 'Afiliado não encontrado' }, { status: 404 });
      }
      throw error;
    }

  } catch (error) {
    console.error('Erro ao buscar dashboard de afiliado:', error);
    return NextResponse.json({ 
      success: false, 
      error: 'Erro ao buscar dashboard de afiliado' 
    }, { status: 500 });
  }
}
