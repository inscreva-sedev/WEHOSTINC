import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import { WhatsAppConversation } from '@/models/WhatsAppConversation';
import { WhatsAppMessage } from '@/models/WhatsAppMessage';
import {
  fetchEvolutionChatMessages,
  fetchEvolutionChats,
  fetchEvolutionContacts,
} from '@/lib/whatsapp/evolutionApi';
import { normalizeWhatsAppPhone } from '@/lib/whatsapp/cloudApi';

export const dynamic = 'force-dynamic';

function extractMsgText(m: any): string {
  const obj = m?.message || {};
  if (obj.conversation) return String(obj.conversation);
  if (obj.extendedTextMessage?.text) return String(obj.extendedTextMessage.text);
  if (obj.imageMessage) return obj.imageMessage.caption || '[Imagem]';
  if (obj.audioMessage) return '[Áudio]';
  if (obj.documentMessage) return `[Documento: ${obj.documentMessage.fileName || 'arquivo'}]`;
  if (obj.templateMessage) return '[Mensagem de template]';
  return '';
}

export async function POST(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  try {
    await connectDB();

    // Busca chats e agenda de contactos em paralelo
    const [allChats, contactsMap] = await Promise.all([
      fetchEvolutionChats(80),
      fetchEvolutionContacts(),
    ]);

    // Ordena exatamente pelos chats mais recentes primeiro (mesma ordem do WhatsApp)
    const recentChats = [...allChats]
      .filter((c: any) => {
        const jid = String(c?.remoteJid || c?.id || '');
        return (
          jid &&
          !jid.endsWith('@g.us') &&
          !jid.endsWith('@newsletter') &&
          jid !== 'status@broadcast'
        );
      })
      .sort((a: any, b: any) => {
        const tsA = Number(a?.lastMessage?.messageTimestamp || 0) * 1000 || new Date(a?.updatedAt || 0).getTime();
        const tsB = Number(b?.lastMessage?.messageTimestamp || 0) * 1000 || new Date(b?.updatedAt || 0).getTime();
        return tsB - tsA;
      })
      .slice(0, 15);

    // Busca mensagens de todos os chats em paralelo
    const chatBundles = await Promise.all(
      recentChats.map(async (chat: any) => {
        const remoteJid = String(chat?.remoteJid || chat?.id || '');
        const msgs = await fetchEvolutionChatMessages(remoteJid, 20);
        if (msgs.length === 0 && chat?.lastMessage) {
          return { chat, remoteJid, msgs: [chat.lastMessage] };
        }
        return { chat, remoteJid, msgs };
      })
    );

    let importedChats = 0;
    let importedMessages = 0;

    for (const { chat, remoteJid, msgs } of chatBundles) {
      const ordered = [...msgs].sort(
        (a, b) => Number(a?.messageTimestamp || 0) - Number(b?.messageTimestamp || 0)
      );

      // Se vier @lid, tenta extrair o número real em remoteJidAlt de alguma mensagem da conversa
      const altJidMsg = ordered.find((m) =>
        String(m?.key?.remoteJidAlt || '').endsWith('@s.whatsapp.net')
      );
      const rawLidDigits = normalizeWhatsAppPhone(remoteJid.split('@')[0]);
      const effectiveJid =
        remoteJid.endsWith('@lid') && altJidMsg?.key?.remoteJidAlt
          ? String(altJidMsg.key.remoteJidAlt)
          : remoteJid;

      const phone = normalizeWhatsAppPhone(effectiveJid.split('@')[0]);
      if (!phone || msgs.length === 0) continue;

      const lastMsg = ordered[ordered.length - 1];
      const lastTs = lastMsg?.messageTimestamp
        ? new Date(Number(lastMsg.messageTimestamp) * 1000)
        : new Date(chat?.updatedAt || Date.now());

      const customerMsg = ordered.find(
        (m) => !m?.key?.fromMe && m?.pushName && m.pushName !== 'Você' && !/^\d+$/.test(m.pushName)
      );

      // Prioridade de nome: agenda de contactos (findContacts) -> chat.name/pushName -> pushName da mensagem
      const rawCandidate =
        contactsMap.get(effectiveJid) ||
        contactsMap.get(phone) ||
        contactsMap.get(remoteJid) ||
        chat?.name ||
        chat?.pushName ||
        customerMsg?.pushName ||
        '';
      const resolvedName = String(rawCandidate).trim();
      const hasNiceName =
        resolvedName && resolvedName !== 'Cliente WhatsApp' && !/^\d+$/.test(resolvedName);

      const lastText = extractMsgText(lastMsg) || 'Conversa sincronizada';

      const conversation = await WhatsAppConversation.findOneAndUpdate(
        { phone },
        {
          $set: {
            lastMessageText: lastText,
            lastMessageAt: lastTs,
            'metadata.remoteJid': effectiveJid,
            ...(hasNiceName ? { contactName: resolvedName } : {}),
          },
          $setOnInsert: {
            contactName: hasNiceName ? resolvedName : 'Cliente WhatsApp',
            mode: 'human',
            status: 'open',
          },
        },
        { upsert: true, new: true }
      );
      importedChats++;

      // Se antes havia uma conversa duplicada com o ID @lid bruto, migra mensagens e remove duplicado
      if (remoteJid.endsWith('@lid') && rawLidDigits && rawLidDigits !== phone) {
        const oldLidConv = await WhatsAppConversation.findOne({ phone: rawLidDigits }).lean() as any;
        if (oldLidConv && String(oldLidConv._id) !== String(conversation._id)) {
          await WhatsAppMessage.updateMany(
            { conversationId: oldLidConv._id },
            { $set: { conversationId: conversation._id, phone } }
          );
          await WhatsAppConversation.deleteOne({ _id: oldLidConv._id });
        }
      }

      const existingIds = new Set(
        (
          await WhatsAppMessage.find({
            conversationId: conversation._id,
            waMessageId: { $in: ordered.map((m) => String(m?.key?.id || '')).filter(Boolean) },
          })
            .select('waMessageId')
            .lean()
        ).map((x: any) => String(x.waMessageId))
      );

      const toInsert: any[] = [];
      for (const m of ordered) {
        const waId = String(m?.key?.id || '').trim();
        if (!waId || existingIds.has(waId)) continue;

        const text = extractMsgText(m);
        if (!text) continue;

        const fromMe = Boolean(m?.key?.fromMe);
        const ts = m?.messageTimestamp
          ? new Date(Number(m.messageTimestamp) * 1000)
          : new Date();

        toInsert.push({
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
      }

      if (toInsert.length > 0) {
        await WhatsAppMessage.insertMany(toInsert, { ordered: false }).catch(() => null);
        importedMessages += toInsert.length;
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
