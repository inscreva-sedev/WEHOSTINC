import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import {
  getActiveWhatsAppProvider,
  getEvolutionCredentials,
  getEvolutionInstanceStatus,
} from '@/lib/whatsapp/evolutionApi';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  const { searchParams } = new URL(req.url);
  const phoneNumber = searchParams.get('number') || undefined;

  const evoStatus = await getEvolutionInstanceStatus(phoneNumber);
  const evoCreds = getEvolutionCredentials();

  return NextResponse.json({
    provider: getActiveWhatsAppProvider(),
    instance: evoCreds.instance,
    ...evoStatus,
  });
}
