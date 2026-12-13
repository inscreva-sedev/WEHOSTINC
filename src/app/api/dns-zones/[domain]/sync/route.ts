import { NextRequest, NextResponse } from 'next/server';
import { canAccessDomain } from '@/lib/serverAuth';
import { syncDnsZone } from '@/lib/dnsSync';
import { getConfiguredDnsProvider } from '@/lib/dnsProviders/base';

function cleanDomain(raw: string): string {
  return String(raw || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
}

// POST - forçar sincronização manual da zona com o provider DNS
export async function POST(req: NextRequest, { params }: { params: { domain: string } }) {
  try {
    const domain = cleanDomain(params.domain);
    if (!domain || !domain.includes('.')) {
      return NextResponse.json({ error: 'Domínio inválido' }, { status: 400 });
    }

    const access = await canAccessDomain(req, domain);
    if (!access) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }

    const provider = getConfiguredDnsProvider();
    if (!provider) {
      return NextResponse.json(
        { success: false, error: 'Nenhum provider DNS configurado (DNS_PROVIDER / credenciais em falta).' },
        { status: 503 }
      );
    }

    const result = await syncDnsZone(domain);
    if (!result.synced) {
      return NextResponse.json(
        { success: false, error: result.error || 'Falha na sincronização', provider: result.provider },
        { status: 502 }
      );
    }

    return NextResponse.json({ success: true, synced: true, provider: result.provider });
  } catch (error) {
    console.error('[DnsSync POST] Erro:', error);
    return NextResponse.json({ error: 'Erro ao sincronizar zona DNS' }, { status: 500 });
  }
}
