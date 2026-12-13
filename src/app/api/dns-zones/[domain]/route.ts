import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { DnsZoneModel, DnsRecordModel } from '@/lib/models/DnsZone';
import { canAccessDomain } from '@/lib/serverAuth';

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
    if (!zone) {
      await DnsZoneModel.create({
        id: `ZONE-${Date.now().toString(36).toUpperCase()}`,
        domain,
        customerEmail: access.user.email.toLowerCase(),
      });
      zone = await DnsZoneModel.findOne({ domain }).lean();
    }

    const records = await DnsRecordModel.find({ domain }).sort({ type: 1, name: 1 }).lean();

    return NextResponse.json({
      success: true,
      zone: { domain: zone.domain, status: zone.status, createdAt: zone.createdAt },
      records,
    });
  } catch (error) {
    console.error('[DnsZone GET] Erro:', error);
    return NextResponse.json({ error: 'Erro ao carregar zona DNS' }, { status: 500 });
  }
}
