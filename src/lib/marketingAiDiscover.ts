import dns from 'dns';
import MarketingLead from '@/lib/models/MarketingLead';
import {
  detectEmailProvider,
  inferCommercialPriority,
  suggestCorporateDomain,
  suggestCorporateEmail,
} from '@/lib/marketingProspection';

export type EmailFilterMode = 'all' | 'gmail' | 'corporativo' | 'gratuito';

export interface AiCandidateLead {
  companyName: string;
  email: string;
  contactName?: string;
  sector?: string;
  website?: string;
  sourceUrl?: string;
}

export interface PreparedLeadCandidate {
  tempId: string;
  companyName: string;
  email: string;
  contactName: string;
  sector: string;
  priority: 'alta' | 'media' | 'baixa';
  status: 'aguarda_validacao' | 'validado';
  emailProvider: string;
  suggestedDomain: string;
  suggestedEmail: string;
  tags: string[];
  notes: string;
  sourceUrl: string;
  mxValid: 'valid';
}

export const AI_ROTATION_SECTORS = [
  'Tecnologia e Serviços',
  'Construção Civil e Engenharia',
  'Consultoria Empresarial',
  'Imobiliária',
  'Turismo e Hotelaria',
  'Contabilidade e Auditoria',
  'Saúde e Clínicas',
  'Educação e Formação',
  'Logística e Transportes',
  'Comércio e Distribuição',
  'Restauração e Catering',
  'Advocacia e Serviços Jurídicos',
  'Arquitetura e Design',
  'Farmácias e Laboratórios',
  'Energia Solar e Eletricidade',
  'Gráficas e Publicidade',
  'Segurança Privada',
  'Oficinas e Automóveis',
  'Agricultura e Agronegócio',
  'Limpeza e Manutenção Industrial',
];

export const AI_ROTATION_LOCATIONS = [
  'Maputo, Moçambique',
  'Matola, Moçambique',
  'Beira, Moçambique',
  'Nampula, Moçambique',
  'Niassa, Moçambique',
  'Tete, Moçambique',
  'Quelimane, Moçambique',
  'Chimoio, Moçambique',
  'Pemba, Moçambique',
  'Inhambane, Moçambique',
];

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export function getMaputoTodayBounds(): { startOfDayUtc: Date; dateStamp: string } {
  const now = new Date();
  // Maputo é UTC+2 sem horário de verão
  const maputoMs = now.getTime() + 2 * 60 * 60 * 1000;
  const maputoDate = new Date(maputoMs);
  const year = maputoDate.getUTCFullYear();
  const month = maputoDate.getUTCMonth();
  const day = maputoDate.getUTCDate();
  const startOfDayUtc = new Date(Date.UTC(year, month, day, 0, 0, 0) - 2 * 60 * 60 * 1000);
  const dateStamp = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { startOfDayUtc, dateStamp };
}

export async function checkDomainMx(domain: string, timeoutMs = 3000): Promise<'valid' | 'invalid'> {
  if (!domain) return 'invalid';
  try {
    const mxPromise = dns.promises.resolveMx(domain);
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('MX timeout')), timeoutMs)
    );
    const records = await Promise.race([mxPromise, timeoutPromise]);
    return Array.isArray(records) && records.length > 0 ? 'valid' : 'invalid';
  } catch {
    return 'invalid';
  }
}

export function extractJsonArrayFromText(rawText: string): AiCandidateLead[] {
  if (!rawText) return [];
  const fencedMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : rawText.trim();

  const startIdx = candidate.indexOf('[');
  const endIdx = candidate.lastIndexOf(']');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return [];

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

export async function fetchDuckDuckGoSnippets(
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
          `${sector} ${location} site:.co.mz OR site:.com email`,
        ]
      : [
          `${sector} ${location} email contacto`,
          `${sector} ${location} "@gmail.com" OR "geral@" OR "info@"`,
          `${sector} ${location} "co.mz" contacto`,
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
        let rawUrl = (match[1] || '').trim();
        // Extrair URL real se vier no redirect uddg= do DuckDuckGo
        const uddgMatch = rawUrl.match(/[?&]uddg=([^&]+)/);
        if (uddgMatch) {
          try {
            rawUrl = decodeURIComponent(uddgMatch[1]);
          } catch {
            // mantém rawUrl
          }
        }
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

  // Se poucos snippets já contêm '@', lê rapidamente até 4 páginas reais para extrair e-mails
  const withAtCount = results.filter((r) => r.snippet.includes('@')).length;
  if (withAtCount < 3 && results.length > 0) {
    const pagesToProbe = results
      .filter((r) => /^https?:\/\//i.test(r.url) && !/facebook\.com|instagram\.com|linkedin\.com|youtube\.com/i.test(r.url))
      .slice(0, 4);

    await Promise.all(
      pagesToProbe.map(async (item) => {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);
          const pageRes = await fetch(item.url, {
            method: 'GET',
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WEHOSTHERE-Bot/1.0)' },
            signal: controller.signal,
          });
          clearTimeout(timer);
          if (!pageRes.ok) return;
          const text = (await pageRes.text()).slice(0, 80_000);
          const emailsFound = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
          const uniqueEmails = Array.from(new Set(emailsFound.map((e) => e.toLowerCase()))).slice(0, 4);
          if (uniqueEmails.length > 0) {
            item.snippet = `${item.snippet} | E-mails na página: ${uniqueEmails.join(', ')}`;
          }
        } catch {
          // Ignora timeout de página externa
        }
      })
    );
  }

  return results;
}

