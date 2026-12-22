import {
  getWhatsAppCredentials,
  normalizeWhatsAppPhone,
  sendWhatsAppTextMessage,
} from './cloudApi';

export type WhatsAppProviderType = 'evolution' | 'meta';

export function getEvolutionCredentials() {
  const baseUrl = (process.env.EVOLUTION_API_URL?.trim() || '').replace(/\/+$/, '');
  const apiKey = process.env.EVOLUTION_API_KEY?.trim() || '';
  const instance = process.env.EVOLUTION_INSTANCE_NAME?.trim() || 'wehosthere';
  const webhookSecret = process.env.EVOLUTION_WEBHOOK_SECRET?.trim() || '';

  return {
    baseUrl,
    apiKey,
    instance,
    webhookSecret,
    isConfigured: Boolean(baseUrl && apiKey && instance),
  };
}

export function getActiveWhatsAppProvider(): WhatsAppProviderType {
  const explicit = (process.env.WHATSAPP_PROVIDER || '').trim().toLowerCase();
  if (explicit === 'evolution') return 'evolution';
  if (explicit === 'meta') return 'meta';

  const evo = getEvolutionCredentials();
  if (evo.isConfigured) return 'evolution';
  return 'meta';
}

export async function sendEvolutionTextMessage(
  to: string,
  body: string
): Promise<{ success: boolean; waMessageId?: string; error?: string }> {
  const { baseUrl, apiKey, instance, isConfigured } = getEvolutionCredentials();
  const cleanPhone = normalizeWhatsAppPhone(to);

  if (!cleanPhone) {
    return { success: false, error: 'Número de telefone inválido.' };
  }
  if (!isConfigured) {
    return {
      success: false,
      error: 'EVOLUTION_API_URL ou EVOLUTION_API_KEY não configurados.',
    };
  }

  const trimmedBody = body.trim().slice(0, 4096);
  if (!trimmedBody) {
    return { success: false, error: 'Mensagem vazia.' };
  }

  try {
    const res = await fetch(`${baseUrl}/message/sendText/${encodeURIComponent(instance)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: apiKey,
      },
      body: JSON.stringify({
        number: cleanPhone,
        text: trimmedBody,
        delay: 800,
      }),
      signal: AbortSignal.timeout(15000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = data?.message || data?.error || `HTTP ${res.status}`;
      console.error('[Evolution API] Erro ao enviar mensagem:', errMsg);
      return { success: false, error: String(errMsg) };
    }

    const waMessageId = data?.key?.id || data?.message?.key?.id;
    return { success: true, waMessageId };
  } catch (err: any) {
    console.error('[Evolution API] Exceção ao enviar:', err);
    return { success: false, error: err?.message || 'Erro de rede na Evolution API.' };
  }
}

export async function sendWhatsAppMessageUnified(
  to: string,
  body: string
): Promise<{ success: boolean; waMessageId?: string; error?: string; provider: WhatsAppProviderType }> {
  const provider = getActiveWhatsAppProvider();
  if (provider === 'evolution') {
    const res = await sendEvolutionTextMessage(to, body);
    return { ...res, provider: 'evolution' };
  }
  const metaRes = await sendWhatsAppTextMessage(to, body, true);
  return { ...metaRes, provider: 'meta' };
}

export async function downloadEvolutionMediaBase64(
  messagePayload: any
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const { baseUrl, apiKey, instance, isConfigured } = getEvolutionCredentials();
  if (!isConfigured || !messagePayload) return null;

  try {
    const res = await fetch(
      `${baseUrl}/chat/getBase64FromMediaMessage/${encodeURIComponent(instance)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: apiKey,
        },
        body: JSON.stringify({
          message: messagePayload,
          convertToMp4: false,
        }),
        signal: AbortSignal.timeout(20000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const base64 = data?.base64;
    if (!base64) return null;

    const cleanBase64 = String(base64).replace(/^data:[^;]+;base64,/, '');
    const mimeType = data?.mimetype || 'audio/ogg';
    return { buffer: Buffer.from(cleanBase64, 'base64'), mimeType };
  } catch (err) {
    console.warn('[Evolution API] Falha ao baixar mídia:', err);
    return null;
  }
}

export async function getEvolutionInstanceStatus(phoneNumber?: string): Promise<{
  configured: boolean;
  state: 'open' | 'connecting' | 'close' | 'unconfigured' | 'error';
  qrcode?: string;
  pairingCode?: string;
  error?: string;
}> {
  const { baseUrl, apiKey, instance, isConfigured } = getEvolutionCredentials();
  if (!isConfigured) {
    return { configured: false, state: 'unconfigured' };
  }

  try {
    const stateRes = await fetch(
      `${baseUrl}/instance/connectionState/${encodeURIComponent(instance)}`,
      {
        headers: { apikey: apiKey },
        signal: AbortSignal.timeout(25000),
      }
    );

    if (stateRes.ok) {
      const stateData = await stateRes.json();
      const rawState = String(
        stateData?.instance?.state || stateData?.state || 'close'
      ).toLowerCase();

      if (rawState === 'open') {
        return { configured: true, state: 'open' };
      }

      // Se não está conectado, tenta obter o QR Code (ou Código de Pareamento por número)
      const cleanNumber = normalizeWhatsAppPhone(phoneNumber || '');
      const connectQuery = cleanNumber ? `?number=${encodeURIComponent(cleanNumber)}` : '';
      const connectRes = await fetch(
        `${baseUrl}/instance/connect/${encodeURIComponent(instance)}${connectQuery}`,
        {
          headers: { apikey: apiKey },
          signal: AbortSignal.timeout(25000),
        }
      );
      if (connectRes.ok) {
        const connectData = await connectRes.json();
        return {
          configured: true,
          state: rawState === 'connecting' ? 'connecting' : 'close',
          qrcode: connectData?.base64 || connectData?.qrcode?.base64,
          pairingCode: connectData?.pairingCode,
        };
      }

      return {
        configured: true,
        state: rawState === 'connecting' ? 'connecting' : 'close',
      };
    }

    return { configured: true, state: 'error', error: `HTTP ${stateRes.status}` };
  } catch (err: any) {
    return {
      configured: true,
      state: 'error',
      error: err?.message || 'Não foi possível conectar à Evolution API.',
    };
  }
}

export function isAnyWhatsAppProviderConfigured(): boolean {
  return getEvolutionCredentials().isConfigured || getWhatsAppCredentials().isConfigured;
}
