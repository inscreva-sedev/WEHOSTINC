import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import EmailAccountModel from '@/lib/models/EmailAccount';
import { EmailMailbox } from '@/models/EmailMailbox';
import { EmailDomain } from '@/models/EmailDomain';
import { getEmailProvider } from '@/lib/emailProviders/base';
import { cascadeDeleteDomain, cascadeDeleteMailbox } from '@/lib/cascadeDelete';
import { isAdminRole, requireAuth } from '@/lib/serverAuth';

let FALLBACK_EMAILS: any[] = [];

async function tryMongo() {
  try {
    await connectDB();
    return true;
  } catch (err) {
    console.warn('MongoDB connection issue (emails):', err);
    return false;
  }
}

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;

  const isAdmin = isAdminRole(auth.user.role);
  const { searchParams } = new URL(request.url);
  const requestedEmail = searchParams.get('userEmail')?.trim().toLowerCase();
  const scope = searchParams.get('scope')?.trim().toLowerCase();
  const filterUserEmail = isAdmin
    ? (requestedEmail || (scope === 'client' ? auth.user.email.trim().toLowerCase() : undefined))
    : auth.user.email.trim().toLowerCase();

  try {
    if (await tryMongo()) {
      const [emailAccounts, dbMailboxes, dbDomains] = await Promise.all([
        EmailAccountModel.find({}).lean(),
        EmailMailbox.find({}).lean(),
        EmailDomain.find({}).lean()
      ]);

      const isValidOwnerEmail = (value?: string): boolean => {
        const clean = String(value || '').trim().toLowerCase();
        return Boolean(clean && clean.includes('@') && clean !== 'system' && clean !== 'cliente');
      };

      // Build domain -> customer email map from Site and EmailDomain (EmailDomain takes precedence)
      const domainOwnerMap = new Map<string, string>();
      try {
        const SiteModel = (await import('@/lib/models/Site')).default;
        const dbSites = await SiteModel.find({}).lean();
        dbSites.forEach((s: any) => {
          const dom = String(s.domain || '').toLowerCase().trim();
          const owner = String(s.userEmail || '').toLowerCase().trim();
          if (dom && isValidOwnerEmail(owner)) {
            domainOwnerMap.set(dom, owner);
          }
        });
      } catch {}

      dbDomains.forEach((d: any) => {
        const dom = String(d.domainName || '').toLowerCase().trim();
        const owner = String(d.customerId || '').toLowerCase().trim();
        if (dom && isValidOwnerEmail(owner)) {
          domainOwnerMap.set(dom, owner);
        }
      });

      const allowedDomainsForFilter = new Set<string>();
      if (filterUserEmail) {
        domainOwnerMap.forEach((owner, d) => {
          if (owner === filterUserEmail) {
            allowedDomainsForFilter.add(d);
          }
        });
      }

      const existingEmails = new Set(emailAccounts.map(e => (e.email || '').toLowerCase().trim()));
      const allEmails: any[] = emailAccounts.map(e => {
        const domain = (e.domain || e.email?.split('@')[1] || '').toLowerCase().trim();
        const owner = domainOwnerMap.get(domain);
        const storageUsed = (e as any).storageUsed || 0;
        const storedOwner = String(e.userEmail || '').toLowerCase().trim();
        if (owner && (!isValidOwnerEmail(storedOwner) || storedOwner === 'admin@wehosthere.com')) {
          return { ...e, userEmail: owner, storageUsed };
        }
        return { ...e, storageUsed };
      });

      // Try fetching live mailboxes for Migadu domains (scoped to client's own domains when filtering)
      try {
        const provider = getEmailProvider();
        if (provider.isConfigured()) {
          const migaduDomainSet = new Set<string>();
          if (filterUserEmail) {
            allowedDomainsForFilter.forEach((d) => migaduDomainSet.add(d));
          } else {
            let fetchedLiveDomains = false;

            try {
              const liveDomains = await provider.listDomains();
              if (Array.isArray(liveDomains)) {
                fetchedLiveDomains = true;
                liveDomains.forEach((ld: any) => {
                  const dn = (ld.domainName || ld.name || '').toLowerCase().trim();
                  if (dn && dn.includes('.')) migaduDomainSet.add(dn);
                });
              }
            } catch {}

            // Fallback to DB domains only if listDomains() failed
            if (!fetchedLiveDomains) {
              const isValidDomain = (d: string) => /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d);
              dbDomains.forEach(d => {
                const dn = (d.domainName || '').toLowerCase().trim();
                if (dn && isValidDomain(dn)) migaduDomainSet.add(dn);
              });
              try {
                const SiteModel = (await import('@/lib/models/Site')).default;
                const dbSites = await SiteModel.find({}).lean();
                dbSites.forEach((s: any) => {
                  const dn = (s.domain || '').toLowerCase().trim();
                  if (dn && isValidDomain(dn)) migaduDomainSet.add(dn);
                });
              } catch {}
              migaduDomainSet.add('wehosthere.com');
            }
          }

          const migaduDomainNames = Array.from(migaduDomainSet);
          for (const dName of migaduDomainNames) {
            try {
              const cleanDName = dName.toLowerCase().trim();
              const domainOwner = domainOwnerMap.get(cleanDName) || 'admin@wehosthere.com';
              const liveMbs = await provider.listMailboxes(dName);
              for (const mb of liveMbs) {
                const em = (mb.email || `${mb.localPart}@${dName}`).toLowerCase().trim();
                if (em && !existingEmails.has(em)) {
                  existingEmails.add(em);
                  const newEmailObj = {
                    id: `email_${mb.localPart}_${dName.replace(/[^a-zA-Z0-9]/g, '_')}`,
                    email: em,
                    domain: dName,
                    status: mb.status || 'active',
                    storageUsed: mb.storageUsed || 0,
                    userEmail: domainOwner,
                    createdAt: new Date().toISOString()
                  };
                  allEmails.push(newEmailObj);
                  // Save to EmailAccountModel in background
                  EmailAccountModel.findOneAndUpdate({ email: em }, newEmailObj, { upsert: true }).catch(() => {});
                }
              }
            } catch {
              // Ignore single domain errors
            }
          }
        }
      } catch (provErr) {
        console.warn('[Emails GET] Could not sync live provider mailboxes:', provErr);
      }

      // Merge any mailboxes from EmailMailbox
      dbMailboxes.forEach((mb: any) => {
        const em = (mb.email || '').toLowerCase().trim();
        const domain = em.split('@')[1] || '';
        const domainOwner = domainOwnerMap.get(domain) || (mb.customerId === 'system' ? 'admin@wehosthere.com' : (mb.customerId || 'Cliente'));
        if (em && !existingEmails.has(em)) {
          existingEmails.add(em);
          allEmails.push({
            id: mb._id?.toString() || mb.id || `mb_${Date.now()}`,
            email: em,
            domain: domain,
            status: mb.status || 'active',
            storageUsed: mb.storageUsed || 0,
            userEmail: domainOwner,
            createdAt: mb.createdAt || new Date().toISOString()
          });
        }
      });

      // 🔒 ISOLAMENTO MULTI-TENANT: Devolver APENAS e-mails de domínios/contas pertencentes ao utilizador
      if (filterUserEmail) {
        const userStrictEmails = allEmails.filter(e => {
          const d = (e.domain || e.email?.split('@')[1] || '').toLowerCase().trim();
          const itemOwner = String(e.userEmail || '').toLowerCase().trim();
          const knownDomainOwner = domainOwnerMap.get(d);
          if (knownDomainOwner) {
            return knownDomainOwner === filterUserEmail;
          }
          return allowedDomainsForFilter.has(d) || itemOwner === filterUserEmail;
        });

        return NextResponse.json({ emails: userStrictEmails });
      }

      return NextResponse.json({ emails: allEmails });
    }
  } catch (e) { console.error('MongoDB indisponível (emails):', e); }
  const fallbackEmails = filterUserEmail
    ? FALLBACK_EMAILS.filter((e: any) => e.userEmail && String(e.userEmail).toLowerCase().trim() === filterUserEmail)
    : FALLBACK_EMAILS;
  return NextResponse.json({ emails: fallbackEmails });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const isAdmin = isAdminRole(auth.user.role);
    const callerEmail = auth.user.email.trim().toLowerCase();
    const body = await req.json();
    const { action, email, emailId, status, domain, emails, emailStr } = body;
    const useMongo = await tryMongo();

    if (action === 'sync_all' && Array.isArray(emails)) {
      if (!isAdmin) {
        return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 });
      }
      if (useMongo) {
        for (const e of emails) {
          const key = (e.email || e.id || '').toLowerCase();
          if (!key) continue;
          await EmailAccountModel.findOneAndUpdate({ $or: [{ email: key }, { id: e.id }] }, e, { upsert: true, new: true });
        }
        return NextResponse.json({ success: true, emails: await EmailAccountModel.find({}).lean() });
      }
      const map = new Map<string, any>();
      FALLBACK_EMAILS.forEach(e => map.set(e.email?.toLowerCase(), e));
      emails.forEach((e: any) => map.set((e.email||e.id||'').toLowerCase(), { ...map.get((e.email||e.id||'').toLowerCase()), ...e }));
      FALLBACK_EMAILS = Array.from(map.values());
      return NextResponse.json({ success: true, emails: FALLBACK_EMAILS });
    }

    if (action === 'delete') {
      const tId = (emailId || '').toLowerCase().trim();
      const tEmail = (emailStr || '').toLowerCase().trim();
      const tDomain = (domain || '').toLowerCase().trim();

      if (useMongo) {
        let emailAddress = tEmail;
        if (!emailAddress && tId) {
          if (tId.includes('@')) {
            emailAddress = tId;
          } else {
            const foundAcc: any = (await EmailAccountModel.findOne({ id: tId })) || (await EmailMailbox.findById(tId).catch(() => null));
            if (foundAcc && foundAcc.email) {
              emailAddress = foundAcc.email.toLowerCase().trim();
            }
          }
        }

        if (!isAdmin) {
          const esc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const domToCheck = tDomain || (emailAddress.includes('@') ? emailAddress.split('@')[1] : '');
          let hasOwnership = false;
          if (domToCheck) {
            const SiteModel = (await import('@/lib/models/Site')).default;
            const [ownedDom, ownedSite] = await Promise.all([
              EmailDomain.findOne({ domainName: new RegExp(`^${esc(domToCheck)}$`, 'i'), customerId: new RegExp(`^${esc(callerEmail)}$`, 'i') }).lean(),
              SiteModel.findOne({ domain: new RegExp(`^${esc(domToCheck)}$`, 'i'), userEmail: new RegExp(`^${esc(callerEmail)}$`, 'i') }).lean(),
            ]);
            if (ownedDom || ownedSite) hasOwnership = true;
          }
          if (!hasOwnership && emailAddress) {
            const ownedAcc = await EmailAccountModel.findOne({ email: new RegExp(`^${esc(emailAddress)}$`, 'i'), userEmail: new RegExp(`^${esc(callerEmail)}$`, 'i') }).lean();
            if (ownedAcc) hasOwnership = true;
          }
          if (!hasOwnership) {
            return NextResponse.json({ error: 'Sem permissão para eliminar esta conta/domínio.' }, { status: 403 });
          }
        }

        if (tDomain) {
          await cascadeDeleteDomain(tDomain);
        } else if (emailAddress) {
          await cascadeDeleteMailbox(emailAddress);
          if (tId) {
            await EmailAccountModel.deleteMany({ id: tId });
          }
        } else if (tId) {
          await EmailAccountModel.deleteMany({ id: tId });
        }

        return NextResponse.json({
          success: true,
          emails: isAdmin ? await EmailAccountModel.find({}).lean() : await EmailAccountModel.find({ userEmail: callerEmail }).lean(),
        });
      }

      FALLBACK_EMAILS = FALLBACK_EMAILS.filter(e => {
        if (tDomain && (e.domain?.toLowerCase() === tDomain || e.email?.toLowerCase().endsWith(`@${tDomain}`))) return false;
        if (tId && (e.id?.toLowerCase() === tId || e.email?.toLowerCase() === tId)) return false;
        if (tEmail && (e.id?.toLowerCase() === tEmail || e.email?.toLowerCase() === tEmail)) return false;
        return true;
      });
      return NextResponse.json({
        success: true,
        emails: isAdmin ? FALLBACK_EMAILS : FALLBACK_EMAILS.filter(e => e.userEmail?.toLowerCase().trim() === callerEmail),
      });
    }

    if (action === 'update_status') {
      if (!isAdmin) {
        return NextResponse.json({ error: 'Apenas administradores podem alterar o estado.' }, { status: 403 });
      }
      const target = (emailId || emailStr || '').toLowerCase();
      if (useMongo) {
        await EmailAccountModel.findOneAndUpdate({ $or: [{ id: target }, { email: target }] }, { status });
        return NextResponse.json({ success: true, emails: await EmailAccountModel.find({}).lean() });
      }
      FALLBACK_EMAILS = FALLBACK_EMAILS.map(e => (e.id?.toLowerCase() === target || e.email?.toLowerCase() === target) ? { ...e, status } : e);
      return NextResponse.json({ success: true, emails: FALLBACK_EMAILS });
    }

    const rawEmailData = email ? { ...email, userEmail: email.userEmail || body.userEmail } : { id: body.id || Date.now().toString(), email: body.email, domain: body.domain || (body.email?.split('@')[1] || ''), status: body.status || 'pending', quotaGB: body.quotaGB || 5, userEmail: body.userEmail, createdAt: body.createdAt || new Date().toISOString() };
    const targetKey = (rawEmailData.email || '').toLowerCase();

    // Preservar estado 'active' se a caixa já foi provisionada diretamente na Migadu para um domínio do utilizador
    let resolvedStatus = rawEmailData.status || 'pending';
    if (!isAdmin && useMongo && targetKey) {
      const mbDomain = (rawEmailData.domain || targetKey.split('@')[1] || '').toLowerCase().trim();
      const esc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (mbDomain) {
        const SiteModel = (await import('@/lib/models/Site')).default;
        const [domDoc, siteDoc] = await Promise.all([
          EmailDomain.findOne({ domainName: new RegExp(`^${esc(mbDomain)}$`, 'i') }).select('customerId').lean(),
          SiteModel.findOne({ domain: new RegExp(`^${esc(mbDomain)}$`, 'i') }).select('userEmail').lean(),
        ]);
        const domOwner = String((domDoc as any)?.customerId || '').toLowerCase().trim();
        const siteOwner = String((siteDoc as any)?.userEmail || '').toLowerCase().trim();
        const validDomOwner = domOwner && domOwner.includes('@') && domOwner !== 'system' && domOwner !== 'cliente' ? domOwner : '';
        const validSiteOwner = siteOwner && siteOwner.includes('@') && siteOwner !== 'system' && siteOwner !== 'cliente' ? siteOwner : '';
        if ((validDomOwner && validDomOwner !== callerEmail) || (!validDomOwner && validSiteOwner && validSiteOwner !== callerEmail)) {
          return NextResponse.json({ error: 'Sem permissão para gerir contas de e-mail neste domínio.' }, { status: 403 });
        }
      }
      const existingMb: any = await EmailMailbox.findOne({ email: targetKey }).select('status customerId').lean();
      if (existingMb?.status === 'active') {
        const ownsMb =
          String(existingMb.customerId || '').toLowerCase() === callerEmail ||
          Boolean(
            mbDomain &&
            (await EmailDomain.findOne({
              domainName: new RegExp(`^${esc(mbDomain)}$`, 'i'),
              customerId: new RegExp(`^${esc(callerEmail)}$`, 'i'),
            }).select('_id').lean())
          );
        resolvedStatus = ownsMb ? 'active' : 'pending';
      } else {
        resolvedStatus = 'pending';
      }
    }
    const emailData = isAdmin ? rawEmailData : { ...rawEmailData, userEmail: callerEmail, status: resolvedStatus };

    if (useMongo) {
      await EmailAccountModel.findOneAndUpdate({ $or: [{ id: emailData.id }, { email: targetKey }] }, emailData, { upsert: true, new: true });
      
      // Notificar Administrador sobre novo pedido de conta de e-mail
      try {
        const { addAdminNotification, dispatchMessage } = await import('@/lib/notifications');
        const adminDestEmail = process.env.ADMIN_NOTIFICATION_EMAIL || 'info@wehosthere.com';
        
        // 1. Notificação In-App no Sino / Painel Admin
        addAdminNotification({
          title: `📬 Novo Pedido de E-mail: ${emailData.email}`,
          message: `O cliente ${emailData.userEmail || 'Cliente'} solicitou a ativação da conta ${emailData.email}.`,
          type: 'system',
          userEmail: emailData.userEmail,
          link: `/admin/email-domains/${emailData.domain || emailData.email.split('@')[1] || 'abnafrobiznetwork.com'}/mailboxes`
        });

        // 2. Push imediato para admins
        try {
          const { sendPushToAdmins } = await import('@/lib/pushService');
          await sendPushToAdmins({
            title: `📬 Novo Pedido de E-mail: ${emailData.email}`,
            message: `${emailData.userEmail || 'Cliente'} solicitou ativação da conta ${emailData.email}.`,
            url: `/admin/email-domains/${emailData.domain || emailData.email.split('@')[1] || 'abnafrobiznetwork.com'}/mailboxes`,
            tag: `email-req-${emailData.id || emailData.email}`,
          });
        } catch (pushErr) {
          console.warn('[Emails API] Erro ao disparar push ao admin:', pushErr);
        }

        // 3. Envio de E-mail de Alerta para a Caixa do Admin
        await dispatchMessage({
          recipientEmail: adminDestEmail,
          recipientName: 'Administrador WEHOSTHERE',
          subject: `📬 Novo Pedido de E-mail Corporativo: ${emailData.email}`,
          body: `Olá Administrador,\n\nO cliente ${emailData.userEmail || 'utilizador da plataforma'} solicitou a criação da seguinte conta de e-mail:\n\n• Endereço: ${emailData.email}\n• Domínio: ${emailData.domain}\n• Solicitado por: ${emailData.userEmail}\n• Data: ${new Date().toLocaleString('pt-MZ')}\n\nPara aprovar e ativar esta caixa nos servidores, aceda ao painel:\nhttps://wehosthere.com/admin/email-domains/${emailData.domain}/mailboxes\n\nAtenciosamente,\nSistema de Notificações WEHOSTHERE`,
          isAutomatic: true,
          eventType: 'new_email_requested'
        });
      } catch (notifErr) {
        console.warn('[Emails API] Erro ao disparar notificação ao admin:', notifErr);
      }

      return NextResponse.json({
        success: true,
        email: emailData,
        emails: isAdmin ? await EmailAccountModel.find({}).lean() : await EmailAccountModel.find({ userEmail: callerEmail }).lean(),
      });
    }
    const idx = FALLBACK_EMAILS.findIndex(e => e.id === emailData.id || e.email?.toLowerCase() === targetKey);
    if (idx >= 0) FALLBACK_EMAILS[idx] = { ...FALLBACK_EMAILS[idx], ...emailData };
    else FALLBACK_EMAILS.unshift(emailData);
    return NextResponse.json({
      success: true,
      email: emailData,
      emails: isAdmin ? FALLBACK_EMAILS : FALLBACK_EMAILS.filter(e => e.userEmail?.toLowerCase().trim() === callerEmail),
    });
  } catch (error) {
    console.error('Erro na API de E-mails:', error);
    return NextResponse.json({ error: 'Erro ao processar e-mails' }, { status: 500 });
  }
}
