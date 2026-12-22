import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import { getWhatsAppAgentConfig } from '@/models/WhatsAppAgentConfig';
import { ConversationTurn, generateWhatsAppAgentReply } from '@/lib/whatsapp/agent';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  try {
    await connectDB();
    const body = await req.json();
    const message = String(body?.message || '').trim();
    const history: ConversationTurn[] = Array.isArray(body?.history) ? body.history : [];

    if (!message) {
      return NextResponse.json({ error: 'message é obrigatório.' }, { status: 400 });
    }

    const config = await getWhatsAppAgentConfig();
    const result = await generateWhatsAppAgentReply({
      phone: '258840000000',
      contactName: String(body?.contactName || 'Cliente Teste'),
      history,
      incomingText: message,
      config,
    });

    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro ao simular resposta do agente.' },
      { status: 500 }
    );
  }
}
