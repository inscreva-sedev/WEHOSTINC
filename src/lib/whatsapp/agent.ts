import { getWehosthereKnowledgeContext, callOpenSourceLLM } from '@/lib/emailAssistantCore';
import { IWhatsAppAgentConfig } from '@/models/WhatsAppAgentConfig';
import { WHATSAPP_AGENT_TOOLS, executeWhatsAppTool } from './tools';

export interface ConversationTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface WhatsAppAgentResult {
  replyText: string;
  shouldHandoff: boolean;
  handoffReason?: string;
  toolCalls: string[];
  provider: string;
}

export function formatForWhatsApp(raw: string): string {
  return String(raw || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '*$1*')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function transcribeWhatsAppAudio(
  buffer: Buffer,
  mimeType: string
): Promise<string | null> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    try {
      const model = process.env.GEMINI_WHATSAPP_MODEL?.trim() || 'gemini-2.5-flash';
      const base64Audio = buffer.toString('base64');
      const cleanMime = (mimeType || 'audio/ogg').split(';')[0].trim();
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: 'Transcreve fielmente este áudio de cliente no idioma falado (português ou inglês). Devolve apenas a transcrição, sem comentários.',
                  },
                  {
                    inlineData: {
                      mimeType: cleanMime,
                      data: base64Audio,
                    },
                  },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(20000),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text && String(text).trim()) {
          return String(text).trim();
        }
      }
    } catch (err) {
      console.warn('[WhatsApp Audio] Falha na transcrição Gemini:', err);
    }
  }

  const openAiKey = process.env.OPENAI_API_KEY?.trim();
  if (openAiKey) {
    try {
      const cleanMime = (mimeType || 'audio/ogg').split(';')[0].trim();
      const ext = cleanMime.includes('mp4') ? 'm4a' : cleanMime.includes('mpeg') ? 'mp3' : 'ogg';
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(buffer)], { type: cleanMime }), `audio.${ext}`);
      form.append('model', 'whisper-1');

      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${openAiKey}` },
        body: form,
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.text && String(data.text).trim()) {
          return String(data.text).trim();
        }
      }
    } catch (err) {
      console.warn('[WhatsApp Audio] Falha na transcrição Whisper:', err);
    }
  }

  return null;
}

function buildSystemPrompt(
  config: IWhatsAppAgentConfig,
  contactName: string,
  phone: string
): string {
  const knowledge = getWehosthereKnowledgeContext();
  const extraFaq = config.extraFaq?.trim()
    ? `\n\nFAQ & INSTRUÇÕES ADICIONAIS DA EQUIPA:\n${config.extraFaq.trim()}`
    : '';

  return `${config.systemInstructions}

CONTEXTO DO CLIENTE:
- Nome no WhatsApp: ${contactName || 'Cliente'}
- Telefone: +${phone}

