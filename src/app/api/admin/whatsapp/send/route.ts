import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import { WhatsAppConversation } from '@/models/WhatsAppConversation';
import { WhatsAppMessage } from '@/models/WhatsAppMessage';
import { sendWhatsAppMessageUnified } from '@/lib/whatsapp/evolutionApi';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  try {
    await connectDB();
    const { conversationId, text } = await req.json();

    if (!conversationId || !String(text || '').trim()) {
      return NextResponse.json(
        { error: 'conversationId e text são obrigatórios.' },
        { status: 400 }
      );
    }

    const conversation = await WhatsAppConversation.findById(conversationId);
    if (!conversation) {
      return NextResponse.json({ error: 'Conversa não encontrada.' }, { status: 404 });
    }

    const cleanText = String(text).trim();
    const targetJid = String((conversation.metadata as any)?.remoteJid || conversation.phone);
    const sendRes = await sendWhatsAppMessageUnified(targetJid, cleanText);

    const savedMsg = await WhatsAppMessage.create({
      conversationId: conversation._id,
      phone: conversation.phone,
      waMessageId: sendRes.waMessageId || undefined,
      direction: 'outbound',
      senderType: 'human',
      messageType: 'text',
      text: cleanText,
      status: sendRes.success ? 'sent' : 'failed',
      errorMessage: sendRes.error,
    });

    // Ao responder manualmente, assume o atendimento humano para o bot não interromper
    conversation.mode = 'human';
    conversation.lastMessageText = cleanText;
    conversation.lastMessageAt = new Date();
    conversation.unreadCount = 0;
    await conversation.save();

    if (!sendRes.success) {
      return NextResponse.json(
        { error: sendRes.error || 'Falha ao enviar via Meta Cloud API.', message: savedMsg },
        { status: 502 }
      );
    }

    return NextResponse.json({ success: true, message: savedMsg, conversation });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro ao enviar mensagem WhatsApp.' },
      { status: 500 }
    );
  }
}
