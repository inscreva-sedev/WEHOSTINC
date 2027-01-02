import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import MarketingLead from '@/lib/models/MarketingLead';
import {
  AI_ROTATION_LOCATIONS,
  AI_ROTATION_SECTORS,
  EmailFilterMode,
  runSingleDiscoveryPass,
} from '@/lib/marketingAiDiscover';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const openRouterModel = process.env.OPENROUTER_MODEL?.trim() || 'openai/gpt-oss-20b';
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const groqModel = process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-20b';

  if (!geminiKey && !openRouterKey && !groqKey) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Nenhuma chave de IA configurada (GEMINI_API_KEY, OPENROUTER_API_KEY ou GROQ_API_KEY).',
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'Corpo JSON inválido.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const sector = String(body.sector || '').trim() || 'Tecnologia e Serviços';
  const location = String(body.location || '').trim() || 'Maputo, Moçambique';
  const limit = Math.min(25, Math.max(1, Number(body.limit) || 10));
  const initialStatus =
    body.initialStatus === 'validado' ? 'validado' : 'aguarda_validacao';
  const rawEmailFilter = String(body.emailFilter || 'all').trim();
  const emailFilter: EmailFilterMode =
    rawEmailFilter === 'gmail' || rawEmailFilter === 'corporativo' || rawEmailFilter === 'gratuito'
      ? rawEmailFilter
      : 'all';
  const customTag =
    String(body.tag || 'ia-prospeccao')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-') || 'ia-prospeccao';

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          // Stream encerrada pelo cliente
        }
      };

      try {
        await connectDB();

        const existingDocs = (await MarketingLead.find({})
          .select('email')
          .limit(400)
          .lean()) as Array<{ email?: string }>;
        const existingSet = new Set(
          existingDocs.map((d) => String(d.email || '').toLowerCase().trim()).filter(Boolean)
        );

        let totalAccepted = 0;
        let totalCandidates = 0;
        let totalDuplicates = 0;
        let totalInvalidMx = 0;
        let totalInvalidFormat = 0;
        let lastProvider = 'ia';
        let lastModel = openRouterModel;
        let lastGrounding = 0;

        // Até 3 tentativas inteligentes: se a 1.ª busca tiver muitos duplicados, alarga/roda automaticamente
        const maxAttempts = 3;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          if (req.signal.aborted || totalAccepted >= limit) break;

          const remaining = limit - totalAccepted;
          const currentSector =
            attempt === 0
              ? sector
              : attempt === 1
              ? `${sector}`
              : AI_ROTATION_SECTORS[(attempt + sector.length) % AI_ROTATION_SECTORS.length];
          const currentLocation =
            attempt === 0
              ? location
              : AI_ROTATION_LOCATIONS[(attempt + location.length) % AI_ROTATION_LOCATIONS.length];

          send({
            type: 'status',
            message:
              attempt === 0
                ? `A pesquisar empresas reais de "${currentSector}" em "${currentLocation}"...`
                : `Faltam ${remaining} lead(s) para completar a meta - a fazer nova pesquisa em "${currentSector}" (${currentLocation})...`,
          });

          const pass = await runSingleDiscoveryPass({
            sector: currentSector,
            location: currentLocation,
            limit: remaining,
            emailFilter,
            initialStatus,
            tags: [customTag],
            existingSet,
            geminiKey,
            openRouterKey,
            openRouterModel,
            groqKey,
            groqModel,
            signal: req.signal,
            onStatus: (msg) => send({ type: 'status', message: msg }),
            onCandidate: (lead) => {
              totalAccepted++;
              send({
                type: 'lead',
                lead,
                progress: { created: totalAccepted, limit },
              });
            },
            onSkipped: (info) => send({ type: 'skipped', ...info }),
          });

          totalCandidates += pass.foundCandidates;
          totalDuplicates += pass.duplicates;
          totalInvalidMx += pass.invalidMx;
          totalInvalidFormat += pass.invalidFormat;
          lastProvider = pass.provider;
          lastModel = pass.model;
          lastGrounding += pass.groundingCount;
        }

        send({
          type: 'done',
          summary: {
            requested: limit,
            candidatesFound: totalCandidates,
            created: totalAccepted,
            duplicates: totalDuplicates,
            invalidMx: totalInvalidMx,
            invalidFormat: totalInvalidFormat,
            provider: lastProvider,
            model: lastModel,
            groundingCount: lastGrounding,
          },
        });
      } catch (err: any) {
        send({
          type: 'error',
          error: err?.message || 'Erro inesperado na busca com IA.',
        });
      } finally {
        try {
          controller.close();
        } catch {
          // ignore
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
