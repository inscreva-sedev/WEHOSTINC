import { connectDB } from '@/lib/mongodb';
import UserModel from '@/lib/models/User';
import { WhatsAppConversation } from '@/models/WhatsAppConversation';
import { WhatsAppMessage } from '@/models/WhatsAppMessage';
import { getWhatsAppAgentConfig } from '@/models/WhatsAppAgentConfig';
import AdminNotificationModel from '@/lib/models/AdminNotification';
import { sendPushToAdmins } from '@/lib/pushService';
import {
  downloadWhatsAppMedia,
  markWhatsAppMessageAsRead,
  normalizeWhatsAppPhone,
} from './cloudApi';
import {
  downloadEvolutionMediaBase64,
  sendWhatsAppMessageUnified,
} from './evolutionApi';
import { ConversationTurn, generateWhatsAppAgentReply, transcribeWhatsAppAudio } from './agent';

// Buffer em memória para agrupar mensagens seguidas do mesmo cliente (debounce)
const pendingDebounceTimers = new Map<string, NodeJS.Timeout>();

function extractIncomingMessageContent(msg: any): {
  messageType: 'text' | 'audio' | 'image' | 'document' | 'interactive';
  text: string;
  mediaId?: string;
} {
  const type = msg?.type;
  if (type === 'text') {
    return { messageType: 'text', text: String(msg?.text?.body || '').trim() };
  }
  if (type === 'interactive') {
    const reply =
      msg?.interactive?.button_reply?.title ||
      msg?.interactive?.list_reply?.title ||
      '';
    return { messageType: 'interactive', text: String(reply).trim() };
  }
  if (type === 'button') {
    return { messageType: 'interactive', text: String(msg?.button?.text || '').trim() };
  }
  if (type === 'audio') {
    return {
      messageType: 'audio',
      text: '[Áudio recebido]',
      mediaId: msg?.audio?.id,
    };
  }
  if (type === 'image') {
    return {
      messageType: 'image',
      text: msg?.image?.caption ? `[Imagem]: ${msg.image.caption}` : '[Imagem enviada pelo cliente]',
      mediaId: msg?.image?.id,
    };
  }
  if (type === 'document') {
    return {
      messageType: 'document',
      text: msg?.document?.filename
        ? `[Documento enviado: ${msg.document.filename}]`
        : '[Documento enviado pelo cliente]',
      mediaId: msg?.document?.id,
    };
  }
  return { messageType: 'text', text: `[Mensagem do tipo ${type || 'desconhecido'}]` };
}

