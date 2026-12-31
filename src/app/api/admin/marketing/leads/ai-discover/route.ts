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
  const models = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-latest', 'gemini-2.5-flash-lite'];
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

type EmailFilterMode = 'all' | 'gmail' | 'corporativo' | 'gratuito';

async function fetchDuckDuckGoSnippets(
  sector: string,
  location: string,
  emailFilter: EmailFilterMode
): Promise<Array<{ title: string; url: string; snippet: string }>> {
  const queries =
    emailFilter === 'gmail'
      ? [
          `${sector} ${location} "@gmail.com"`,
          `${sector} ${location} email "@gmail.com" contacto`,
        ]
      : emailFilter === 'corporativo'
      ? [
          `${sector} ${location} "info@" OR "geral@" OR "contacto@"`,
          `${sector} ${location} "comercial@" OR "vendas@" email`,
        ]
      : [
          `${sector} ${location} email contacto`,
          `${sector} ${location} "@gmail.com" OR "geral@" OR "info@"`,
        ];
  const results: Array<{ title: string; url: string; snippet: string }> = [];
  const seenUrls = new Set<string>();

  for (const q of queries) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(
        `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
        {
          method: 'GET',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept-Language': 'pt-PT,pt;q=0.9,en;q=0.8',
          },
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      if (!res.ok) continue;

      const html = await res.text();
      const blockRegex =
        /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/div>)/gi;

      let match: RegExpExecArray | null;
      while ((match = blockRegex.exec(html)) !== null && results.length < 18) {
        const rawUrl = (match[1] || '').trim();
        const title = (match[2] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const snippet = (match[3] || match[4] || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        if (!rawUrl || seenUrls.has(rawUrl)) continue;
        seenUrls.add(rawUrl);
        results.push({ title, url: rawUrl, snippet });
      }
    } catch {
      // Ignora falha de uma query e tenta a próxima
    }
  }

  return results;
}

async function queryOpenRouterWithSearch(
  openRouterKey: string,
  openRouterModel: string,
  sector: string,
  location: string,
  limit: number,
  excludeSample: string,
  emailFilter: EmailFilterMode
): Promise<{ text: string; model: string; groundingCount: number; provider: string }> {
  const webResults = await fetchDuckDuckGoSnippets(sector, location, emailFilter);
  const hasSnippets = webResults.length > 0;

  const emailRule =
    emailFilter === 'gmail'
      ? 'FILTRO DE E-MAIL OBRIGATÓRIO: Inclui APENAS empresas cujo e-mail público seja @gmail.com (ou @googlemail.com). Ignora e-mails corporativos ou outros provedores.'
      : emailFilter === 'corporativo'
      ? 'FILTRO DE E-MAIL OBRIGATÓRIO: Inclui APENAS empresas com e-mail corporativo de domínio próprio (ex.: info@empresa.co.mz, geral@empresa.com). Ignora @gmail.com, @yahoo, @hotmail e @outlook.'
      : emailFilter === 'gratuito'
      ? 'FILTRO DE E-MAIL OBRIGATÓRIO: Inclui APENAS empresas com e-mail gratuito (@gmail.com, @yahoo, @hotmail, @outlook).'
      : 'Aceita qualquer e-mail público válido (Gmail ou corporativo).';

  const contextBlock = hasSnippets
    ? `\n\nRESULTADOS REAIS DE PESQUISA WEB:\n${webResults
        .map(
          (r, i) =>
            `[${i + 1}] Título: ${r.title}\nURL: ${r.url}\nResumo: ${r.snippet}`
        )
        .join('\n\n')}`
    : '';

  const prompt = `Extrai empresas reais e ativas do sector "${sector}" localizadas em "${location}" que tenham um endereço de e-mail público de contacto (como gmail.com, info@, geral@, contacto@, comercial@, etc.).

REGRAS OBRIGATÓRIAS:
1. Usa APENAS empresas e e-mails reais presentes nos resultados da pesquisa web${hasSnippets ? ' abaixo' : ''}.
2. NUNCA inventes, adivinhes ou fabriques endereços de e-mail. Se não houver e-mail real publicado para uma empresa, NÃO a incluas.
3. ${emailRule}
4. Tenta extrair até ${Math.min(25, limit + 5)} empresas diferentes.
5. Evita incluir estes e-mails que já estão na base: ${excludeSample || 'nenhum'}.
6. Devolve EXCLUSIVAMENTE um array JSON válido neste formato:
[
  {
    "companyName": "Nome da Empresa",
    "email": "email@encontrado.com",
    "contactName": "Nome do responsável (se visível, senão vazio)",
    "sector": "${sector}",
    "sourceUrl": "URL da página onde o e-mail foi encontrado"
  }
]${contextBlock}`;

  const payload: Record<string, unknown> = {
    model: openRouterModel,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.1,
  };

  if (!hasSnippets) {
    payload.plugins = [{ id: 'web', max_results: 8 }];
  }

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${openRouterKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.NEXT_PUBLIC_SITE_URL || 'https://wehosthere.com',
      'X-Title': 'WEHOSTHERE Prospection AI',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`OpenRouter (${openRouterModel}) HTTP ${res.status}: ${errBody.slice(0, 200)}`);
  }

  const data = await res.json();
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) {
    throw new Error(`OpenRouter (${openRouterModel}) retornou resposta vazia.`);
  }

  return {
    text,
    model: openRouterModel,
    groundingCount: webResults.length,
    provider: 'openrouter',
  };
}

export async function POST(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const openRouterModel = process.env.OPENROUTER_MODEL?.trim() || 'openai/gpt-oss-20b';

  if (!geminiKey && !openRouterKey) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Nenhuma chave de IA configurada (GEMINI_API_KEY ou OPENROUTER_API_KEY).',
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

        const emailPromptRule =
          emailFilter === 'gmail'
            ? 'FILTRO DE E-MAIL: Inclui APENAS empresas que usem @gmail.com.'
            : emailFilter === 'corporativo'
            ? 'FILTRO DE E-MAIL: Inclui APENAS empresas com e-mail corporativo próprio (ex.: info@empresa.co.mz), ignorando Gmail/Hotmail/Yahoo/Outlook.'
            : emailFilter === 'gratuito'
            ? 'FILTRO DE E-MAIL: Inclui APENAS empresas com e-mail gratuito (Gmail, Yahoo, Hotmail, Outlook).'
            : 'Aceita e-mails Gmail e corporativos.';

        const prompt = `Pesquisa no Google empresas reais e ativas do sector "${sector}" localizadas em "${location}" que tenham um endereço de e-mail público de contacto (como gmail.com, info@, geral@, contacto@, comercial@, etc.).

REGRAS OBRIGATÓRIAS:
1. Retorna APENAS empresas reais encontradas nos resultados reais da pesquisa do Google.
2. NUNCA inventes, adivinhes ou fabriques endereços de e-mail. Se não encontrares o e-mail real publicado para uma empresa, NÃO a incluas.
3. ${emailPromptRule}
4. Tenta encontrar até ${Math.min(30, limit + 5)} empresas diferentes para garantir pelo menos ${limit} contactos válidos.
5. Evita incluir estes e-mails que já estão na nossa base: ${excludeSample || 'nenhum'}.
6. Devolve a resposta EXCLUSIVAMENTE como um array JSON válido neste formato:
[
  {
    "companyName": "Nome da Empresa",
    "email": "email@encontrado.com",
    "contactName": "Nome do responsável (se visível, senão vazio)",
    "sector": "${sector}",
    "sourceUrl": "URL da página onde o e-mail foi encontrado"
  }
]`;

        let aiResult: { text: string; model: string; groundingCount: number; provider?: string };
        if (geminiKey) {
          try {
            const gemRes = await queryGeminiWithSearch(geminiKey, prompt);
            aiResult = { ...gemRes, provider: 'gemini' };
          } catch (geminiErr: any) {
            if (!openRouterKey) {
              throw geminiErr;
            }
            send({
              type: 'status',
              message: `Gemini indisponível (${String(geminiErr?.message || 'erro').slice(0, 90)}). A usar OpenRouter (${openRouterModel}) com pesquisa web...`,
            });
            aiResult = await queryOpenRouterWithSearch(
              openRouterKey,
              openRouterModel,
              sector,
              location,
              limit,
              excludeSample,
              emailFilter
            );
          }
        } else {
          send({
            type: 'status',
            message: `A pesquisar via OpenRouter (${openRouterModel})...`,
          });
          aiResult = await queryOpenRouterWithSearch(
            openRouterKey!,
            openRouterModel,
            sector,
            location,
            limit,
            excludeSample,
            emailFilter
          );
        }
        const candidates = extractJsonArrayFromText(aiResult.text);

        send({
          type: 'status',
          message: `Pesquisa concluída (${candidates.length} candidato(s) encontrado(s) via ${aiResult.provider || 'ia'}/${aiResult.model}, ${aiResult.groundingCount} fonte(s)). A validar e guardar linha a linha...`,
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
          const emailProvider = detectEmailProvider(email);
          const matchesEmailFilter =
            emailFilter === 'all' ||
            (emailFilter === 'gmail' && emailProvider === 'gmail') ||
            (emailFilter === 'corporativo' && emailProvider === 'corporativo') ||
            (emailFilter === 'gratuito' && emailProvider !== 'corporativo');

          if (!matchesEmailFilter) {
            send({
              type: 'skipped',
              reason: 'email_filter',
              email,
              companyName,
            });
            continue;
          }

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
          const suggestedDomain = suggestCorporateDomain(companyName);
          const suggestedEmail = suggestCorporateEmail(companyName, suggestedDomain);
          const priority = inferCommercialPriority(leadSector, emailProvider);

          const noteParts = [`Descoberto via IA (${location})`];
          if (item.sourceUrl) {
            noteParts.push(`Fonte: ${item.sourceUrl}`);
          }

          const candidatePayload = {
            tempId: `${email}-${Date.now()}-${created}`,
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
            sourceUrl: item.sourceUrl || '',
            mxValid: 'valid' as const,
          };

          existingSet.add(email);
          created++;

          send({
            type: 'lead',
            lead: candidatePayload,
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
