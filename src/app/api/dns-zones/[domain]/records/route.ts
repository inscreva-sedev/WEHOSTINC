import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { DnsZoneModel, DnsRecordModel } from '@/lib/models/DnsZone';
import { canAccessDomain } from '@/lib/serverAuth';
import { validateDnsRecord, displayName } from '@/lib/dnsZone';
import { syncDnsZone } from '@/lib/dnsSync';

function cleanDomain(raw: string): string {
  return String(raw || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
}

async function ensureZone(req: NextRequest, domain: string) {
  const access = await canAccessDomain(req, domain);
  if (!access) return { error: NextResponse.json({ error: 'Não autorizado para gerir este domínio' }, { status: 403 }) };
  let zone = await DnsZoneModel.findOne({ domain });
  if (!zone) {
    try {
      zone = await DnsZoneModel.create({
        id: `ZONE-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        domain,
        customerEmail: access.user.email.toLowerCase(),
      });
    } catch (err: any) {
      // E11000 = zona já existe (criação concorrente) - continuar com a existente
      if (err?.code !== 11000) throw err;
      zone = await DnsZoneModel.findOne({ domain });
    }
  }
  if (!zone) {
    return { error: NextResponse.json({ error: 'Falha ao provisionar zona DNS' }, { status: 500 }) };
  }
  return { zone, access };
}

// POST - adicionar registo
export async function POST(req: NextRequest, { params }: { params: { domain: string } }) {
  try {
    const domain = cleanDomain(params.domain);
    if (!domain || !domain.includes('.')) {
      return NextResponse.json({ error: 'Domínio inválido' }, { status: 400 });
    }

    await connectDB();
    const ctx = await ensureZone(req, domain);
    if ('error' in ctx) return ctx.error;
    if (ctx.zone!.status === 'suspended') {
      return NextResponse.json({ error: 'Zona DNS suspensa.' }, { status: 403 });
    }

    const body = await req.json();
    const validated = validateDnsRecord(body, domain);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const r = validated.record;
    const now = new Date().toISOString();
    const record = await DnsRecordModel.create({
      id: `DNS-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      zoneId: ctx.zone!.id,
      domain,
      type: r.type,
      name: r.name,
      content: r.content,
      ttl: r.ttl,
      priority: r.priority,
      createdAt: now,
      updatedAt: now,
    });

    const { searchParams } = new URL(req.url);
    const skipSync = searchParams.get('skipSync') === '1' || body.skipSync === true;
    const sync = skipSync ? { synced: false, skipped: true } : await syncDnsZone(domain);

    return NextResponse.json({
      success: true,
      record: { ...record.toObject(), fqdn: displayName(r.name, domain) },
      dnsSync: sync,
    }, { status: 201 });
  } catch (error) {
    console.error('[DnsRecord POST] Erro:', error);
    return NextResponse.json({ error: 'Erro ao criar registo DNS' }, { status: 500 });
  }
}
