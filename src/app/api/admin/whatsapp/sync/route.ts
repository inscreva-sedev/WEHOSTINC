import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import { WhatsAppConversation } from '@/models/WhatsAppConversation';
import { WhatsAppMessage } from '@/models/WhatsAppMessage';
import {
  fetchEvolutionChatMessages,
  fetchEvolutionChats,
} from '@/lib/whatsapp/evolutionApi';
import { normalizeWhatsAppPhone } from '@/lib/whatsapp/cloudApi';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  try {
    await connectDB();
    const chats = await fetchEvolutionChats(20);
    let importedChats = 0;
    let importedMessages = 0;

    for (const chat of chats) {
      const remoteJid = String(chat?.remoteJid || chat?.id || '');
      const phone = normalizeWhatsAppPhone(remoteJid.split('@')[0]);
      if (!phone) continue;

      const contactName = String(chat?.pushName || chat?.name || 'Cliente WhatsApp').trim();
      const rawMsgs = await fetchEvolutionChatMessages(remoteJid, 15);
      if (rawMsgs.length === 0) continue;

      const ordered = [...rawMsgs].sort(
        (a, b) => Number(a?.messageTimestamp || 0) - Number(b?.messageTimestamp || 0)
      );
      const lastMsg = ordered[ordered.length - 1];
      const lastTs = lastMsg?.messageTimestamp
        ? new Date(Number(lastMsg.messageTimestamp) * 1000)
        : new Date();

      const extractText = (m: any): string => {
        const obj = m?.message || {};
        if (obj.conversation) return String(obj.conversation);
        if (obj.extendedTextMessage?.text) return String(obj.extendedTextMessage.text);
        if (obj.imageMessage) return obj.imageMessage.caption || '[Imagem]';
        if (obj.audioMessage) return '[Áudio]';
        if (obj.documentMessage) return `[Documento: ${obj.documentMessage.fileName || 'arquivo'}]`;
        return '';
      };

      const lastText = extractText(lastMsg) || 'Conversa sincronizada';

      const conversation = await WhatsAppConversation.findOneAndUpdate(
        { phone },
        {
          $setOnInsert: {
            contactName,
            mode: 'human',
            status: 'open',
            lastMessageText: lastText,
            lastMessageAt: lastTs,
          },
        },
        { upsert: true, new: true }
      );
      importedChats++;

      for (const m of ordered) {
        const waId = String(m?.key?.id || '').trim();
        if (!waId) continue;
        const exists = await WhatsAppMessage.exists({ waMessageId: waId });
        if (exists) continue;

        const text = extractText(m);
        if (!text) continue;

        const fromMe = Boolean(m?.key?.fromMe);
        const ts = m?.messageTimestamp
          ? new Date(Number(m.messageTimestamp) * 1000)
          : new Date();

        await WhatsAppMessage.create({
          conversationId: conversation._id,
          phone,
          waMessageId: waId,
          direction: fromMe ? 'outbound' : 'inbound',
          senderType: fromMe ? 'human' : 'customer',
          messageType: 'text',
          text,
          status: fromMe ? 'sent' : 'received',
          createdAt: ts,
        });
        importedMessages++;
      }
    }

    return NextResponse.json({
      success: true,
      importedChats,
      importedMessages,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro ao sincronizar conversas.' },
      { status: 500 }
    );
  }
}
