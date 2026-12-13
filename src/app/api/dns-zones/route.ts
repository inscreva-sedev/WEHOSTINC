import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { DnsZoneModel } from '@/lib/models/DnsZone';
import { isAdminRole, requireAuth } from '@/lib/serverAuth';

// GET - listar zonas DNS do utilizador (admin: todas)
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    await connectDB();
    const isAdmin = isAdminRole(auth.user.role);
    const { searchParams } = new URL(req.url);
    const wantAll = isAdmin && searchParams.get('all') === '1';

    const query: any = wantAll ? {} : { customerEmail: auth.user.email.toLowerCase().trim() };
    const zones = await DnsZoneModel.find(query).sort({ createdAt: -1 }).limit(500).lean();

    return NextResponse.json({ success: true, zones });
  } catch (error) {
    console.error('[DnsZones GET] Erro:', error);
    return NextResponse.json({ error: 'Erro ao listar zonas DNS' }, { status: 500 });
  }
}
