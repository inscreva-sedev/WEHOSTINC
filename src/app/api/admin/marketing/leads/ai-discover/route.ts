import dns from 'dns';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import MarketingLead from '@/lib/models/MarketingLead';
import {
  detectEmailProvider,
  inferCommercialPriority,
  suggestCorporateDomain,
  suggestCorporateEmail,
} from '@/lib/marketingProspection';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

interface AiCandidateLead {
  companyName: string;
  email: string;
  contactName?: string;
  sector?: string;
  website?: string;
  sourceUrl?: string;
}

async function checkDomainMx(domain: string, timeoutMs = 3000): Promise<'valid' | 'invalid'> {
  if (!domain) return 'invalid';
  try {
    const mxPromise = dns.promises.resolveMx(domain);
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('MX timeout')), timeoutMs)
    );
    const records = await Promise.race([mxPromise, timeoutPromise]);
    if (Array.isArray(records) && records.length > 0) {
      return 'valid';
    }
    return 'invalid';
  } catch {
    return 'invalid';
  }
}

function extractJsonArrayFromText(rawText: string): AiCandidateLead[] {
  if (!rawText) return [];

  // Tentar extrair bloco ```json ... ``` ou o primeiro array [...]
  const fencedMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : rawText.trim();

  const startIdx = candidate.indexOf('[');
  const endIdx = candidate.lastIndexOf(']');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return [];
  }

  try {
    const parsed = JSON.parse(candidate.slice(startIdx, endIdx + 1));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        companyName: String(item.companyName || item.empresa || item.name || '').trim(),
        email: String(item.email || '').toLowerCase().trim(),
        contactName: String(item.contactName || item.contacto || '').trim(),
        sector: String(item.sector || '').trim(),
        website: String(item.website || item.site || '').trim(),
        sourceUrl: String(item.sourceUrl || item.fonte || item.website || '').trim(),
      }));
  } catch {
    return [];
  }
}

async function queryGeminiWithSearch(
  geminiKey: string,
  prompt: string
): Promise<{ text: string; model: string; groundingCount: number }> {
  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  let lastError = 'Falha ao consultar Gemini.';

  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            tools: [{ google_search: {} }],
            generationConfig: {
              temperature: 0.2,
            },
          }),
        }
      );

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        lastError = `Gemini (${model}) HTTP ${res.status}: ${errBody.slice(0, 200)}`;
        continue;
      }

      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts
        .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
        .join('\n')
        .trim();
      const groundingChunks =
        data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];

      if (text) {
        return {
          text,
          model,
          groundingCount: Array.isArray(groundingChunks) ? groundingChunks.length : 0,
        };
      }
      lastError = `Gemini (${model}) retornou resposta vazia.`;
    } catch (err: any) {
      lastError = err?.message || lastError;
    }
  }

  throw new Error(lastError);
}

