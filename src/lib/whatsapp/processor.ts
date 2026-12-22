import { connectDB } from '@/lib/mongodb';
import UserModel from '@/lib/models/User';
import { WhatsAppConversation } from '@/models/WhatsAppConversation';
import { WhatsAppMessage } from '@/models/WhatsAppMessage';
import { getWhatsAppAgentConfig } from '@/models/WhatsAppAgentConfig';
import {
  downloadWhatsAppMedia,
  markWhatsAppMessageAsRead,
  normalizeWhatsAppPhone,
  sendWhatsAppTextMessage,
} from './cloudApi';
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

    const sendRes = await sendWhatsAppTextMessage(phone, agentResult.replyText, true);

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
