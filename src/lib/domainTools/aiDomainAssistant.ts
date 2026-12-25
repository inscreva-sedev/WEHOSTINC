import { callOpenSourceLLM } from '@/lib/emailAssistantCore';
import type { AiDomainAnalysisResult, DomainHealthDashboardResult } from './types';
import { runDomainHealthDashboard } from './domainHealth';
import { normalizeAndValidateDomain } from './validators';
import { formatPlainAiText } from './aiTextFormatter';

function buildDeterministicSuggestedRecords(health: DomainHealthDashboardResult): AiDomainAnalysisResult['suggestedDnsRecords'] {
  const suggestions: AiDomainAnalysisResult['suggestedDnsRecords'] = [];
  const emailCheck = health.checks.find((c) => c.id === 'email_auth');
  const dmarcIssue = health.issues.find((i) => i.title.toLowerCase().includes('dmarc'));
  const spfIssue = health.issues.find((i) => i.title.toLowerCase().includes('spf'));

  if (spfIssue || (emailCheck && emailCheck.earnedPoints < 15)) {
    suggestions.push({
      host: '@',
      type: 'TXT',
      value: 'v=spf1 include:spf.migadu.com ~all',
      purpose: 'SPF padrão para e-mail corporativo WeHostHere (Migadu). Ajuste o include caso utilize outro provedor de e-mail.',
    });
  }

  if (dmarcIssue) {
    suggestions.push({
      host: '_dmarc',
      type: 'TXT',
      value: `v=DMARC1; p=quarantine; pct=100; rua=mailto:dmarc@${health.domain}`,
      purpose: 'Política DMARC para proteger contra spoofing e receber relatórios de entregabilidade.',
    });
  }

  suggestions.push({
    host: '@',
    type: 'CAA',
    value: '0 issue "letsencrypt.org"',
    purpose: 'Opcional (se ainda não tiver CAA): restringe quais Autoridades Certificadoras podem emitir certificados SSL para o domínio.',
  });

  return suggestions;
}

function buildBaselineAnalysis(health: DomainHealthDashboardResult): AiDomainAnalysisResult {
  const criticalOrHigh = health.issues.filter((i) => i.severity === 'critical' || i.severity === 'high');
  const summaryPlainLanguage =
    health.score >= 85
      ? `O domínio ${health.domain} apresenta uma infraestrutura sólida (pontuação ${health.score}/100, nota ${health.grade}). Os serviços principais de DNS, SSL e acesso web estão operacionais, restando apenas otimizações pontuais.`
      : health.score >= 60
        ? `O domínio ${health.domain} está parcialmente saudável (${health.score}/100, nota ${health.grade}), mas tem ${health.issues.length} ponto(s) de atenção que podem afetar entregabilidade de e-mail ou segurança web.`
        : `Atenção: o domínio ${health.domain} obteve ${health.score}/100 (nota ${health.grade}) com ${criticalOrHigh.length} problema(s) crítico(s)/alto(s) que exigem intervenção imediata.`;

  const probableCauses =
    health.issues.length > 0
      ? health.issues.slice(0, 5).map((i) => `${i.category}: ${i.description}`)
      : ['Não foram detetadas falhas técnicas críticas nesta auditoria.'];

  const prioritizedFixes = health.issues.map((issue) => ({
    severity: issue.severity,
    title: issue.title,
    action: issue.recommendation,
  }));

  return {
    domain: health.domain,
    provider: 'WEHOSTHERE Diagnostic Engine (Deterministic)',
    summaryPlainLanguage,
    probableCauses,
    prioritizedFixes,
    suggestedDnsRecords: buildDeterministicSuggestedRecords(health),
    disclaimer:
      'Análise gerada exclusivamente sobre os resultados reais desta verificação. Nenhuma alteração DNS é aplicada automaticamente sem sua autorização explícita.',
    generatedAt: new Date().toISOString(),
  };
}

export async function analyzeDomainDiagnosticsWithAi(params: {
  domain: string;
  healthSnapshot?: DomainHealthDashboardResult | null;
  question?: string;
}): Promise<AiDomainAnalysisResult> {
  const domain = normalizeAndValidateDomain(params.domain).replace(/^www\./i, '');
  const health = params.healthSnapshot || (await runDomainHealthDashboard(domain));
  const baseline = buildBaselineAnalysis(health);

  const systemPrompt = `És o Assistente Técnico de Infraestrutura da WEHOSTHERE.
Analisa APENAS os dados reais fornecidos no JSON do diagnóstico e explica em português claro, elegante e objetivo.
REGRAS ESTRITAS DE CONTEÚDO:
- Nunca inventes registos DNS, IPs, datas ou erros que não estejam presentes nos dados reais.
- Explica problemas técnicos em linguagem acessível, possíveis causas e soluções práticas.
- Responde especificamente à pergunta do utilizador se existir.
- Nunca prometas alterações automáticas no DNS.
REGRAS ESTRITAS DE FORMATAÇÃO:
- PROIBIDO usar Markdown ou travessões (—): nunca escrevas asteriscos (** ou *), crases (\`), hashtags (###), travessões (— ou –), linhas separadoras (---) nem tabelas com pipes (|---|). Usa hífen simples (-) quando precisares de separar texto.
- Organiza o texto em secções claras com títulos simples terminados em dois pontos (ex.: "Resumo geral:", "Estado por área:", "Principais causas:", "O que corrigir primeiro:").
- Usa apenas listas simples com "- " ou numeradas ("1. ", "2. ").`;

  const userPrompt = `Domínio: ${domain}
Pontuação real: ${health.score}/100 (${health.grade})
Checks reais: ${JSON.stringify(health.checks)}
Problemas detetados: ${JSON.stringify(health.issues)}
Snapshot: ${JSON.stringify(health.snapshot)}
${params.question ? `Pergunta do utilizador: ${params.question}` : 'Resume o estado geral, principais causas e o que corrigir primeiro.'}`;

  // 1. Try existing OpenRouter/Groq helper
  try {
    const openRes = await callOpenSourceLLM({ systemPrompt, userPrompt, temperature: 0.35 });
    if (openRes?.text) {
      return {
        ...baseline,
        provider: `AI (${openRes.provider || 'open-llm'}${openRes.model ? `: ${openRes.model}` : ''})`,
        summaryPlainLanguage: formatPlainAiText(openRes.text),
      };
    }
  } catch {
    // fallback below
  }

  // 2. Gemini fallback (reuses existing repo env var GEMINI_API_KEY)
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
          }),
          signal: AbortSignal.timeout(12_000),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text && String(text).trim()) {
          return {
            ...baseline,
            provider: 'AI (Gemini 1.5 Flash)',
            summaryPlainLanguage: formatPlainAiText(String(text)),
          };
        }
      }
    } catch {
      // fallback below
    }
  }

  // 3. OpenAI fallback (reuses existing repo env var OPENAI_API_KEY)
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.3,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content;
        if (text && String(text).trim()) {
          return {
            ...baseline,
            provider: 'AI (OpenAI gpt-4o-mini)',
            summaryPlainLanguage: formatPlainAiText(String(text)),
          };
        }
      }
    } catch {
      // fallback to baseline
    }
  }

  return baseline;
}
