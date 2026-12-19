import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import MarketingLead from '@/lib/models/MarketingLead';
import { checkDomainCommercialAvailability } from '@/lib/domainTools/availability';

export async function POST(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    const body = await req.json().catch(() => ({}));
    const leadIds: string[] = Array.isArray(body?.leadIds) ? body.leadIds.slice(0, 15) : [];

    await connectDB();

    const query: Record<string, any> =
      leadIds.length > 0
        ? { _id: { $in: leadIds } }
        : { domainAvailability: { $in: ['unknown', null] } };

    const leads = await MarketingLead.find(query).limit(15).lean() as any[];
    if (leads.length === 0) {
      return NextResponse.json({
        success: true,
        checked: 0,
        available: 0,
        taken: 0,
        results: [],
      });
    }

    let availableCount = 0;
    let takenCount = 0;
    const results: Array<{ id: string; domain: string; status: 'available' | 'taken' }> = [];

    for (const lead of leads) {
      const domain = (lead.suggestedDomain || '').trim();
      if (!domain || !domain.includes('.')) continue;

      try {
        const res = await checkDomainCommercialAvailability(domain, true);
        const status: 'available' | 'taken' = res.isAvailable ? 'available' : 'taken';
        if (status === 'available') availableCount++;
        else takenCount++;

        await MarketingLead.updateOne(
          { _id: lead._id },
          {
            $set: {
              domainAvailability: status,
              domainCheckedAt: new Date(),
            },
          }
        );

        results.push({ id: String(lead._id), domain, status });
      } catch (err) {
        console.warn(`[Check Domains] Falha ao verificar ${domain}:`, err);
      }
    }

    return NextResponse.json({
      success: true,
      checked: results.length,
      available: availableCount,
      taken: takenCount,
      results,
    });
  } catch (err: any) {
    console.error('[Marketing Check Domains POST] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao verificar domínios.' },
      { status: 500 }
    );
  }
}
