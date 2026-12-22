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

  const evoStatus = await getEvolutionInstanceStatus();
  const evoCreds = getEvolutionCredentials();

  return NextResponse.json({
    provider: getActiveWhatsAppProvider(),
    instance: evoCreds.instance,
    ...evoStatus,
  });
}
