import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import { DomainToolLog, type DomainToolName } from '@/models/DomainToolLog';
import { DomainToolSettings, DEFAULT_TOOL_SETTINGS } from '@/models/DomainToolSettings';
import { clearDomainToolsCache } from '@/lib/domainTools/cache';

const VALID_TOOLS = new Set<DomainToolName>([
  'whois',
  'rdap',
  'dns',
  'ip',
  'nameservers',
  'website',
  'ssl',
  'availability',
]);

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  const { searchParams } = new URL(req.url);
  const toolFilter = searchParams.get('tool') || 'all';
  const statusFilter = searchParams.get('status') || 'all';
  const limit = Math.min(200, Math.max(10, Number(searchParams.get('limit') || 60)));

  try {
    await connectDB();

    const filter: Record<string, any> = {};
    if (toolFilter !== 'all' && VALID_TOOLS.has(toolFilter as DomainToolName)) {
      filter.tool = toolFilter;
    }
    if (statusFilter === 'success') filter.success = true;
    if (statusFilter === 'error') filter.success = false;

    const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [
      logs,
      recentErrors,
      totalCount,
      successCount,
      cachedCount,
      last24hCount,
      byToolAgg,
      settingsDoc,
    ] = await Promise.all([
      DomainToolLog.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
      DomainToolLog.find({ success: false }).sort({ createdAt: -1 }).limit(30).lean(),
      DomainToolLog.countDocuments({}),
      DomainToolLog.countDocuments({ success: true }),
      DomainToolLog.countDocuments({ cached: true }),
      DomainToolLog.countDocuments({ createdAt: { $gte: last24h } }),
      DomainToolLog.aggregate([
        {
          $group: {
            _id: '$tool',
            total: { $sum: 1 },
            errors: { $sum: { $cond: [{ $eq: ['$success', false] }, 1, 0] } },
            cached: { $sum: { $cond: [{ $eq: ['$cached', true] }, 1, 0] } },
            avgDurationMs: { $avg: '$durationMs' },
          },
        },
        { $sort: { total: -1 } },
      ]),
      DomainToolSettings.findOne({ key: 'global' }).lean(),
    ]);

    const avgLatencyAgg = await DomainToolLog.aggregate([
      { $match: { cached: false } },
      { $group: { _id: null, avgMs: { $avg: '$durationMs' } } },
    ]);

    const avgLatencyMs = Math.round(avgLatencyAgg?.[0]?.avgMs || 0);
    const errorCount = Math.max(0, totalCount - successCount);

    return NextResponse.json({
      success: true,
      stats: {
        totalQueries: totalCount,
        last24hQueries: last24hCount,
        successCount,
        errorCount,
        cachedCount,
        cacheHitRate: totalCount > 0 ? Math.round((cachedCount / totalCount) * 100) : 0,
        errorRate: totalCount > 0 ? Math.round((errorCount / totalCount) * 100) : 0,
        avgLatencyMs,
        byTool: byToolAgg.map((item: any) => ({
          tool: item._id,
          total: item.total,
          errors: item.errors,
          cached: item.cached,
          avgDurationMs: Math.round(item.avgDurationMs || 0),
        })),
      },
      logs,
      recentErrors,
      settings: settingsDoc || DEFAULT_TOOL_SETTINGS,
    });
  } catch (err: any) {
    console.error('[AdminTools GET] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao carregar dados do Domain Tools.' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    const body = await req.json();

    if (body?.action === 'clear_cache') {
      clearDomainToolsCache();
      return NextResponse.json({ success: true, message: 'Cache limpa com sucesso.' });
    }

    await connectDB();

    const rateLimitMaxRequests = Math.min(
      500,
      Math.max(5, Number(body?.rateLimitMaxRequests ?? DEFAULT_TOOL_SETTINGS.rateLimitMaxRequests))
    );
    const rateLimitWindowMs = Math.min(
      3_600_000,
      Math.max(10_000, Number(body?.rateLimitWindowMs ?? DEFAULT_TOOL_SETTINGS.rateLimitWindowMs))
    );
    const cacheTtlSeconds = Math.min(
      86_400,
      Math.max(0, Number(body?.cacheTtlSeconds ?? DEFAULT_TOOL_SETTINGS.cacheTtlSeconds))
    );
    const requestTimeoutMs = Math.min(
      25_000,
      Math.max(2_000, Number(body?.requestTimeoutMs ?? DEFAULT_TOOL_SETTINGS.requestTimeoutMs))
    );

    const disabledTools = Array.isArray(body?.disabledTools)
      ? body.disabledTools.filter((t: any) => VALID_TOOLS.has(t))
      : [];

    const incomingProviders = body?.providers || {};
    const dnsResolvers = Array.isArray(incomingProviders.dnsResolvers)
      ? incomingProviders.dnsResolvers.map((s: any) => String(s).trim()).filter(Boolean)
      : DEFAULT_TOOL_SETTINGS.providers.dnsResolvers;

    const ipPrimaryProvider = ['iana-rdap', 'ipapi', 'ipwhois'].includes(incomingProviders.ipPrimaryProvider)
      ? incomingProviders.ipPrimaryProvider
      : DEFAULT_TOOL_SETTINGS.providers.ipPrimaryProvider;

    const updated = await DomainToolSettings.findOneAndUpdate(
      { key: 'global' },
      {
        $set: {
          key: 'global',
          rateLimitMaxRequests,
          rateLimitWindowMs,
          cacheTtlSeconds,
          requestTimeoutMs,
          disabledTools,
          providers: {
            ianaRdapBootstrapUrl: String(
              incomingProviders.ianaRdapBootstrapUrl || DEFAULT_TOOL_SETTINGS.providers.ianaRdapBootstrapUrl
            ).trim(),
            rdapFallbackBaseUrl: String(
              incomingProviders.rdapFallbackBaseUrl || DEFAULT_TOOL_SETTINGS.providers.rdapFallbackBaseUrl
            ).trim(),
            dnsResolvers: dnsResolvers.length > 0 ? dnsResolvers : DEFAULT_TOOL_SETTINGS.providers.dnsResolvers,
            dohPrimaryUrl: String(
              incomingProviders.dohPrimaryUrl || DEFAULT_TOOL_SETTINGS.providers.dohPrimaryUrl
            ).trim(),
            dohSecondaryUrl: String(
              incomingProviders.dohSecondaryUrl || DEFAULT_TOOL_SETTINGS.providers.dohSecondaryUrl
            ).trim(),
            ipPrimaryProvider,
            enableWhoisFallback:
              typeof incomingProviders.enableWhoisFallback === 'boolean'
                ? incomingProviders.enableWhoisFallback
                : true,
            enableRegistrarCheck:
              typeof incomingProviders.enableRegistrarCheck === 'boolean'
                ? incomingProviders.enableRegistrarCheck
                : true,
          },
          updatedBy: auth.user.email,
        },
      },
      { upsert: true, new: true }
    ).lean();

    clearDomainToolsCache();

    return NextResponse.json({
      success: true,
      message: 'Configurações do Domain Tools atualizadas com sucesso.',
      settings: updated,
    });
  } catch (err: any) {
    console.error('[AdminTools PUT] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao guardar configurações.' },
      { status: 500 }
    );
  }
}
