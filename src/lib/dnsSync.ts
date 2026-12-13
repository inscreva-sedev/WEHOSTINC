// Sincronização da zona DNS (MongoDB -> provider externo)

import { connectDB } from '@/lib/mongodb';
import { DnsRecordModel, IDnsRecord } from '@/lib/models/DnsZone';
import { getConfiguredDnsProvider } from '@/lib/dnsProviders/base';
import { CanonicalDnsRecord } from '@/lib/dnsProviders/types';

export interface DnsSyncResult {
  synced: boolean;
  skipped?: boolean;
  provider?: string;
  error?: string;
}

function toCanonical(r: IDnsRecord | any): CanonicalDnsRecord {
  return {
    subname: r.name === '@' ? '' : String(r.name || ''),
    type: r.type,
    content: r.content,
    ttl: r.ttl || 3600,
  };
}

/**
 * Publica todos os registos DNS do domínio no provider configurado.
 * Falha silenciosamente (log) se não houver provider - os registos ficam
 * guardados na MongoDB e podem ser sincronizados depois via POST .../sync.
 */
export async function syncDnsZone(domain: string): Promise<DnsSyncResult> {
  const clean = String(domain || '').trim().toLowerCase();
  if (!clean) return { synced: false, skipped: true, error: 'Domínio vazio' };

  const provider = getConfiguredDnsProvider();
  if (!provider) {
    return { synced: false, skipped: true };
  }

  try {
    await connectDB();
    const records = await DnsRecordModel.find({ domain: clean }).lean();
    await provider.syncZone(clean, records.map(toCanonical));
    return { synced: true, provider: provider.getProviderType() };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error(`[DnsSync] Falha ao sincronizar ${clean}:`, msg);
    return { synced: false, provider: provider.getProviderType(), error: msg };
  }
}
