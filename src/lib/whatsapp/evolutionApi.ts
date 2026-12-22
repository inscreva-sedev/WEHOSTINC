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
  const target = to.includes('@') ? to.trim() : normalizeWhatsAppPhone(to);

  if (!target) {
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
        number: target,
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

export async function getEvolutionInstanceStatus(
  phoneNumber?: string,
  statusOnly = false
): Promise<{
  configured: boolean;
  state: 'open' | 'connecting' | 'close' | 'unconfigured' | 'error';
  qrcode?: string;
  pairingCode?: string;
  connectedPhone?: string;
  profileName?: string;
  counts?: { contacts: number; chats: number; messages: number };
  debugSteps?: string[];
  error?: string;
}> {
  const { baseUrl, apiKey, instance, isConfigured } = getEvolutionCredentials();
  const debugSteps: string[] = [];
  if (!isConfigured) {
    return { configured: false, state: 'unconfigured', debugSteps: ['missing_env_vars'] };
  }

  try {
    const stateRes = await fetch(
      `${baseUrl}/instance/connectionState/${encodeURIComponent(instance)}`,
      {
        headers: { apikey: apiKey },
        signal: AbortSignal.timeout(25000),
      }
    );
    debugSteps.push(`connectionState:http_${stateRes.status}`);

    if (stateRes.ok) {
      const stateData = await stateRes.json();
      const rawState = String(
        stateData?.instance?.state || stateData?.state || 'close'
      ).toLowerCase();

      // Busca sempre info da instância (número, perfil e contadores Contactos/Chats/Mensagens)
      let connectedPhone = '';
      let profileName = '';
      let counts: { contacts: number; chats: number; messages: number } | undefined;
      try {
        const infoRes = await fetch(
          `${baseUrl}/instance/fetchInstances?instanceName=${encodeURIComponent(instance)}`,
          {
            headers: { apikey: apiKey },
            signal: AbortSignal.timeout(8000),
          }
        );
        if (infoRes.ok) {
          const infoData = await infoRes.json();
          const list = Array.isArray(infoData) ? infoData : [infoData];
          const found =
            list.find((item: any) => (item?.name || item?.instance?.instanceName) === instance) ||
            list[0];
          const ownerJid = String(found?.ownerJid || found?.instance?.owner || '');
          if (ownerJid) {
            const digits = ownerJid.split('@')[0].split(':')[0].replace(/\D/g, '');
            if (digits) connectedPhone = `+${digits}`;
          }
          profileName = String(found?.profileName || found?.instance?.profileName || '').trim();
          if (found?._count) {
            counts = {
              contacts: Number(found._count.Contact || 0),
              chats: Number(found._count.Chat || 0),
              messages: Number(found._count.Message || 0),
            };
          }
        }
      } catch {
        // ignore
      }

      if (rawState === 'open') {
        return { configured: true, state: 'open', connectedPhone, profileName, counts, debugSteps };
      }

      // Checagem leve no carregamento do painel: evita iniciar sessão QR sem o admin pedir
      if (statusOnly && !phoneNumber) {
        return {
          configured: true,
          state: rawState === 'connecting' ? 'connecting' : 'close',
          connectedPhone,
          profileName,
          counts,
          debugSteps,
        };
      }

      // Se não está conectado, tenta obter o QR Code (ou Código de Pareamento por número)
      const cleanNumber = normalizeWhatsAppPhone(phoneNumber || '');
      const connectQuery = cleanNumber ? `?number=${encodeURIComponent(cleanNumber)}` : '';
      let connectRes = await fetch(
        `${baseUrl}/instance/connect/${encodeURIComponent(instance)}${connectQuery}`,
        {
          headers: { apikey: apiKey },
          signal: AbortSignal.timeout(cleanNumber ? 35000 : 25000),
        }
      );

      let connectData = connectRes.ok ? await connectRes.json().catch(() => ({})) : {};
      let pairingCode = connectData?.pairingCode || connectData?.qrcode?.pairingCode || '';
      debugSteps.push(
        `connect#1:http_${connectRes.status},count=${connectData?.count ?? 'na'},pairing=${pairingCode ? 'ok' : 'null'},qr=${connectData?.base64 ? 'yes' : 'no'}`
      );

      // Fluxo comprovado na Evolution API v2 (preserva histórico/mensagens!):
      // 1) Se vier pairingCode null (ex.: sessão QR ou conflito 401), faz DELETE /instance/logout
      // 2) Chama /instance/connect?number= até 3x (a 1ª inicializa o socket com count:1/null, a 2ª/3ª devolve o código de 8 dígitos)
      if (cleanNumber && !pairingCode) {
        const logoutRes = await fetch(
          `${baseUrl}/instance/logout/${encodeURIComponent(instance)}`,
          {
            method: 'DELETE',
            headers: { apikey: apiKey },
            signal: AbortSignal.timeout(15000),
          }
        ).catch((err: any) => {
          debugSteps.push(`logout:err_${err?.name || 'fail'}`);
          return null;
        });
        if (logoutRes) {
          debugSteps.push(`logout:http_${logoutRes.status}`);
        }

        for (let attempt = 1; attempt <= 3 && !pairingCode; attempt++) {
          await new Promise((r) => setTimeout(r, 2000));
          try {
            connectRes = await fetch(
              `${baseUrl}/instance/connect/${encodeURIComponent(instance)}?number=${encodeURIComponent(cleanNumber)}`,
              {
                headers: { apikey: apiKey },
                signal: AbortSignal.timeout(35000),
              }
            );
            connectData = connectRes.ok ? await connectRes.json().catch(() => ({})) : {};
            pairingCode = connectData?.pairingCode || connectData?.qrcode?.pairingCode || '';
            debugSteps.push(
              `retry#${attempt}:http_${connectRes.status},count=${connectData?.count ?? 'na'},pairing=${pairingCode ? 'ok' : 'null'},qr=${connectData?.base64 ? 'yes' : 'no'}`
            );
            if (!connectRes.ok && connectData?.message) {
              debugSteps.push(`retry#${attempt}:msg=${String(connectData.message).slice(0, 80)}`);
            }
          } catch (err: any) {
            debugSteps.push(`retry#${attempt}:err_${err?.name || 'fail'}`);
          }
        }

        if (!pairingCode) {
          console.error('[WhatsApp Pairing] Falhou ao gerar pairingCode:', {
            instance,
            cleanNumber,
            rawState,
            debugSteps,
          });
        }
      }

      if (connectRes.ok || pairingCode || connectData?.base64) {
        return {
          configured: true,
          state: rawState === 'connecting' ? 'connecting' : 'close',
          qrcode: connectData?.base64 || connectData?.qrcode?.base64,
          pairingCode: pairingCode || undefined,
          debugSteps,
        };
      }

      return {
        configured: true,
        state: rawState === 'connecting' ? 'connecting' : 'close',
        debugSteps,
        error: connectData?.message || `HTTP ${connectRes.status}`,
      };
    }

    return { configured: true, state: 'error', error: `HTTP ${stateRes.status}`, debugSteps };
  } catch (err: any) {
    debugSteps.push(`exception:${err?.name || 'fail'}:${err?.message || ''}`);
    console.error('[WhatsApp Evolution] Exceção em getEvolutionInstanceStatus:', debugSteps);
    return {
      configured: true,
      state: 'error',
      error: err?.message || 'Não foi possível conectar à Evolution API.',
      debugSteps,
    };
  }
}

export async function logoutEvolutionInstance(): Promise<{
  success: boolean;
  error?: string;
}> {
  const { baseUrl, apiKey, instance, isConfigured } = getEvolutionCredentials();
  if (!isConfigured) {
    return { success: false, error: 'Evolution API não configurada.' };
  }
  try {
    const res = await fetch(`${baseUrl}/instance/logout/${encodeURIComponent(instance)}`, {
      method: 'DELETE',
      headers: { apikey: apiKey },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { success: false, error: data?.message || data?.error || `HTTP ${res.status}` };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao desconectar instância.' };
  }
}

export function isAnyWhatsAppProviderConfigured(): boolean {
  return getEvolutionCredentials().isConfigured || getWhatsAppCredentials().isConfigured;
}


export async function sendEvolutionMediaMessage(params: {
  to: string;
  mediatype: 'image' | 'document' | 'video';
  mimetype: string;
  media: string; // URL pública ou base64 puro
  caption?: string;
  fileName?: string;
}): Promise<{ success: boolean; waMessageId?: string; error?: string }> {
  const { baseUrl, apiKey, instance, isConfigured } = getEvolutionCredentials();
  const target = params.to.includes('@') ? params.to.trim() : normalizeWhatsAppPhone(params.to);
  if (!target) return { success: false, error: 'Número inválido.' };
  if (!isConfigured) return { success: false, error: 'Evolution API não configurada.' };

  try {
    const res = await fetch(`${baseUrl}/message/sendMedia/${encodeURIComponent(instance)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: apiKey },
      body: JSON.stringify({
        number: target,
        mediatype: params.mediatype,
        mimetype: params.mimetype,
        media: params.media,
        caption: params.caption || '',
        fileName: params.fileName || 'arquivo',
      }),
      signal: AbortSignal.timeout(25000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, error: data?.message || data?.error || `HTTP ${res.status}` };
    }
    return { success: true, waMessageId: data?.key?.id || data?.message?.key?.id };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao enviar mídia.' };
  }
}

export async function sendEvolutionAudioMessage(params: {
  to: string;
  audio: string; // URL pública ou base64 puro
}): Promise<{ success: boolean; waMessageId?: string; error?: string }> {
  const { baseUrl, apiKey, instance, isConfigured } = getEvolutionCredentials();
  const target = params.to.includes('@') ? params.to.trim() : normalizeWhatsAppPhone(params.to);
  if (!target) return { success: false, error: 'Número inválido.' };
  if (!isConfigured) return { success: false, error: 'Evolution API não configurada.' };

  try {
    const res = await fetch(
      `${baseUrl}/message/sendWhatsAppAudio/${encodeURIComponent(instance)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: apiKey },
        body: JSON.stringify({
          number: target,
          audio: params.audio,
        }),
        signal: AbortSignal.timeout(25000),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, error: data?.message || data?.error || `HTTP ${res.status}` };
    }
    return { success: true, waMessageId: data?.key?.id || data?.message?.key?.id };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao enviar áudio.' };
  }
}

export async function sendEvolutionStatusMessage(params: {
  type: 'text' | 'image' | 'video';
  content: string; // texto ou URL/base64
  caption?: string;
  backgroundColor?: string;
  font?: number;
}): Promise<{ success: boolean; error?: string }> {
  const { baseUrl, apiKey, instance, isConfigured } = getEvolutionCredentials();
  if (!isConfigured) return { success: false, error: 'Evolution API não configurada.' };

  try {
    // Evolution API v2 exige statusJidList não-vazio; enviar só @s.whatsapp.net (máx 20) evita timeout de criptografia
    let statusJidList: string[] = [];
    try {
      const chats = await fetchEvolutionChats(30);
      statusJidList = chats
        .map((c: any) => String(c?.remoteJid || c?.id || ''))
        .filter((jid) => jid.endsWith('@s.whatsapp.net'))
        .slice(0, 20);
    } catch {
      // ignore
    }

    const res = await fetch(`${baseUrl}/message/sendStatus/${encodeURIComponent(instance)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: apiKey },
      body: JSON.stringify({
        type: params.type,
        content: params.content,
        caption: params.caption || '',
        backgroundColor: params.backgroundColor || '#171a20',
        font: params.font ?? 1,
        allContacts: true,
        ...(statusJidList.length > 0 ? { statusJidList } : {}),
      }),
      signal: AbortSignal.timeout(60000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        (Array.isArray(data?.response?.message) ? data.response.message.join(', ') : null) ||
        data?.message ||
        data?.error ||
        `HTTP ${res.status}`;
      return { success: false, error: String(msg) };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao publicar Status.' };
  }
}

export async function fetchEvolutionChats(limit = 25): Promise<any[]> {
  const { baseUrl, apiKey, instance, isConfigured } = getEvolutionCredentials();
  if (!isConfigured) return [];

  try {
    const res = await fetch(`${baseUrl}/chat/findChats/${encodeURIComponent(instance)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: apiKey },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data) ? data : Array.isArray(data?.chats) ? data.chats : [];
    return list
      .filter((c: any) => {
        const jid = String(c?.remoteJid || c?.id || '');
        return jid && !jid.endsWith('@g.us') && jid !== 'status@broadcast';
      })
      .slice(0, limit);
  } catch {
    return [];
  }
}

export async function fetchEvolutionChatMessages(remoteJid: string, limit = 20): Promise<any[]> {
  const { baseUrl, apiKey, instance, isConfigured } = getEvolutionCredentials();
  if (!isConfigured || !remoteJid) return [];

  try {
    const res = await fetch(`${baseUrl}/chat/findMessages/${encodeURIComponent(instance)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: apiKey },
      body: JSON.stringify({
        where: { key: { remoteJid } },
        limit,
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const records = data?.messages?.records || data?.records || (Array.isArray(data) ? data : []);
    return Array.isArray(records) ? records : [];
  } catch {
    return [];
  }
}


export async function fetchEvolutionContacts(): Promise<Map<string, string>> {
  const { baseUrl, apiKey, instance, isConfigured } = getEvolutionCredentials();
  const map = new Map<string, string>();
  if (!isConfigured) return map;

  try {
    const res = await fetch(`${baseUrl}/chat/findContacts/${encodeURIComponent(instance)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: apiKey },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return map;
    const data = await res.json();
    const list = Array.isArray(data) ? data : [];
    for (const c of list) {
      const jid = String(c?.remoteJid || c?.id || '');
      const name = String(c?.name || c?.verifiedName || c?.pushName || '').trim();
      if (jid && name && !/^\d+$/.test(name)) {
        map.set(jid, name);
        const digits = jid.split('@')[0].replace(/\D/g, '');
        if (digits) map.set(digits, name);
      }
    }
  } catch {
    // ignore
  }
  return map;
}
