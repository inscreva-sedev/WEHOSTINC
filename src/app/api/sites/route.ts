import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import SiteModel from '@/lib/models/Site';
import { EmailDomain } from '@/models/EmailDomain';
import { EmailMailbox } from '@/models/EmailMailbox';
import EmailAccountModel from '@/lib/models/EmailAccount';
import { getEmailProvider } from '@/lib/emailProviders/base';
import { cascadeDeleteDomain } from '@/lib/cascadeDelete';
import { isAdminRole, requireAuth } from '@/lib/serverAuth';

let FALLBACK_SITES: any[] = [];

async function tryMongo() {
  try {
    await connectDB();
    return true;
  } catch (err) {
    console.warn('MongoDB connection issue (sites):', err);
    return false;
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const isAdmin = isAdminRole(auth.user.role);
  const { searchParams } = new URL(req.url);
  const requestedEmail = searchParams.get('userEmail')?.toLowerCase().trim();
  const scope = searchParams.get('scope')?.toLowerCase().trim();
  const filterUserEmail = isAdmin
    ? (requestedEmail || (scope === 'client' ? auth.user.email.toLowerCase().trim() : undefined))
    : auth.user.email.toLowerCase().trim();

  try {
    if (await tryMongo()) {
      const [sites, emailDomains, emailAccounts] = await Promise.all([
        SiteModel.find({}).lean(),
        EmailDomain.find({}).lean().catch(() => []),
        EmailAccountModel.find({}).lean().catch(() => [])
      ]);

      const siteMap = new Map<string, any>();
      sites.forEach((s: any) => {
        const d = (s.domain || s.id || '').toLowerCase().trim();
        if (d) siteMap.set(d, s);
      });

      // Synchronize assigned EmailDomains into sites
      if (Array.isArray(emailDomains)) {
        for (const ed of emailDomains) {
          const d = (ed.domainName || '').toLowerCase().trim();
          if (!d) continue;
          const rawOwner = ed.customerId ? String(ed.customerId).toLowerCase().trim() : '';
          const owner = rawOwner && rawOwner.includes('@') && rawOwner !== 'system' && rawOwner !== 'cliente' ? rawOwner : undefined;

          if (siteMap.has(d)) {
            const existing = siteMap.get(d);
            if (owner && (!existing.userEmail || existing.userEmail === 'cliente' || existing.userEmail === 'system')) {
              existing.userEmail = owner;
              if (ed.status === 'active') existing.status = 'active';
              SiteModel.updateOne({ _id: existing._id }, { $set: { userEmail: owner, status: existing.status } }).exec().catch(() => {});
            }
          } else if (owner) {
            const newSiteDoc = {
              id: `site_ed_${ed._id?.toString() || Date.now()}`,
              name: ed.domainName,
              domain: d,
              status: ed.status === 'active' ? 'active' : 'pending',
              userEmail: owner,
              storage: 10,
              bandwidth: 100,
              createdAt: ed.createdAt ? new Date(ed.createdAt).toISOString() : new Date().toISOString()
            };
            siteMap.set(d, newSiteDoc);
            SiteModel.create(newSiteDoc).catch(() => {});
          }
        }
      }

      // Synchronize domains from EmailAccountModel if not yet present
      if (Array.isArray(emailAccounts)) {
        for (const acc of emailAccounts) {
          if (!acc.email || !acc.email.includes('@') || !acc.userEmail) continue;
          const d = acc.email.split('@')[1].toLowerCase().trim();
          const owner = String(acc.userEmail).toLowerCase().trim();
          if (!owner || !owner.includes('@') || owner === 'cliente' || owner === 'system') continue;
          if (d && !siteMap.has(d)) {
            const newSiteDoc = {
              id: `site_acc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              name: d,
              domain: d,
              status: acc.status === 'active' ? 'active' : 'pending',
              userEmail: owner,
              storage: 10,
              bandwidth: 100,
              createdAt: new Date().toISOString()
            };
            siteMap.set(d, newSiteDoc);
            SiteModel.create(newSiteDoc).catch(() => {});
          }
        }
      }

      let allMergedSites = Array.from(siteMap.values());
      if (filterUserEmail) {
        allMergedSites = allMergedSites.filter((s: any) => s.userEmail && s.userEmail.toLowerCase().trim() === filterUserEmail);
      }

      return NextResponse.json({ sites: allMergedSites });
    }
  } catch (e) { console.error('MongoDB indisponível (sites):', e); }
  const fallbackFiltered = filterUserEmail
    ? FALLBACK_SITES.filter((s: any) => s.userEmail && s.userEmail.toLowerCase().trim() === filterUserEmail)
    : FALLBACK_SITES;
  return NextResponse.json({ sites: fallbackFiltered });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const isAdmin = isAdminRole(auth.user.role);
    const callerEmail = auth.user.email.toLowerCase().trim();
    const body = await req.json();
    const { action, site, siteId, status, domain, sites } = body;
    const useMongo = await tryMongo();

    if (action === 'sync_all' && Array.isArray(sites)) {
      if (!isAdmin) {
        return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 });
      }
      if (useMongo) {
        for (const s of sites) {
          const key = (s.domain || s.id || '').toLowerCase();
          if (!key) continue;
          await SiteModel.findOneAndUpdate({ $or: [{ domain: key }, { id: s.id }] }, s, { upsert: true, new: true });
        }
        return NextResponse.json({ success: true, sites: await SiteModel.find({}).lean() });
      }
      const map = new Map<string, any>();
      FALLBACK_SITES.forEach(s => map.set(s.domain?.toLowerCase(), s));
      sites.forEach((s: any) => map.set((s.domain || s.id || '').toLowerCase(), { ...map.get((s.domain||s.id||'').toLowerCase()), ...s }));
      FALLBACK_SITES = Array.from(map.values());
      return NextResponse.json({ success: true, sites: FALLBACK_SITES });
    }

    if (action === 'delete') {
      const tId = (siteId || '').toLowerCase().trim();
      const tDomain = (domain || '').toLowerCase().trim();
      if (useMongo) {
        if (!isAdmin) {
          const ownerOr: any[] = [];
          if (tId) ownerOr.push({ id: tId }, { domain: new RegExp(`^${tId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
          if (tDomain) ownerOr.push({ id: tDomain }, { domain: new RegExp(`^${tDomain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
          const ownedSite: any = ownerOr.length > 0 ? await SiteModel.findOne({ $or: ownerOr }).lean() : null;
          const domainCheck = (tDomain && tDomain.includes('.')) ? tDomain : (tId && tId.includes('.')) ? tId : '';
          const ownedDomain: any = domainCheck ? await EmailDomain.findOne({ domainName: new RegExp(`^${domainCheck.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }).lean() : null;
          const siteOwner = String(ownedSite?.userEmail || '').toLowerCase().trim();
          const domainOwner = String(ownedDomain?.customerId || '').toLowerCase().trim();
          if (siteOwner !== callerEmail && domainOwner !== callerEmail) {
            return NextResponse.json({ error: 'Sem permissão para eliminar este domínio.' }, { status: 403 });
          }
        }
        const deleteConditions: any[] = [];
        if (tId) {
          deleteConditions.push({ id: tId });
          deleteConditions.push({ domain: new RegExp(`^${tId}$`, 'i') });
        }
        if (tDomain) {
          deleteConditions.push({ id: tDomain });
          deleteConditions.push({ domain: new RegExp(`^${tDomain}$`, 'i') });
        }
        if (deleteConditions.length > 0) {
          await SiteModel.deleteMany({ $or: deleteConditions });
        }

        // CASCATAS DE ELIMINAÇÃO: Remove no Migadu (caixas + domínio) e em todas as coleções MongoDB
        // para impedir que GET /api/sites ou GET /api/email-providers/migadu/domains ressuscitem o domínio
        const domainToDelete = (tDomain && tDomain.includes('.')) ? tDomain : (tId && tId.includes('.')) ? tId : '';
        if (domainToDelete) {
          try {
            await cascadeDeleteDomain(domainToDelete);
          } catch (cascadeErr: any) {
            console.error('[Sites Delete Cascade Error]:', cascadeErr);
            return NextResponse.json(
              { success: false, error: cascadeErr?.message || 'Erro ao eliminar domínio no provedor.' },
              { status: 500 }
            );
          }
        }

        return NextResponse.json({
          success: true,
          sites: isAdmin ? await SiteModel.find({}).lean() : await SiteModel.find({ userEmail: callerEmail }).lean(),
        });
      }
      FALLBACK_SITES = FALLBACK_SITES.filter(s => {
        if (tId && (s.id?.toLowerCase() === tId || s.domain?.toLowerCase() === tId)) return false;
        if (tDomain && (s.id?.toLowerCase() === tDomain || s.domain?.toLowerCase() === tDomain)) return false;
        return true;
      });
      return NextResponse.json({
        success: true,
        sites: isAdmin ? FALLBACK_SITES : FALLBACK_SITES.filter(s => s.userEmail?.toLowerCase().trim() === callerEmail),
      });
    }

    if (action === 'update_status') {
      if (!isAdmin) {
        return NextResponse.json({ error: 'Apenas administradores podem alterar o estado.' }, { status: 403 });
      }
      const target = (siteId || domain || '').toLowerCase();
      const updateUserEmail = body.userEmail;
      const update: any = { status };
      if (updateUserEmail) update.userEmail = updateUserEmail;
      if (useMongo) {
        const result = await SiteModel.findOneAndUpdate({ $or: [{ id: target }, { domain: target }] }, update, { new: true });
        if (!result && (domain || siteId)) {
          const newDomain = domain || siteId;
          await SiteModel.create({ id: siteId || Date.now().toString(), name: newDomain, domain: newDomain, status: status || 'active', userEmail: updateUserEmail, createdAt: new Date().toISOString(), storage: 10, bandwidth: 100 });
        }
        return NextResponse.json({ success: true, sites: await SiteModel.find({}).lean() });
      }
      let found = false;
      FALLBACK_SITES = FALLBACK_SITES.map(s => {
        if (s.id?.toLowerCase() === target || s.domain?.toLowerCase() === target) { found = true; return { ...s, status, ...(updateUserEmail ? { userEmail: updateUserEmail } : {}) }; }
        return s;
      });
      if (!found && (domain || siteId)) FALLBACK_SITES.unshift({ id: siteId || Date.now().toString(), name: domain || siteId, domain: domain || siteId, status: status || 'active', userEmail: updateUserEmail, createdAt: new Date().toISOString() });
      return NextResponse.json({ success: true, sites: FALLBACK_SITES });
    }

    const rawSiteData = site ? { ...site, userEmail: site.userEmail || body.userEmail } : { id: body.id || Date.now().toString(), name: body.name || body.domain, domain: body.domain, status: body.status || 'pending', userEmail: body.userEmail, createdAt: body.createdAt || new Date().toISOString(), storage: body.storage || 10, bandwidth: body.bandwidth || 100 };
    const siteData = isAdmin ? rawSiteData : { ...rawSiteData, userEmail: callerEmail, status: 'pending' };
    const targetKey = (siteData.domain || '').toLowerCase().trim();

    if (useMongo) {
      if (!isAdmin && targetKey) {
        const esc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const existingSite: any = await SiteModel.findOne({ domain: new RegExp(`^${esc(targetKey)}$`, 'i') }).select('userEmail').lean();
        const existingOwner = String(existingSite?.userEmail || '').toLowerCase().trim();
        if (existingSite && existingOwner && existingOwner !== callerEmail) {
          return NextResponse.json({ error: 'Este domínio já está registado por outro utilizador.' }, { status: 403 });
        }
      }
      await SiteModel.findOneAndUpdate({ $or: [{ id: siteData.id }, { domain: targetKey }] }, siteData, { upsert: true, new: true });
      return NextResponse.json({
        success: true,
        site: siteData,
        sites: isAdmin ? await SiteModel.find({}).lean() : await SiteModel.find({ userEmail: callerEmail }).lean(),
      });
    }
    const idx = FALLBACK_SITES.findIndex(s => s.id === siteData.id || s.domain?.toLowerCase() === targetKey);
    if (idx >= 0) FALLBACK_SITES[idx] = { ...FALLBACK_SITES[idx], ...siteData };
    else FALLBACK_SITES.unshift(siteData);
    return NextResponse.json({
      success: true,
      site: siteData,
      sites: isAdmin ? FALLBACK_SITES : FALLBACK_SITES.filter(s => s.userEmail?.toLowerCase().trim() === callerEmail),
    });
  } catch (error) {
    console.error('Erro na API de Sites:', error);
    return NextResponse.json({ error: 'Erro ao processar sites' }, { status: 500 });
  }
}
