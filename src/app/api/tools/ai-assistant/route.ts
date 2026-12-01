import { NextRequest, NextResponse } from 'next/server';
import { checkToolRateLimit, getEffectiveToolSettings, recordToolUsage } from '@/lib/domainTools/cache';
import { extractRegistrableDomain } from '@/lib/domainTools/validators';
import { analyzeDomainDiagnosticsWithAi } from '@/lib/domainTools/aiDomainAssistant';

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const userAgent = req.headers.get('user-agent') || '';
  const settings = await getEffectiveToolSettings();
  const rl = await checkToolRateLimit(req, 'ai', settings);

  if (settings.disabledTools.includes('ai')) {
    return NextResponse.json(
      { success: false, error: 'Assistente IA desativado temporariamente pelo administrador.' },
      { status: 503 }
    );
  }

  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Limite de consultas ao Assistente IA excedido. Aguarde um minuto.' },
      { status: 429 }
    );
  }

  try {
    const body = await req.json();
    const rawDomain = String(body?.domain || body?.query || '').trim();
    if (!rawDomain) {
      return NextResponse.json(
        { success: false, error: 'Informe o domínio para analisar.' },
        { status: 400 }
      );
    }

    const domain = extractRegistrableDomain(rawDomain);
    const question = body?.question ? String(body.question).trim().slice(0, 400) : undefined;
    const healthSnapshot = body?.healthSnapshot || null;

    const data = await analyzeDomainDiagnosticsWithAi({
      domain,
      healthSnapshot,
      question,
    });

    await recordToolUsage({
      tool: 'ai',
      query: rawDomain,
      normalizedTarget: domain,
      success: true,
      cached: false,
      durationMs: Date.now() - startedAt,
      provider: data.provider,
      statusCode: 200,
      ip: rl.ip,
      userAgent,
    });

    return NextResponse.json({ success: true, data });
  } catch (err: any) {
    const msg = err?.message || 'Erro ao gerar análise técnica com IA.';
    await recordToolUsage({
      tool: 'ai',
      query: 'error',
      normalizedTarget: 'error',
      success: false,
      cached: false,
      durationMs: Date.now() - startedAt,
      statusCode: 400,
      errorMessage: msg,
      ip: rl.ip,
      userAgent,
    });
    return NextResponse.json({ success: false, error: msg }, { status: 400 });
  }
}
