import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import { WhatsAppConversation } from '@/models/WhatsAppConversation';
import { WhatsAppMessage } from '@/models/WhatsAppMessage';
import {
  getActiveWhatsAppProvider,
  isAnyWhatsAppProviderConfigured,
} from '@/lib/whatsapp/evolutionApi';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const conversationId = searchParams.get('conversationId');

    if (conversationId) {
      const conversation = await WhatsAppConversation.findById(conversationId).lean();
      if (!conversation) {
        return NextResponse.json({ error: 'Conversa não encontrada.' }, { status: 404 });
      }

      await WhatsAppConversation.updateOne(
        { _id: conversationId },
        { $set: { unreadCount: 0 } }
      );

      const messages = await WhatsAppMessage.find({ conversationId })
        .sort({ createdAt: 1 })
        .limit(120)
        .lean();

      return NextResponse.json({ conversation, messages });
    }

    const statusFilter = searchParams.get('status') || 'all';
    const query = statusFilter !== 'all' ? { status: statusFilter } : {};

    const conversations = await WhatsAppConversation.find(query)
      .sort({ lastMessageAt: -1 })
      .limit(100)
      .lean();

    return NextResponse.json({
      conversations,
      isConfigured: isAnyWhatsAppProviderConfigured(),
      provider: getActiveWhatsAppProvider(),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro ao carregar conversas WhatsApp.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  try {
    await connectDB();
    const body = await req.json();
    const { conversationId, mode, status } = body || {};

    if (!conversationId) {
      return NextResponse.json({ error: 'conversationId é obrigatório.' }, { status: 400 });
    }

    const update: Record<string, any> = {};
    if (mode === 'bot' || mode === 'human') {
      update.mode = mode;
      if (mode === 'bot') update.handoffReason = '';
    }
    if (status === 'open' || status === 'resolved' || status === 'archived') {
      update.status = status;
    }

    const updated = await WhatsAppConversation.findByIdAndUpdate(
      conversationId,
      { $set: update },
      { new: true }
    ).lean();

    if (!updated) {
      return NextResponse.json({ error: 'Conversa não encontrada.' }, { status: 404 });
    }

    return NextResponse.json({ conversation: updated });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro ao atualizar conversa.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const conversationId = searchParams.get('conversationId');

    if (!conversationId) {
      return NextResponse.json({ error: 'conversationId é obrigatório.' }, { status: 400 });
    }

    await WhatsAppMessage.deleteMany({ conversationId });
    const deleted = await WhatsAppConversation.findByIdAndDelete(conversationId).lean();

    if (!deleted) {
      return NextResponse.json({ error: 'Conversa não encontrada.' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro ao apagar conversa.' },
      { status: 500 }
    );
  }
}
