import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { DnsZoneModel, DnsRecordModel } from '@/lib/models/DnsZone';
import { canAccessDomain } from '@/lib/serverAuth';
import { getConfiguredDnsProvider } from '@/lib/dnsProviders/base';
import { syncDnsZone } from '@/lib/dnsSync';

function cleanDomain(raw: string): string {
  return String(raw || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
}

// GET - garante a zona e devolve registos do domínio
export async function GET(req: NextRequest, { params }: { params: { domain: string } }) {
  try {
    const domain = cleanDomain(params.domain);
    if (!domain || !domain.includes('.')) {
      return NextResponse.json({ error: 'Domínio inválido' }, { status: 400 });
    }

    const access = await canAccessDomain(req, domain);
    if (!access) {
      return NextResponse.json({ error: 'Não autorizado para gerir este domínio' }, { status: 403 });
    }

    await connectDB();

    // Auto-provisionar zona na primeira visita
    let zone: any = await DnsZoneModel.findOne({ domain }).lean();
    let created = false;
    if (!zone) {
      try {
        await DnsZoneModel.create({
          id: `ZONE-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          domain,
          customerEmail: access.user.email.toLowerCase(),
        });
        created = true;
      } catch (err: any) {
        // E11000 = zona já existe (criação concorrente) - continuar com a existente
        if (err?.code !== 11000) throw err;
      }
      zone = await DnsZoneModel.findOne({ domain }).lean();
    }
    if (!zone) {
      return NextResponse.json({ error: 'Falha ao provisionar zona DNS' }, { status: 500 });
    }

    const records = await DnsRecordModel.find({ domain }).sort({ type: 1, name: 1 }).lean();

    // Na primeira criação, publicar a zona (vazia) no provider configurado
    if (created) {
      syncDnsZone(domain).catch(() => {});
    }

    const provider = getConfiguredDnsProvider();
    const nameservers = provider
      ? provider.getNameservers()
      : ['ns1.desec.io', 'ns2.desec.org'];

    return NextResponse.json({
      success: true,
      zone: { domain: zone.domain, status: zone.status, createdAt: zone.createdAt },
      records,
      nameservers,
      dnsProvider: provider ? provider.getProviderType() : null,
    });
  } catch (error) {
    console.error('[DnsZone GET] Erro:', error);
    return NextResponse.json({ error: 'Erro ao carregar zona DNS' }, { status: 500 });
  }
}
