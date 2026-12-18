import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import Affiliate from '@/lib/models/Affiliate';
import AffiliateClick from '@/lib/models/AffiliateClick';
import AffiliateEvent, { buildAnonymizedVisitorLabel } from '@/lib/models/AffiliateEvent';

export const dynamic = 'force-dynamic';

function detectTrafficSource(utmSource: string, referer: string, userAgent: string): string {
  const utm = utmSource.toLowerCase();
  const ref = referer.toLowerCase();
  const ua = userAgent.toLowerCase();

  if (utm.includes('whatsapp') || utm === 'wa' || ref.includes('whatsapp') || ref.includes('wa.me') || ua.includes('whatsapp')) {
    return 'WhatsApp';
  }
  if (utm.includes('instagram') || utm === 'ig' || ref.includes('instagram.com') || ua.includes('instagram')) {
    return 'Instagram';
  }
  if (utm.includes('facebook') || utm === 'fb' || ref.includes('facebook.com') || ref.includes('fb.com') || ua.includes('fban') || ua.includes('fbav') || ua.includes('fb_iab')) {
    return 'Facebook';
  }
  if (utm.includes('tiktok') || ref.includes('tiktok.com') || ua.includes('tiktok') || ua.includes('bytedancewebview')) {
    return 'TikTok';
  }
  if (utm.includes('youtube') || utm === 'yt' || ref.includes('youtube.com') || ref.includes('youtu.be')) {
    return 'YouTube';
  }
  if (utm.includes('linkedin') || ref.includes('linkedin.com') || ref.includes('lnkd.in')) {
    return 'LinkedIn';
  }
  if (utm.includes('google') || ref.includes('google.')) {
    return 'Google';
  }
  if (utm.includes('twitter') || utm === 'x' || ref.includes('t.co') || ref.includes('twitter.com') || ref.includes('x.com')) {
    return 'X / Twitter';
  }
  return 'Direto';
}

export async function GET(
  request: NextRequest,
  { params }: { params: { code: string } }
) {
  const code = (params?.code || '').trim();
  const rawTo = request.nextUrl.searchParams.get('to') || '/';
  const targetPath = rawTo.startsWith('/') && !rawTo.startsWith('//') ? rawTo : '/';

  const host = (request.headers.get('host') || request.nextUrl.host || '').toLowerCase();
  const isWehostDomain = host.endsWith('wehosthere.com');
  const redirectBase = isWehostDomain
    ? 'https://www.wehosthere.com'
    : request.nextUrl.origin;
  const redirectUrl = new URL(targetPath, redirectBase);

  const response = NextResponse.redirect(redirectUrl, { status: 302 });

  if (!code) {
    return response;
  }

  try {
    await connectDB();

    const affiliate = await Affiliate.findOne({ affiliateCode: code });

    if (affiliate && affiliate.status === 'active') {
      const referer = request.headers.get('referer') || '';
      const userAgent = request.headers.get('user-agent') || '';
      const ipAddress =
        request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        request.headers.get('x-real-ip') ||
        'unknown';
      const utmSource =
        request.nextUrl.searchParams.get('utm_source') ||
        request.nextUrl.searchParams.get('src') ||
        '';
      const trafficSource = detectTrafficSource(utmSource, referer, userAgent);

      const existingSid = request.cookies.get('wh_aff_sid')?.value;
      const sessionId =
        existingSid ||
        Date.now().toString(36) + Math.random().toString(36).substring(2, 10);

      try {
        await Promise.all([
          AffiliateClick.create({
            affiliateId: affiliate.userId,
            affiliateCode: code,
            clickedAt: new Date().toISOString(),
            ipAddress,
            userAgent: userAgent ? userAgent.slice(0, 180) : 'unknown',
            referrer: trafficSource,
            convertedToSale: false,
            landingPage: targetPath,
          }),
          Affiliate.findByIdAndUpdate(affiliate._id, {
            $inc: { totalClicks: 1 },
          }),
          AffiliateEvent.create({
            affiliateId: affiliate.userId,
            affiliateCode: code,
            sessionId,
            visitorLabel: buildAnonymizedVisitorLabel(sessionId),
            eventType: 'link_click',
            page: targetPath,
            metadata: { source: 'referral_link', trafficSource },
            createdAt: new Date().toISOString(),
          }),
        ]);
      } catch (trackErr) {
        console.error('[Ref Route] Erro ao registar clique:', trackErr);
      }

      const cookieOptions = {
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax' as const,
        maxAge: 30 * 24 * 60 * 60, // 30 dias
        path: '/',
        ...(isWehostDomain ? { domain: '.wehosthere.com' } : {}),
      };

      // Definir cookies de afiliado na resposta HTTP (funciona em Route Handler!)
      response.cookies.set('affiliate_code', code, {
        ...cookieOptions,
        httpOnly: true,
      });
      response.cookies.set('wh_aff_sid', sessionId, {
        ...cookieOptions,
        httpOnly: false,
      });
      response.cookies.set('wh_has_ref', '1', {
        ...cookieOptions,
        httpOnly: false,
      });
    }
  } catch (err) {
    console.error('[Ref Route] Erro ao processar referral:', err);
  }

  return response;
}