export async function queryGeminiWithSearch(
  geminiKey: string,
  prompt: string
): Promise<{ text: string; model: string; groundingCount: number; provider: string }> {
  const models = [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-flash-latest',
    'gemini-2.5-flash-lite',
  ];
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
            generationConfig: { temperature: 0.2 },
          }),
        }
      );

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        lastError = `Gemini (${model}) HTTP ${res.status}: ${errBody.slice(0, 180)}`;
        if (res.status === 429 || res.status === 401 || res.status === 403) {
          break;
        }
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
          provider: 'gemini',
        };
      }
      lastError = `Gemini (${model}) retornou resposta vazia.`;
    } catch (err: any) {
      lastError = err?.message || lastError;
    }
  }

  throw new Error(lastError);
}

export async function queryOpenAiCompatibleWithSearch(opts: {
  endpoint: string;
  apiKey: string;
  model: string;
  providerName: 'openrouter' | 'groq';
  sector: string;
  location: string;
  limit: number;
  excludeSample: string;
  emailFilter: EmailFilterMode;
}): Promise<{ text: string; model: string; groundingCount: number; provider: string }> {
  const {
    endpoint,
    apiKey,
    model,
    providerName,
    sector,
    location,
    limit,
    excludeSample,
    emailFilter,
  } = opts;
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
    model,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.1,
    max_tokens: providerName === 'groq' ? 4096 : 1800,
  };

  if (providerName === 'groq' && model.includes('gpt-oss')) {
    payload.reasoning_effort = 'low';
  }

  if (providerName === 'openrouter' && !hasSnippets) {
    payload.plugins = [{ id: 'web', max_results: 8 }];
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
  if (providerName === 'openrouter') {
    headers['HTTP-Referer'] = process.env.NEXT_PUBLIC_SITE_URL || 'https://wehosthere.com';
    headers['X-Title'] = 'WEHOSTHERE Prospection AI';
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`${providerName} (${model}) HTTP ${res.status}: ${errBody.slice(0, 200)}`);
  }

  const data = await res.json();
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) {
    throw new Error(`${providerName} (${model}) retornou resposta vazia.`);
  }

  return {
    text,
    model,
    groundingCount: webResults.length,
    provider: providerName,
  };
}

export interface DiscoverSinglePassOptions {
  sector: string;
  location: string;
  limit: number;
  emailFilter: EmailFilterMode;
  initialStatus: 'aguarda_validacao' | 'validado';
  tags: string[];
  existingSet: Set<string>;
  geminiKey?: string;
  openRouterKey?: string;
  openRouterModel: string;
  groqKey?: string;
  groqModel?: string;
  onStatus?: (msg: string) => void;
  onCandidate?: (lead: PreparedLeadCandidate) => void;
  onSkipped?: (info: { reason: 'duplicate' | 'email_filter' | 'invalid_mx'; email: string; companyName: string }) => void;
  signal?: AbortSignal;
}