async function processBotResponseForPhone(phone: string) {
  try {
    await connectDB();
    const config = await getWhatsAppAgentConfig();
    if (!config.enabled) return;

    const conversation = await WhatsAppConversation.findOne({ phone });
    if (!conversation || conversation.mode !== 'bot') return;

    // Busca as últimas mensagens para montar contexto e juntar mensagens recentes não respondidas
    const recentMessages = await WhatsAppMessage.find({ conversationId: conversation._id })
      .sort({ createdAt: -1 })
      .limit(config.maxHistoryMessages || 16)
      .lean();

    const ordered = [...recentMessages].reverse();
    if (ordered.length === 0) return;

    // Agrupa todas as mensagens consecutivas do cliente no final da conversa
    const trailingCustomerTexts: string[] = [];
    let splitIdx = ordered.length;
    for (let i = ordered.length - 1; i >= 0; i--) {
      if (ordered[i].direction === 'inbound') {
        trailingCustomerTexts.unshift(ordered[i].text);
        splitIdx = i;
      } else {
        break;
      }
    }

    if (trailingCustomerTexts.length === 0) return;

    const history: ConversationTurn[] = ordered
      .slice(0, splitIdx)
      .filter((m) => m.text && m.senderType !== 'system')
      .map((m) => ({
        role: m.direction === 'inbound' ? 'user' : 'assistant',
        text: m.text,
      }));

    const combinedIncoming = trailingCustomerTexts.join('\n');

    const agentResult = await generateWhatsAppAgentReply({
      phone,
      contactName: conversation.contactName,
      history,
      incomingText: combinedIncoming,
      config,
    });

    const targetJid = String((conversation.metadata as any)?.remoteJid || phone);
    const sendRes = await sendWhatsAppMessageUnified(targetJid, agentResult.replyText);

    await WhatsAppMessage.create({
      conversationId: conversation._id,
      phone,
      waMessageId: sendRes.waMessageId || undefined,
      direction: 'outbound',
      senderType: 'bot',
      messageType: 'text',
      text: agentResult.replyText,
      status: sendRes.success ? 'sent' : 'failed',
      errorMessage: sendRes.error,
      toolCalls: agentResult.toolCalls,
    });

    conversation.lastMessageText = agentResult.replyText;
    conversation.lastMessageAt = new Date();
    if (agentResult.shouldHandoff) {
      conversation.mode = 'human';
      conversation.handoffReason = agentResult.handoffReason || 'Transferido pelo agente';

      const contactLabel = conversation.contactName || `+${phone}`;
      const reasonText = conversation.handoffReason;
      void AdminNotificationModel.create({
        title: `WhatsApp: Atendimento Humano (${contactLabel})`,
        message: `${reasonText} · Última mensagem: "${combinedIncoming.slice(0, 120)}"`,
        type: 'support_ticket',
        link: '/admin/comunicacao',
        metadata: { channel: 'whatsapp', phone, conversationId: String(conversation._id) },
      }).catch((err: any) => console.warn('[WhatsApp Handoff] Falha AdminNotification:', err));

      void sendPushToAdmins({
        title: `WhatsApp: ${contactLabel}`,
        message: `Bot transferiu para humano (${reasonText}).`,
        url: '/admin/comunicacao',
        tag: `whatsapp-handoff-${phone}`,
      }).catch((err: any) => console.warn('[WhatsApp Handoff] Falha Push:', err));
    }
    await conversation.save();
  } catch (err) {
    console.error(`[WhatsApp Processor] Erro ao responder ${phone}:`, err);
  }
}

function scheduleBotResponse(phone: string, debounceMs: number) {
  const existing = pendingDebounceTimers.get(phone);
  if (existing) {
    clearTimeout(existing);
  }

  if (debounceMs <= 0) {
    void processBotResponseForPhone(phone);
    return;
  }

  const timer = setTimeout(() => {
    pendingDebounceTimers.delete(phone);
    void processBotResponseForPhone(phone);
  }, debounceMs);

  pendingDebounceTimers.set(phone, timer);
}

