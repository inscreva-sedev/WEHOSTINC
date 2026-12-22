import { NextRequest, NextResponse } from 'next/server';
import { timingSafeCompare } from '@/lib/serverAuth';
import {
  getWhatsAppCredentials,
  verifyWhatsAppWebhookSignature,
} from '@/lib/whatsapp/cloudApi';
import { handleWhatsAppWebhookPayload } from '@/lib/whatsapp/processor';

export const dynamic = 'force-dynamic';

// Verificação do Webhook da Meta (WhatsApp Cloud API)
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token') || '';
  const challenge = searchParams.get('hub.challenge') || '';

  const { verifyToken } = getWhatsAppCredentials();

  if (mode === 'subscribe' && verifyToken && timingSafeCompare(token, verifyToken)) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
    });
  }

  return NextResponse.json({ error: 'Falha na verificação do webhook WhatsApp.' }, { status: 403 });
}

// Receção de eventos e mensagens do WhatsApp Cloud API
export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get('x-hub-signature-256');

    if (!verifyWhatsAppWebhookSignature(rawBody, signature)) {
      return NextResponse.json({ error: 'Assinatura inválida.' }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);

    // Responde imediatamente com 200 OK para evitar retentativas da Meta;
    // o processamento (incl. debounce de mensagens seguidas) corre em segundo plano.
    void handleWhatsAppWebhookPayload(payload).catch((err) => {
      console.error('[WhatsApp Webhook] Erro no processamento assíncrono:', err);
    });

    return NextResponse.json({ received: true }, { status: 200 });
  } catch (err: any) {
    console.error('[WhatsApp Webhook] Erro ao processar requisição:', err);
    return NextResponse.json({ error: 'Payload inválido.' }, { status: 400 });
  }
}
