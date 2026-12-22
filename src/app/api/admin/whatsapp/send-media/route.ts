import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import { WhatsAppConversation } from '@/models/WhatsAppConversation';
import { WhatsAppMessage } from '@/models/WhatsAppMessage';
import {
  sendEvolutionAudioMessage,
  sendEvolutionMediaMessage,
} from '@/lib/whatsapp/evolutionApi';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  try {
    await connectDB();
    const { conversationId, mediatype, mimetype, base64Data, caption, fileName } =
      await req.json();

    if (!conversationId || !base64Data || !mediatype) {
      return NextResponse.json(
        { error: 'conversationId, mediatype e base64Data são obrigatórios.' },
        { status: 400 }
      );
    }

    const conversation = await WhatsAppConversation.findById(conversationId);
    if (!conversation) {
      return NextResponse.json({ error: 'Conversa não encontrada.' }, { status: 404 });
    }

    const cleanBase64 = String(base64Data).replace(/^data:[^;]+;base64,/, '');
    const dataUrl = `data:${mimetype || 'application/octet-stream'};base64,${cleanBase64}`;

    let sendRes: { success: boolean; waMessageId?: string; error?: string };
    let msgType: 'image' | 'document' | 'audio' = 'document';
    let displayText = '';

    const targetJid = String((conversation.metadata as any)?.remoteJid || conversation.phone);

    if (mediatype === 'audio') {
      msgType = 'audio';
      displayText = '[Áudio enviado pelo atendente]';
      sendRes = await sendEvolutionAudioMessage({
        to: targetJid,
        audio: cleanBase64,
      });
    } else {
      msgType = mediatype === 'image' ? 'image' : 'document';
      displayText = caption
        ? String(caption).trim()
        : mediatype === 'image'
        ? '[Imagem enviada]'
        : `[Documento: ${fileName || 'arquivo'}]`;
      sendRes = await sendEvolutionMediaMessage({
        to: targetJid,
        mediatype: mediatype === 'image' ? 'image' : 'document',
        mimetype: mimetype || 'application/octet-stream',
        media: cleanBase64,
        caption: caption || '',
        fileName: fileName || 'arquivo',
      });
    }

    const savedMsg = await WhatsAppMessage.create({
      conversationId: conversation._id,
      phone: conversation.phone,
      waMessageId: sendRes.waMessageId || undefined,
      direction: 'outbound',
      senderType: 'human',
      messageType: msgType,
      text: displayText,
      mediaUrl: cleanBase64.length <= 2_800_000 ? dataUrl : undefined,
      mediaMimeType: mimetype || undefined,
      fileName: fileName || undefined,
      status: sendRes.success ? 'sent' : 'failed',
      errorMessage: sendRes.error,
    });

    conversation.mode = 'human';
    conversation.lastMessageText = displayText;
    conversation.lastMessageAt = new Date();
    conversation.unreadCount = 0;
    await conversation.save();

    if (!sendRes.success) {
      return NextResponse.json(
        { error: sendRes.error || 'Falha ao enviar mídia.', message: savedMsg },
        { status: 502 }
      );
    }

    return NextResponse.json({ success: true, message: savedMsg, conversation });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro ao enviar mídia WhatsApp.' },
      { status: 500 }
    );
  }
}
