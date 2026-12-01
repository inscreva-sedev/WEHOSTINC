import { NextRequest, NextResponse } from 'next/server';
import type { DomainToolName } from '@/models/DomainToolLog';
import {
  checkToolRateLimit,
  getEffectiveToolSettings,
  recordToolUsage,
  runWithCacheAndDedupe,
  type EffectiveToolSettings,
} from './cache';

export interface ToolExecutionContext {
  settings: EffectiveToolSettings;
  query: string;
  extraParam?: string;
}

export async function extractToolQueryParams(req: NextRequest): Promise<{
  query: string;
  type: string;
  target: string;
}> {
  if (req.method === 'GET') {
    const { searchParams } = new URL(req.url);
    const query =
      searchParams.get('domain') ||
      searchParams.get('query') ||
      searchParams.get('ip') ||
      searchParams.get('url') ||
      searchParams.get('host') ||
      '';
    const type = searchParams.get('type') || '';
    const target = searchParams.get('target') || query;
    return { query: query.trim(), type: type.trim(), target: target.trim() };
  }

  try {
    const body = await req.json();
    const query = String(
      body?.domain || body?.query || body?.ip || body?.url || body?.host || ''
    ).trim();
    const type = String(body?.type || '').trim();
    const target = String(body?.target || query).trim();
    return { query, type, target };
  } catch {
    return { query: '', type: '', target: '' };
  }
}

export async function handleDomainToolRequest<T>(
  req: NextRequest,
  tool: DomainToolName,
  options: {
    getQueryAndKey: (params: { query: string; type: string }) => {
      rawQuery: string;
      normalizedTarget: string;
      cacheKey: string;
    };
    execute: (ctx: ToolExecutionContext) => Promise<{ data: T; provider?: string }>;
  }
): Promise<NextResponse> {
  const startedAt = Date.now();
  const userAgent = req.headers.get('user-agent') || '';
  const settings = await getEffectiveToolSettings();
  const rl = await checkToolRateLimit(req, tool, settings);

  if (settings.disabledTools.includes(tool)) {
    return NextResponse.json(
      {
        success: false,
        error: 'Esta ferramenta encontra-se temporariamente desativada pelo administrador.',
      },
      { status: 503 }
    );
  }

  if (!rl.allowed) {
    const retryAfterSec = Math.max(1, Math.ceil((rl.resetTime - Date.now()) / 1000));
    await recordToolUsage({
      tool,
      query: 'rate_limited',
      normalizedTarget: 'rate_limited',
      success: false,
      cached: false,
      durationMs: Date.now() - startedAt,
      statusCode: 429,
      errorMessage: 'Limite de requisições excedido.',
      ip: rl.ip,
      userAgent,
    });

    return NextResponse.json(
      {
        success: false,
        error: `Limite de consultas excedido. Tente novamente dentro de ${retryAfterSec} segundos.`,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(retryAfterSec) },
      }
    );
  }

  const params = await extractToolQueryParams(req);
  if (!params.query) {
    return NextResponse.json(
      { success: false, error: 'Introduza um domínio, URL ou endereço IP para consultar.' },
      { status: 400 }
    );
  }

  let normalizedTarget = params.query.toLowerCase();
  let cacheKey = `${tool}:${normalizedTarget}`;
  let rawQuery = params.query;

  try {
    const parsed = options.getQueryAndKey(params);
    rawQuery = parsed.rawQuery;
    normalizedTarget = parsed.normalizedTarget;
    cacheKey = parsed.cacheKey;
  } catch (valErr: any) {
    const errMsg = valErr?.message || 'Entrada inválida.';
    await recordToolUsage({
      tool,
      query: params.query,
      normalizedTarget,
      success: false,
      cached: false,
      durationMs: Date.now() - startedAt,
      statusCode: 400,
      errorMessage: errMsg,
      ip: rl.ip,
      userAgent,
    });
    return NextResponse.json({ success: false, error: errMsg }, { status: 400 });
  }

  try {
    const { data, cached } = await runWithCacheAndDedupe<{ data: T; provider?: string }>(
      cacheKey,
      settings.cacheTtlSeconds,
      () =>
        options.execute({
          settings,
          query: rawQuery,
          extraParam: params.type,
        }),
      (res) => {
        const payload = res?.data as any;
        // Skip caching transient network probe failures where no HTTP response code was received
        if (payload && payload.statusCode === null && payload.error) {
          return false;
        }
        return true;
      }
    );

    const durationMs = Date.now() - startedAt;
    await recordToolUsage({
      tool,
      query: rawQuery,
      normalizedTarget,
      success: true,
      cached,
      durationMs,
      provider: data.provider,
      statusCode: 200,
      ip: rl.ip,
      userAgent,
    });

    return NextResponse.json(
      {
        success: true,
        tool,
        cached,
        durationMs,
        data: data.data,
      },
      {
        headers: {
          'X-RateLimit-Remaining': String(rl.remaining),
          'X-DomainTools-Cache': cached ? 'HIT' : 'MISS',
        },
      }
    );
  } catch (err: any) {
    const durationMs = Date.now() - startedAt;
    const message = err?.message || 'Erro ao consultar serviço externo.';
    const status = message.includes('não permitido') || message.includes('inválid') ? 400 : 502;

    await recordToolUsage({
      tool,
      query: rawQuery,
      normalizedTarget,
      success: false,
      cached: false,
      durationMs,
      statusCode: status,
      errorMessage: message,
      ip: rl.ip,
      userAgent,
    });

    return NextResponse.json({ success: false, error: message }, { status });
  }
}
