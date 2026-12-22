import crypto from 'crypto';

const META_GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION?.trim() || 'v21.0';

export function normalizeWhatsAppPhone(raw: string): string {
  return String(raw || '').replace(/\D/g, '');
}

export function getWhatsAppCredentials() {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || '';
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN?.trim() || '';
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim() || '';

  return {
    accessToken,
    phoneNumberId,
    verifyToken,
    appSecret,
    isConfigured: Boolean(accessToken && phoneNumberId),
  };
}

export function verifyWhatsAppWebhookSignature(
  rawBody: string,
  signatureHeader: string | null
): boolean {
  const { appSecret } = getWhatsAppCredentials();
  if (!appSecret) {
    if (process.env.NODE_ENV === 'production') {
      console.error('[WhatsApp] WHATSAPP_APP_SECRET não configurado em produção.');
      return false;
    }
    return true;
  }

  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }

  const receivedHex = signatureHeader.slice('sha256='.length).trim();
  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody, 'utf8')
    .digest('hex');

  const receivedBuf = Buffer.from(receivedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (receivedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(receivedBuf, expectedBuf);
}

export async function sendWhatsAppTextMessage(
  to: string,
  body: string,
  previewUrl = true
): Promise<{ success: boolean; waMessageId?: string; error?: string }> {
  const { accessToken, phoneNumberId, isConfigured } = getWhatsAppCredentials();
  const cleanPhone = normalizeWhatsAppPhone(to);

  if (!cleanPhone) {
    return { success: false, error: 'Número de telefone inválido.' };
  }

  if (!isConfigured) {
    return {
      success: false,
      error: 'WHATSAPP_ACCESS_TOKEN ou WHATSAPP_PHONE_NUMBER_ID não configurados.',
    };
  }

  const trimmedBody = body.trim().slice(0, 4096);
  if (!trimmedBody) {
    return { success: false, error: 'Mensagem vazia.' };
  }

  try {
    const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${phoneNumberId}/messages`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanPhone,
        type: 'text',
        text: {
          preview_url: previewUrl,
          body: trimmedBody,
        },
      }),
      signal: AbortSignal.timeout(15000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = data?.error?.message || `HTTP ${res.status}`;
      console.error('[WhatsApp Cloud API] Erro ao enviar mensagem:', errMsg, data);
      return { success: false, error: errMsg };
    }

    const waMessageId = data?.messages?.[0]?.id;
    return { success: true, waMessageId };
  } catch (err: any) {
    console.error('[WhatsApp Cloud API] Exceção ao enviar mensagem:', err);
    return { success: false, error: err?.message || 'Erro de rede ao enviar WhatsApp.' };
  }
}

export async function markWhatsAppMessageAsRead(messageId: string): Promise<void> {
  const { accessToken, phoneNumberId, isConfigured } = getWhatsAppCredentials();
  if (!isConfigured || !messageId) return;

  try {
    const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${phoneNumberId}/messages`;
    await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: messageId,
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    // Falha silenciosa ao marcar como lida não deve bloquear o fluxo
  }
}

export async function downloadWhatsAppMedia(
  mediaId: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const { accessToken, isConfigured } = getWhatsAppCredentials();
  if (!isConfigured || !mediaId) return null;

  try {
    const metaRes = await fetch(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/${mediaId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!metaRes.ok) return null;
    const metaData = await metaRes.json();
    const mediaUrl = metaData?.url;
    const mimeType = metaData?.mime_type || 'application/octet-stream';
    if (!mediaUrl) return null;

    const fileRes = await fetch(mediaUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(20000),
    });
    if (!fileRes.ok) return null;
    const arrayBuffer = await fileRes.arrayBuffer();
    return { buffer: Buffer.from(arrayBuffer), mimeType };
  } catch (err) {
    console.warn('[WhatsApp] Falha ao baixar mídia:', err);
    return null;
  }
}