export async function handleWhatsAppWebhookPayload(payload: any): Promise<void> {
  if (payload?.object !== 'whatsapp_business_account' || !Array.isArray(payload?.entry)) {
    return;
  }

  await connectDB();
  const config = await getWhatsAppAgentConfig();

  for (const entry of payload.entry) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value;
      if (!value) continue;

      // 1. Atualizações de status de entrega (sent, delivered, read, failed)
      if (Array.isArray(value.statuses)) {
        for (const st of value.statuses) {
          if (!st?.id || !st?.status) continue;
          const mappedStatus =
            st.status === 'sent' ||
            st.status === 'delivered' ||
            st.status === 'read' ||
            st.status === 'failed'
              ? st.status
              : null;
          if (mappedStatus) {
            await WhatsAppMessage.updateOne(
              { waMessageId: st.id },
              {
                $set: {
                  status: mappedStatus,
                  ...(st.errors?.[0]?.message ? { errorMessage: st.errors[0].message } : {}),
                },
              }
            );
          }
        }
      }

      // 2. Mensagens recebidas de clientes
      if (!Array.isArray(value.messages) || value.messages.length === 0) continue;

      const contactsMap = new Map<string, string>();
      if (Array.isArray(value.contacts)) {
        for (const c of value.contacts) {
          const clean = normalizeWhatsAppPhone(c?.wa_id || '');
          if (clean && c?.profile?.name) {
            contactsMap.set(clean, String(c.profile.name).trim());
          }
        }
      }

      for (const msg of value.messages) {
        const waMessageId = String(msg?.id || '').trim();
        const phone = normalizeWhatsAppPhone(msg?.from || '');
        if (!phone) continue;

        // Deduplicação contra reenvios da Meta
        if (waMessageId) {
          const alreadyExists = await WhatsAppMessage.exists({ waMessageId });
          if (alreadyExists) continue;
        }

        const extracted = extractIncomingMessageContent(msg);
        let finalText = extracted.text;

        // Transcrição automática se for nota de voz/áudio
        if (extracted.messageType === 'audio' && extracted.mediaId) {
          const media = await downloadWhatsAppMedia(extracted.mediaId);
          if (media) {
            const transcript = await transcribeWhatsAppAudio(media.buffer, media.mimeType);
            if (transcript) {
              finalText = `[Áudio transcrito]: ${transcript}`;
            }
          }
        }

        const contactName = contactsMap.get(phone) || 'Cliente WhatsApp';

        // Tenta associar ao utilizador existente pelo telefone
        let matchedUserId = '';
        try {
          const last9 = phone.slice(-9);
          if (last9.length >= 8) {
            const user = (await UserModel.findOne({
              phone: { $regex: `${last9}$` },
            })
              .select('id _id name')
              .lean()) as any;
            if (user) {
              matchedUserId = String(user.id || user._id || '');
            }
          }
        } catch {
          // ignore
        }

        const now = new Date();
        const conversation = await WhatsAppConversation.findOneAndUpdate(
          { phone },
          {
            $set: {
              lastMessageText: finalText,
              lastMessageAt: now,
              lastInboundAt: now,
              status: 'open',
              ...(contactName !== 'Cliente WhatsApp' ? { contactName } : {}),
              ...(matchedUserId ? { userId: matchedUserId } : {}),
            },
            $inc: { unreadCount: 1 },
            $setOnInsert: {
              mode: 'bot',
            },
          },
          { upsert: true, new: true }
        );

        await WhatsAppMessage.create({
          conversationId: conversation._id,
          phone,
          waMessageId: waMessageId || undefined,
          direction: 'inbound',
          senderType: 'customer',
          messageType: extracted.messageType,
          text: finalText,
          mediaId: extracted.mediaId,
          status: 'received',
        });

        if (waMessageId) {
          void markWhatsAppMessageAsRead(waMessageId);
        }

        if (config.enabled && conversation.mode === 'bot') {
          scheduleBotResponse(phone, config.debounceMs ?? 3500);
        }
      }
    }
  }
}