export async function POST(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiKey) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'GEMINI_API_KEY não configurada no servidor (.env.local).',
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
  const customTag = String(body.tag || 'ia-prospeccao')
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
          // Stream já encerrada pelo cliente
        }
      };

      try {
        await connectDB();

        send({
          type: 'status',
          message: `A pesquisar no Google empresas reais de "${sector}" em "${location}"...`,
        });

        // Recolher amostra de e-mails já existentes para evitar repetições na resposta da IA
        const existingDocs = (await MarketingLead.find({})
          .select('email')
          .limit(300)
          .lean()) as Array<{ email?: string }>;
        const existingSet = new Set(
          existingDocs.map((d) => String(d.email || '').toLowerCase().trim()).filter(Boolean)
        );

        const excludeSample = Array.from(existingSet).slice(0, 40).join(', ');

        const prompt = `Pesquisa no Google empresas reais e ativas do sector "${sector}" localizadas em "${location}" que tenham um endereço de e-mail público de contacto (como gmail.com, info@, geral@, contacto@, comercial@, etc.).

REGRAS OBRIGATÓRIAS:
1. Retorna APENAS empresas reais encontradas nos resultados reais da pesquisa do Google.
2. NUNCA inventes, adivinhes ou fabriques endereços de e-mail. Se não encontrares o e-mail real publicado para uma empresa, NÃO a incluas.
3. Tenta encontrar até ${Math.min(30, limit + 5)} empresas diferentes para garantir pelo menos ${limit} contactos válidos.
4. Evita incluir estes e-mails que já estão na nossa base: ${excludeSample || 'nenhum'}.
5. Devolve a resposta EXCLUSIVAMENTE como um array JSON válido neste formato:
[
  {
    "companyName": "Nome da Empresa",
    "email": "email@encontrado.com",
    "contactName": "Nome do responsável (se visível, senão vazio)",
    "sector": "${sector}",
    "sourceUrl": "URL da página onde o e-mail foi encontrado"
  }
]`;

        const aiResult = await queryGeminiWithSearch(geminiKey, prompt);
        const candidates = extractJsonArrayFromText(aiResult.text);

        send({
          type: 'status',
          message: `Pesquisa concluída (${candidates.length} candidato(s) encontrado(s) via ${aiResult.model}, ${aiResult.groundingCount} fonte(s) Google). A validar e guardar linha a linha...`,
        });

        let created = 0;
        let duplicates = 0;
        let invalidMx = 0;
        let invalidFormat = 0;
        const seenInRun = new Set<string>();

        for (const item of candidates) {
          if (req.signal.aborted) break;
          if (created >= limit) break;

          const email = item.email.toLowerCase().trim();
          const companyName = item.companyName.trim();

          if (!companyName || !EMAIL_REGEX.test(email)) {
            invalidFormat++;
            continue;
          }

          if (seenInRun.has(email) || existingSet.has(email)) {
            duplicates++;
            send({
              type: 'skipped',
              reason: 'duplicate',
              email,
              companyName,
            });
            continue;
          }
          seenInRun.add(email);

          // Confirmar na BD caso não estivesse nos primeiros 300
          const alreadyInDb = await MarketingLead.exists({ email });
          if (alreadyInDb) {
            existingSet.add(email);
            duplicates++;
            send({
              type: 'skipped',
              reason: 'duplicate',
              email,
              companyName,
            });
            continue;
          }

          const domain = email.split('@')[1] || '';
          const mxStatus = await checkDomainMx(domain);
          if (mxStatus !== 'valid') {
            invalidMx++;
            send({
              type: 'skipped',
              reason: 'invalid_mx',
              email,
              companyName,
            });
            continue;
          }

          const leadSector = item.sector || sector;
          const emailProvider = detectEmailProvider(email);
          const suggestedDomain = suggestCorporateDomain(companyName);
          const suggestedEmail = suggestCorporateEmail(companyName, suggestedDomain);
          const priority = inferCommercialPriority(leadSector, emailProvider);

          const noteParts = [`Descoberto via IA (${location})`];
          if (item.sourceUrl) {
            noteParts.push(`Fonte: ${item.sourceUrl}`);
          }

          const doc = await MarketingLead.create({
            companyName,
            email,
            contactName: item.contactName || '',
            sector: leadSector,
            priority,
            status: initialStatus,
            emailProvider,
            suggestedDomain,
            suggestedEmail,
            tags: Array.from(new Set([customTag, 'ia-prospeccao'])),
            notes: noteParts.join(' | '),
            mxValid: 'valid',
            mxCheckedAt: new Date(),
          });

          existingSet.add(email);
          created++;

          send({
            type: 'lead',
            lead: doc.toObject(),
            progress: { created, limit },
          });
        }

        send({
          type: 'done',
          summary: {
            requested: limit,
            candidatesFound: candidates.length,
            created,
            duplicates,
            invalidMx,
            invalidFormat,
            model: aiResult.model,
            groundingCount: aiResult.groundingCount,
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