${knowledge}${extraFaq}`;
}

async function runWithGemini(
  systemPrompt: string,
  history: ConversationTurn[],
  incomingText: string
): Promise<WhatsAppAgentResult | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const model = process.env.GEMINI_WHATSAPP_MODEL?.trim() || 'gemini-2.5-flash';
  const contents: any[] = history.map((turn) => ({
    role: turn.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: turn.text }],
  }));
  contents.push({ role: 'user', parts: [{ text: incomingText }] });

  const functionDeclarations = WHATSAPP_AGENT_TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }));

  const toolCallsUsed: string[] = [];
  let handoffReason: string | undefined;

  for (let round = 0; round < 3; round++) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          tools: [{ functionDeclarations }],
          generationConfig: { temperature: 0.45 },
        }),
        signal: AbortSignal.timeout(22000),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn(`[WhatsApp Gemini] HTTP ${res.status}:`, errText.slice(0, 300));
      return null;
    }

    const data = await res.json();
    const candidate = data?.candidates?.[0];
    const parts: any[] = candidate?.content?.parts || [];
    const fnCalls = parts.filter((p) => p.functionCall);

    if (fnCalls.length === 0) {
      const text = parts
        .map((p) => p.text || '')
        .join('')
        .trim();
      if (!text) return null;
      return {
        replyText: formatForWhatsApp(text),
        shouldHandoff: Boolean(handoffReason),
        handoffReason,
        toolCalls: toolCallsUsed,
        provider: `gemini:${model}`,
      };
    }

    contents.push({ role: 'model', parts });
    const responseParts: any[] = [];
    for (const fc of fnCalls) {
      const fnName = fc.functionCall.name;
      const fnArgs = fc.functionCall.args || {};
      toolCallsUsed.push(fnName);
      const exec = await executeWhatsAppTool(fnName, fnArgs);
      if (exec.handoffReason) handoffReason = exec.handoffReason;
      responseParts.push({
        functionResponse: {
          name: fnName,
          response: { content: exec.result },
        },
      });
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  return null;
}

async function runWithOpenAI(
  systemPrompt: string,
  history: ConversationTurn[],
  incomingText: string
): Promise<WhatsAppAgentResult | null> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;

  const model = process.env.OPENAI_WHATSAPP_MODEL?.trim() || 'gpt-4o-mini';
  const messages: any[] = [
    { role: 'system', content: systemPrompt },
    ...history.map((t) => ({ role: t.role, content: t.text })),
    { role: 'user', content: incomingText },
  ];

  const tools = WHATSAPP_AGENT_TOOLS.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  const toolCallsUsed: string[] = [];
  let handoffReason: string | undefined;

  for (let round = 0; round < 3; round++) {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        tools,
        temperature: 0.45,
      }),
      signal: AbortSignal.timeout(22000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn(`[WhatsApp OpenAI] HTTP ${res.status}:`, errText.slice(0, 300));
      return null;
    }

    const data = await res.json();
    const msg = data?.choices?.[0]?.message;
    if (!msg) return null;

    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      const text = String(msg.content || '').trim();
      if (!text) return null;
      return {
        replyText: formatForWhatsApp(text),
        shouldHandoff: Boolean(handoffReason),
        handoffReason,
        toolCalls: toolCallsUsed,
        provider: `openai:${model}`,
      };
    }

    messages.push(msg);
    for (const tc of msg.tool_calls) {
      const fnName = tc.function?.name;
      let fnArgs: Record<string, any> = {};
      try {
        fnArgs = JSON.parse(tc.function?.arguments || '{}');
      } catch {
        fnArgs = {};
      }
      toolCallsUsed.push(fnName);
      const exec = await executeWhatsAppTool(fnName, fnArgs);
      if (exec.handoffReason) handoffReason = exec.handoffReason;
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(exec.result),
      });
    }
  }

  return null;
}

export async function generateWhatsAppAgentReply(params: {
  phone: string;
  contactName: string;
  history: ConversationTurn[];
  incomingText: string;
  config: IWhatsAppAgentConfig;
}): Promise<WhatsAppAgentResult> {
  const { phone, contactName, history, incomingText, config } = params;
  const lower = incomingText.toLowerCase();

  // Verifica palavras-chave de transferência imediata para humano
  const matchedKeyword = (config.handoffKeywords || []).find(
    (kw) => kw.trim() && lower.includes(kw.trim().toLowerCase())
  );
  if (matchedKeyword) {
    return {
      replyText:
        'Com certeza! Vou transferir o teu atendimento para um dos nossos especialistas humanos agora mesmo. Em instantes alguém da equipa WEHOSTHERE vai responder por aqui.',
      shouldHandoff: true,
      handoffReason: `Palavra-chave: "${matchedKeyword}"`,
      toolCalls: ['handoff_keyword'],
      provider: 'rule',
    };
  }

  const systemPrompt = buildSystemPrompt(config, contactName, phone);

  const geminiResult = await runWithGemini(systemPrompt, history, incomingText);
  if (geminiResult) return geminiResult;

  const openAiResult = await runWithOpenAI(systemPrompt, history, incomingText);
  if (openAiResult) return openAiResult;

  // Fallback para OpenRouter / Groq já configurados em emailAssistantCore
  const historyBlock = history
    .slice(-8)
    .map((h) => `${h.role === 'user' ? 'Cliente' : 'Assistente'}: ${h.text}`)
    .join('\n');
  const openSource = await callOpenSourceLLM({
    systemPrompt,
    userPrompt: historyBlock
      ? `Histórico recente:\n${historyBlock}\n\nNova mensagem do cliente:\n${incomingText}`
      : incomingText,
    temperature: 0.45,
  });

  if (openSource.text) {
    return {
      replyText: formatForWhatsApp(openSource.text),
      shouldHandoff: false,
      toolCalls: [],
      provider: openSource.provider || 'opensource',
    };
  }

  return {
    replyText:
      'Olá! Obrigado por entrar em contacto com a *WEHOSTHERE*. No momento estou a encaminhar a tua mensagem para um dos nossos consultores, que responderá em breve. Também podes consultar os nossos planos e preços em https://www.wehosthere.com',
    shouldHandoff: true,
    handoffReason: 'Nenhum provedor de IA disponível ou respondeu a tempo',
    toolCalls: ['fallback'],
    provider: 'fallback',
  };
}
