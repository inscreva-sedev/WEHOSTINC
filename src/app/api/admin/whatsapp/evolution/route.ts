import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import {
  getActiveWhatsAppProvider,
  getEvolutionCredentials,
  getEvolutionInstanceStatus,
  logoutEvolutionInstance,
} from '@/lib/whatsapp/evolutionApi';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  const { searchParams } = new URL(req.url);
  const phoneNumber = searchParams.get('number') || undefined;
  const statusOnly = searchParams.get('mode') === 'status';

  const evoStatus = await getEvolutionInstanceStatus(phoneNumber, statusOnly);
  const evoCreds = getEvolutionCredentials();

  return NextResponse.json({
    provider: getActiveWhatsAppProvider(),
    instance: evoCreds.instance,
    managerUrl: evoCreds.baseUrl ? `${evoCreds.baseUrl}/manager` : '',
    ...evoStatus,
  });
}

export async function DELETE(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  const res = await logoutEvolutionInstance();
  if (!res.success) {
    return NextResponse.json(
      { error: res.error || 'Falha ao desconectar WhatsApp.' },
      { status: 502 }
    );
  }
  return NextResponse.json({ success: true });
}
