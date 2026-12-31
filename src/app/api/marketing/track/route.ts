import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import MarketingLead from '@/lib/models/MarketingLead';
import MarketingCampaign from '@/lib/models/MarketingCampaign';
import { SITE_URL } from '@/lib/siteConfig';

// GIF transparente 1x1 para tracking de aberturas
const TRANSPARENT_GIF_1X1 = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

function isSafeRedirectUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'wehosthere.com' ||
      host.endsWith('.wehosthere.com') ||
      host === 'wa.me' ||
      host === 'api.whatsapp.com' ||
      host === 'localhost'
    );
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const type = searchParams.get('type') || 'open';
  const cid = (searchParams.get('cid') || '').trim();
  const lid = (searchParams.get('lid') || '').trim();
  const targetUrl = (searchParams.get('url') || '').trim();

  try {
    await connectDB();
    const now = new Date();

    let leadEmail = '';
    if (lid && /^[a-f0-9]{24}$/i.test(lid)) {
      const updateField =
        type === 'click'
          ? { $inc: { clickCount: 1 }, $set: { lastClickedAt: now } }
          : { $inc: { openCount: 1 }, $set: { lastOpenedAt: now } };

      const updatedLead = (await MarketingLead.findByIdAndUpdate(lid, updateField, {
        new: true,
      })
        .select('email')
        .lean()) as { email?: string } | null;

      if (updatedLead?.email) {
        leadEmail = updatedLead.email.toLowerCase();
      }
    }

    if (cid && /^[a-f0-9]{24}$/i.test(cid)) {
      if (type === 'click') {
        const camp = (await MarketingCampaign.findByIdAndUpdate(
          cid,
          {
            $inc: { clickCount: 1 },
            ...(leadEmail ? { $addToSet: { clickedLeadEmails: leadEmail } } : {}),
          },
          { new: true }
        )
          .select('clickedLeadEmails')
          .lean()) as { clickedLeadEmails?: string[] } | null;

        if (camp?.clickedLeadEmails) {
          await MarketingCampaign.updateOne(
            { _id: cid },
            { $set: { uniqueClickCount: camp.clickedLeadEmails.length } }
          );
        }
      } else {
        const camp = (await MarketingCampaign.findByIdAndUpdate(
          cid,
          {
            $inc: { openCount: 1 },
            ...(leadEmail ? { $addToSet: { openedLeadEmails: leadEmail } } : {}),
          },
          { new: true }
        )
          .select('openedLeadEmails')
          .lean()) as { openedLeadEmails?: string[] } | null;

        if (camp?.openedLeadEmails) {
          await MarketingCampaign.updateOne(
            { _id: cid },
            { $set: { uniqueOpenCount: camp.openedLeadEmails.length } }
          );
        }
      }
    }
  } catch (err) {
    console.warn('[Marketing Track] Erro silencioso ao registar evento:', err);
  }

  if (type === 'click') {
    const safeDestination = targetUrl && isSafeRedirectUrl(targetUrl) ? targetUrl : SITE_URL;
    return NextResponse.redirect(safeDestination, 302);
  }

  return new NextResponse(TRANSPARENT_GIF_1X1, {
    status: 200,
    headers: {
      'Content-Type': 'image/gif',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    },
  });
}
