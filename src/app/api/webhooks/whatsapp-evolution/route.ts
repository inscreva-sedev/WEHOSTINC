import { NextRequest, NextResponse } from 'next/server';
import { timingSafeCompare } from '@/lib/serverAuth';
import { getEvolutionCredentials } from '@/lib/whatsapp/evolutionApi';
import { handleEvolutionWebhookPayload } from '@/lib/whatsapp/processor';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { webhookSecret } = getEvolutionCredentials();
    if (webhookSecret) {
      const headerSecret =
        req.headers.get('x-webhook-secret') ||
        req.headers.get('apikey') ||
        new URL(req.url).searchParams.get('secret') ||
        '';
      if (!timingSafeCompare(headerSecret, webhookSecret)) {
        return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
      }
    }

    const payload = await req.json();

    void handleEvolutionWebhookPayload(payload).catch((err) => {
      console.error('[WhatsApp Evolution Webhook] Erro assíncrono:', err);
    });

    return NextResponse.json({ received: true }, { status: 200 });
  } catch (err) {
    console.error('[WhatsApp Evolution Webhook] Payload inválido:', err);
    return NextResponse.json({ error: 'Payload inválido.' }, { status: 400 });
  }
}