export async function handleEvolutionWebhookPayload(payload: any): Promise<void> {
  const event = String(payload?.event || '').toLowerCase();
  if (event !== 'messages.upsert' && event !== 'messages_upsert') {
    return;
  }

  const data = payload?.data;
  if (!data?.key) return;

  const rawJid = String(data.key.remoteJid || '');
  const altJid = String(data.key.remoteJidAlt || '');
  const remoteJid =
    rawJid.endsWith('@lid') && altJid.endsWith('@s.whatsapp.net') ? altJid : rawJid;
  // Ignora grupos (@g.us), newsletters e Status/Stories (status@broadcast)
  if (
    !remoteJid ||
    remoteJid.endsWith('@g.us') ||
    remoteJid.endsWith('@newsletter') ||
    remoteJid === 'status@broadcast'
  ) {
    return;
  }

  const phone = normalizeWhatsAppPhone(remoteJid.split('@')[0]);
  if (!phone) return;

  const waMessageId = String(data.key.id || '').trim();
  const fromMe = Boolean(data.key.fromMe);

  await connectDB();

  // Deduplicação: se o próprio bot enviou essa mensagem, já está gravada no banco
  if (waMessageId) {
    const alreadyExists = await WhatsAppMessage.exists({ waMessageId });
    if (alreadyExists) return;
  }

  const msgObj = data.message || {};
  let messageType: 'text' | 'audio' | 'image' | 'document' = 'text';
  let text = '';
  let mediaUrl = '';
  let mediaMimeType = '';
  let fileName = '';

  if (msgObj.conversation) {
    text = String(msgObj.conversation).trim();
  } else if (msgObj.extendedTextMessage?.text) {
    text = String(msgObj.extendedTextMessage.text).trim();
  } else if (msgObj.imageMessage) {
    messageType = 'image';
    text = msgObj.imageMessage.caption
      ? String(msgObj.imageMessage.caption).trim()
      : '[Imagem enviada]';
    const media = await downloadEvolutionMediaBase64(data);
    if (media && media.buffer.length <= 2 * 1024 * 1024) {
      mediaMimeType = media.mimeType || 'image/jpeg';
      mediaUrl = `data:${mediaMimeType};base64,${media.buffer.toString('base64')}`;
    }
  } else if (msgObj.documentMessage) {
    messageType = 'document';
    fileName = String(msgObj.documentMessage.fileName || 'documento');
    text = `[Documento: ${fileName}]`;
  } else if (msgObj.audioMessage) {
    messageType = 'audio';
    text = '[Áudio recebido]';
    const media = await downloadEvolutionMediaBase64(data);
    if (media) {
      if (media.buffer.length <= 2 * 1024 * 1024) {
        mediaMimeType = media.mimeType || 'audio/ogg';
        mediaUrl = `data:${mediaMimeType};base64,${media.buffer.toString('base64')}`;
      }
      if (!fromMe) {
        const transcript = await transcribeWhatsAppAudio(media.buffer, media.mimeType);
        if (transcript) {
          text = `[Áudio transcrito]: ${transcript}`;
        }
      }
    }
  } else {
    return; // Ignora reações, stickers ou eventos de sistema sem texto
  }

  if (!text) return;

  const now = new Date();
  const contactName = !fromMe && data.pushName ? String(data.pushName).trim() : '';

  // Se VOCÊ respondeu manualmente pelo telemóvel (fromMe=true), pausa o bot na conversa!
  if (fromMe) {
    const conversation = await WhatsAppConversation.findOneAndUpdate(
      { phone },
      {
        $set: {
          mode: 'human',
          handoffReason: 'Respondido manualmente pelo telemóvel',
          lastMessageText: text,
          lastMessageAt: now,
          unreadCount: 0,
        },
        $setOnInsert: {
          contactName: 'Cliente WhatsApp',
          status: 'open',
        },
      },
      { upsert: true, new: true }
    );

    await WhatsAppMessage.create({
      conversationId: conversation._id,
      phone,
      waMessageId: waMessageId || undefined,
      direction: 'outbound',
      senderType: 'human',
      messageType,
      text,
      mediaUrl: mediaUrl || undefined,
      mediaMimeType: mediaMimeType || undefined,
      fileName: fileName || undefined,
      status: 'sent',
    });
    return;
  }

  // Mensagem recebida de cliente
  const config = await getWhatsAppAgentConfig();
  let matchedUserId = '';
  try {
    const last9 = phone.slice(-9);
    if (last9.length >= 8) {
      const user = (await UserModel.findOne({ phone: { $regex: `${last9}$` } })
        .select('id _id')
        .lean()) as any;
      if (user) matchedUserId = String(user.id || user._id || '');
    }
  } catch {
    // ignore
  }

  const conversation = await WhatsAppConversation.findOneAndUpdate(
    { phone },
    {
      $set: {
        lastMessageText: text,
        lastMessageAt: now,
        lastInboundAt: now,
        status: 'open',
        'metadata.remoteJid': remoteJid,
        ...(contactName ? { contactName } : {}),
        ...(matchedUserId ? { userId: matchedUserId } : {}),
      },
      $inc: { unreadCount: 1 },
      $setOnInsert: {
        mode: 'bot',
        contactName: contactName || 'Cliente WhatsApp',
      },
    },
    { upsert: true, new: true }
  );

  await WhatsAppMessage.create({
    conversationId: conversation._id,
    phone,
    waMessageId: waMessageId || undefined,
    direction: 'inbound',
    senderType: 'customer',
    messageType,
    text,
    mediaUrl: mediaUrl || undefined,
    mediaMimeType: mediaMimeType || undefined,
    fileName: fileName || undefined,
    status: 'received',
  });

  if (config.enabled && conversation.mode === 'bot') {
    scheduleBotResponse(phone, config.debounceMs ?? 3500);
  }
}