export async function runSingleDiscoveryPass(opts: DiscoverSinglePassOptions): Promise<{
  foundCandidates: number;
  accepted: PreparedLeadCandidate[];
  duplicates: number;
  invalidMx: number;
  invalidFormat: number;
  provider: string;
  model: string;
  groundingCount: number;
}> {
  const {
    sector,
    location,
    limit,
    emailFilter,
    initialStatus,
    tags,
    existingSet,
    geminiKey,
    openRouterKey,
    openRouterModel,
    groqKey,
    groqModel = 'openai/gpt-oss-20b',
    onStatus,
    onCandidate,
    onSkipped,
    signal,
  } = opts;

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

  let aiResult: { text: string; model: string; groundingCount: number; provider: string } | null = null;
  let lastProviderError: Error | null = null;

  if (geminiKey) {
    try {
      aiResult = await queryGeminiWithSearch(geminiKey, prompt);
    } catch (geminiErr: any) {
      lastProviderError = geminiErr;
    }
  }

  const sanitizeStatusErr = (msg: string) =>
    msg.replace(/sk-[a-zA-Z0-9_-]+|AIza[a-zA-Z0-9_-]+|gsk_[a-zA-Z0-9_-]+/g, '***');

  if (!aiResult && openRouterKey) {
    try {
      onStatus?.(
        lastProviderError
          ? `Gemini indisponível. A usar OpenRouter (${openRouterModel})...`
          : `A pesquisar "${sector}" em "${location}" via OpenRouter (${openRouterModel})...`
      );
      aiResult = await queryOpenAiCompatibleWithSearch({
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: openRouterKey,
        model: openRouterModel,
        providerName: 'openrouter',
        sector,
        location,
        limit,
        excludeSample,
        emailFilter,
      });
    } catch (orErr: any) {
      lastProviderError = orErr;
    }
  }

  if (!aiResult && groqKey) {
    onStatus?.(
      lastProviderError
        ? `OpenRouter indisponível (${sanitizeStatusErr(String(lastProviderError.message || 'erro')).slice(0, 55)}). A usar Groq (${groqModel})...`
        : `A pesquisar "${sector}" em "${location}" via Groq (${groqModel})...`
    );
    aiResult = await queryOpenAiCompatibleWithSearch({
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: groqKey,
      model: groqModel,
      providerName: 'groq',
      sector,
      location,
      limit,
      excludeSample,
      emailFilter,
    });
  }

  if (!aiResult) {
    throw lastProviderError || new Error('Nenhuma chave de IA configurada.');
  }

  const candidates = extractJsonArrayFromText(aiResult.text);
  const accepted: PreparedLeadCandidate[] = [];
  let duplicates = 0;
  let invalidMx = 0;
  let invalidFormat = 0;

  for (const item of candidates) {
    if (signal?.aborted) break;
    if (accepted.length >= limit) break;

    const email = item.email.toLowerCase().trim();
    const companyName = item.companyName.trim();

    if (!companyName || !EMAIL_REGEX.test(email)) {
      invalidFormat++;
      continue;
    }

    if (existingSet.has(email)) {
      duplicates++;
      onSkipped?.({ reason: 'duplicate', email, companyName });
      continue;
    }

    const alreadyInDb = await MarketingLead.exists({ email });
    if (alreadyInDb) {
      existingSet.add(email);
      duplicates++;
      onSkipped?.({ reason: 'duplicate', email, companyName });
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
      onSkipped?.({ reason: 'email_filter', email, companyName });
      continue;
    }

    const mxStatus = await checkDomainMx(domain);
    if (mxStatus !== 'valid') {
      invalidMx++;
      onSkipped?.({ reason: 'invalid_mx', email, companyName });
      continue;
    }

    const leadSector = item.sector || sector;
    const suggestedDomain = suggestCorporateDomain(companyName);
    const suggestedEmail = suggestCorporateEmail(companyName, suggestedDomain);
    const priority = inferCommercialPriority(leadSector, emailProvider);

    const noteParts = [`Descoberto via IA (${location})`];
    if (item.sourceUrl) noteParts.push(`Fonte: ${item.sourceUrl}`);

    const prepared: PreparedLeadCandidate = {
      tempId: `${email}-${Date.now()}-${accepted.length}`,
      companyName,
      email,
      contactName: item.contactName || '',
      sector: leadSector,
      priority,
      status: initialStatus,
      emailProvider,
      suggestedDomain,
      suggestedEmail,
      tags: Array.from(new Set([...tags, 'ia-prospeccao'])),
      notes: noteParts.join(' | '),
      sourceUrl: item.sourceUrl || '',
      mxValid: 'valid',
    };

    existingSet.add(email);
    accepted.push(prepared);
    onCandidate?.(prepared);
  }

  return {
    foundCandidates: candidates.length,
    accepted,
    duplicates,
    invalidMx,
    invalidFormat,
    provider: aiResult.provider,
    model: aiResult.model,
    groundingCount: aiResult.groundingCount,
  };
}
