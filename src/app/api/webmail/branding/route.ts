import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { EmailDomain } from '@/models/EmailDomain';
import UserModel from '@/lib/models/User';
import SiteModel from '@/lib/models/Site';

export const dynamic = 'force-dynamic';

const PUBLIC_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'icloud.com',
  'me.com',
  'protonmail.com',
  'proton.me',
]);

function extractCleanDomain(req: NextRequest): string {
  const { searchParams } = new URL(req.url);
  const rawDomain = (searchParams.get('domain') || '').trim().toLowerCase();
  const rawEmail = (searchParams.get('email') || '').trim().toLowerCase();

  let domain = rawDomain;
  if (!domain && rawEmail.includes('@')) {
    domain = rawEmail.split('@')[1] || '';
  }

  domain = domain.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').trim();
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) || PUBLIC_DOMAINS.has(domain)) {
    return '';
  }
  return domain;
}

function safeLogoUrl(raw: unknown): string | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  if (val.startsWith('https://') || val.startsWith('http://') || val.startsWith('data:image/')) {
    return val;
  }
  return null;
}

// GET /api/webmail/branding?domain=exemplo.com (ou ?email=info@exemplo.com)
// Devolve o logotipo do cliente se estiver configurado em EmailDomain.brandLogoUrl
// ou no avatar da conta dona do domínio (ex.: admin@exemplo.com).
export async function GET(req: NextRequest) {
  try {
    const domain = extractCleanDomain(req);
    if (!domain) {
      return NextResponse.json({ success: true, domain: null, brandName: null, logoUrl: null });
    }

    await connectDB();

    const escaped = domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const emailDomain: any = await EmailDomain.findOne({
      domainName: new RegExp(`^${escaped}$`, 'i'),
    })
      .select('domainName customerId brandLogoUrl brandName')
      .lean();

    let logoUrl = safeLogoUrl(emailDomain?.brandLogoUrl);
    let brandName = String(emailDomain?.brandName || '').trim();

    if (!logoUrl || !brandName) {
      let ownerEmail = '';
      if (emailDomain?.customerId && String(emailDomain.customerId).includes('@')) {
        ownerEmail = String(emailDomain.customerId).trim().toLowerCase();
      }

      if (!ownerEmail) {
        const site: any = await SiteModel.findOne({ domain }).select('userEmail name').lean();
        if (site?.userEmail) ownerEmail = String(site.userEmail).trim().toLowerCase();
        if (!brandName && site?.name) brandName = String(site.name).trim();
      }

      if (ownerEmail) {
        const owner: any = await UserModel.findOne({ email: ownerEmail })
          .select('avatar name')
          .lean();
        if (!logoUrl) logoUrl = safeLogoUrl(owner?.avatar);
        if (!brandName && owner?.name) brandName = String(owner.name).trim();
      }
    }

    return NextResponse.json(
      {
        success: true,
        domain,
        brandName: brandName || domain,
        logoUrl,
      },
      {
        headers: {
          'Cache-Control': 'private, max-age=120',
        },
      }
    );
  } catch (err) {
    console.error('[Webmail Branding GET] Erro:', err);
    return NextResponse.json({ success: true, domain: null, brandName: null, logoUrl: null });
  }
}
