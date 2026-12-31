import { NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import MarketingLead from '@/lib/models/MarketingLead';
import MarketingCampaign from '@/lib/models/MarketingCampaign';
import { getMarketingSettings } from '@/lib/models/MarketingSettings';
import CommunicationLog from '@/lib/models/CommunicationLog';
import { DEFAULT_FROM, sendEmail } from '@/lib/sendgrid';
import { SITE_URL } from '@/lib/siteConfig';
import {
  buildMarketingEmailHtml,
  buildWhatsAppLink,
  DEFAULT_MARKETING_FROM,
  detectEmailProvider,
  renderMarketingTemplate,
  sanitizeWhatsAppNumber,
  suggestCorporateDomain,
  suggestCorporateEmail,
} from '@/lib/marketingProspection';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const resolvePreferredProvider = (p: unknown) =>
  p === 'migadu' || p === 'resend' || p === 'sendgrid' ? p : 'auto';

async function loadPdfAttachments(
  filenames: unknown
): Promise<{ filename: string; content: string }[]> {
  if (!Array.isArray(filenames) || filenames.length === 0) return [];

  const anexosDir = path.join(process.cwd(), 'public', 'anexos');
  const loaded: { filename: string; content: string }[] = [];

  for (const rawName of filenames) {
    if (typeof rawName !== 'string') continue;
    const safeName = path.basename(rawName.trim());
    if (!safeName.toLowerCase().endsWith('.pdf')) continue;

    const fullPath = path.join(anexosDir, safeName);
    try {
      const buffer = await fs.readFile(fullPath);
      loaded.push({
        filename: safeName,
        content: buffer.toString('base64'),
      });
    } catch (err) {
      console.warn(`[Marketing Campaigns] Anexo PDF não encontrado: ${safeName}`, err);
    }
  }

  return loaded;
}

export async function GET(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    await connectDB();
    const campaigns = await MarketingCampaign.find({})
      .sort({ createdAt: -1 })
      .limit(200)
      .lean() as any[];

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const todayStats = {
      totalSent: 0,
      resend: 0,
      migadu: 0,
      sendgrid: 0,
      mixed: 0,
      unknown: 0,
      campaignsToday: 0,
    };

    for (const camp of campaigns) {
      const refDate = camp.sentAt || camp.createdAt;
      if (!refDate || new Date(refDate) < startOfToday) continue;
      const count = Number(camp.sentCount) || 0;
      if (count <= 0) continue;

      todayStats.campaignsToday++;
      todayStats.totalSent += count;

      const providers: string[] = Array.isArray(camp.providersUsed) ? camp.providersUsed : [];
      if (providers.length > 1) {
        todayStats.mixed += count;
      } else if (providers.includes('resend')) {
        todayStats.resend += count;
      } else if (providers.includes('migadu')) {
        todayStats.migadu += count;
      } else if (providers.includes('sendgrid')) {
        todayStats.sendgrid += count;
      } else {
        todayStats.unknown += count;
      }
    }

    return NextResponse.json({ success: true, campaigns, todayStats });
  } catch (err: any) {
    console.error('[Marketing Campaigns GET] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao carregar campanhas.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    const body = await req.json();
    const { action } = body;

    // 1. Envio de teste antes do disparo real
    if (action === 'send_test') {
      const {
        testEmail,
        subject,
        body: rawBody,
        sampleLead,
        fromEmail,
        fromName,
        replyTo,
        attachmentFilenames,
        includeVisualGallery = false,
        layout = 'marketing',
        emailProvider = 'auto',
        whatsappNumber: rawWhatsappNumber,
        includeWhatsAppButton,
      } = body;

      if (!testEmail || !String(testEmail).includes('@')) {
        return NextResponse.json(
          { success: false, error: 'Informe um e-mail válido para receber o teste.' },
          { status: 400 }
        );
      }
      if (!subject?.trim() || !rawBody?.trim()) {
        return NextResponse.json(
          { success: false, error: 'Assunto e conteúdo são obrigatórios.' },
          { status: 400 }
        );
      }

      await connectDB();
      const mktSettings = await getMarketingSettings();
      const effectiveWhatsappNumber = sanitizeWhatsAppNumber(
        rawWhatsappNumber || mktSettings.whatsappNumber
      );
      const showWhatsApp =
        includeWhatsAppButton !== undefined
          ? Boolean(includeWhatsAppButton)
          : mktSettings.whatsappButtonEnabled;

      const loadedAttachments = await loadPdfAttachments(attachmentFilenames);

      const demoLead = {
        ...(sampleLead || {
          companyName: 'Empresa Exemplo, Lda',
          email: 'empresa.exemplo@gmail.com',
          sector: 'Tecnologia',
          suggestedDomain: 'empresaexemplo.co.mz',
          suggestedEmail: 'geral@empresaexemplo.co.mz',
        }),
        whatsappNumber: effectiveWhatsappNumber,
      };

      const renderedSubject = `[TESTE] ${renderMarketingTemplate(subject, demoLead)}`;
      const renderedBody = renderMarketingTemplate(rawBody, demoLead);
      const unsubscribeUrl = `${SITE_URL}/api/marketing/unsubscribe?email=${encodeURIComponent(testEmail)}`;
      const whatsappUrl = showWhatsApp
        ? buildWhatsAppLink(demoLead.companyName, effectiveWhatsappNumber)
        : undefined;
      const html = buildMarketingEmailHtml({
        bodyText: renderedBody,
        unsubscribeUrl,
        siteUrl: SITE_URL,
        whatsappUrl,
        whatsappNumber: effectiveWhatsappNumber,
        includeVisualGallery: Boolean(includeVisualGallery),
        layout: layout === 'formal' ? 'formal' : 'marketing',
      });

      const effectiveTestFrom = fromEmail?.trim() || DEFAULT_MARKETING_FROM;
      const res = await sendEmail({
        to: String(testEmail).trim(),
        fromEmail: effectiveTestFrom,
        fromName: fromName?.trim() || 'WEHOSTHERE Comercial',
        replyTo: replyTo?.trim() || effectiveTestFrom,
        subject: renderedSubject,
        text: `${renderedBody}${whatsappUrl ? `\n\nWhatsApp: ${whatsappUrl}` : ''}\n\n---\nPara não receber mais contactos: ${unsubscribeUrl}`,
        html,
        attachments: loadedAttachments,
        preferredProvider: resolvePreferredProvider(emailProvider),
        headers: {
          'List-Unsubscribe': `<${unsubscribeUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      });

      if (!res.success) {
        return NextResponse.json(
          {
            success: false,
            error: res.error || 'Falha ao enviar e-mail de teste.',
            limitReached: Boolean(res.limitReached),
          },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        provider: res.provider,
        message: `E-mail de teste enviado para ${testEmail} (via ${res.provider === 'migadu' ? 'Migadu SMTP' : 'Resend'}).`,
      });
    }

    // 2. Disparo real de campanha em lotes seguros (suporta mini-lotes com campaignId)
    if (action === 'send_campaign') {
      const {
        campaignId,
        retryCampaignId,
        totalCampaignRecipients,
        isFinalBatch = true,
        name,
        subject,
        body: rawBody,
        leadIds,
        fromEmail,
        fromName,
        replyTo,
        delayMs = 700,
        skipAlreadyContacted = true,
        excludeResponded = true,
        audienceMode: rawAudienceMode,
        templateId = '',
        adKey = '',
        variantLabel = '',
        followUpEnabled = true,
        attachmentFilenames = [],
        includeVisualGallery = false,
        layout = 'marketing',
        emailProvider = 'auto',
        whatsappNumber: rawWhatsappNumber,
        includeWhatsAppButton,
      } = body;

      const audienceMode: 'never_contacted' | 'not_received_ad' | 'force_resend' =
        rawAudienceMode === 'never_contacted' ||
        rawAudienceMode === 'not_received_ad' ||
        rawAudienceMode === 'force_resend'
          ? rawAudienceMode
          : skipAlreadyContacted
          ? 'never_contacted'
          : 'force_resend';

      const cleanTemplateId = String(templateId || '').trim();
      const cleanAdKey = String(adKey || cleanTemplateId || '').trim().toLowerCase();

      if (!subject?.trim() || !rawBody?.trim()) {
        return NextResponse.json(
          { success: false, error: 'Assunto e conteúdo da campanha são obrigatórios.' },
          { status: 400 }
        );
      }
      const trimmedSubject = String(subject).trim();

      if (!Array.isArray(leadIds) || leadIds.length === 0) {
        return NextResponse.json(
          { success: false, error: 'Selecione pelo menos um lead para a campanha.' },
          { status: 400 }
        );
      }

      await connectDB();

      const allSelectedLeads = await MarketingLead.find({
        _id: { $in: leadIds },
      }).lean();

      const targetExistingId = campaignId || retryCampaignId;
      const receivedAdEmailsSet = new Set<string>();

      if (audienceMode === 'not_received_ad') {
        const matchOr: Record<string, any>[] = [];
        if (cleanAdKey) {
          matchOr.push({ adKey: cleanAdKey });
          matchOr.push({ templateId: cleanAdKey });
        }
        if (cleanTemplateId && cleanTemplateId !== cleanAdKey) {
          matchOr.push({ templateId: cleanTemplateId });
        }
        if (trimmedSubject) {
          matchOr.push({ subject: trimmedSubject });
        }

        if (matchOr.length > 0) {
          const matchingCampaigns = await MarketingCampaign.find({
            $or: matchOr,
            ...(targetExistingId ? { _id: { $ne: targetExistingId } } : {}),
          })
            .select('sentLeadEmails')
            .lean() as any[];

          for (const mc of matchingCampaigns) {
            if (Array.isArray(mc.sentLeadEmails)) {
              for (const email of mc.sentLeadEmails) {
                if (email) receivedAdEmailsSet.add(String(email).trim().toLowerCase());
              }
            }
          }
        }
      }

      const eligibleLeads: any[] = [];
      let skippedCount = 0;

      for (const lead of allSelectedLeads as any[]) {
        if (lead.status === 'opt_out' || lead.excludeFromCampaigns) {
          skippedCount++;
          continue;
        }
        if (excludeResponded && lead.status === 'respondeu') {
          skippedCount++;
          continue;
        }
        if (
          audienceMode === 'never_contacted' &&
          (lead.status === 'contactado' || lead.status === 'respondeu' || lead.status === 'convertido')
        ) {
          skippedCount++;
          continue;
        }
        if (audienceMode === 'not_received_ad') {
          if (lead.status === 'convertido') {
            skippedCount++;
            continue;
          }
          const lowerEmail = String(lead.email || '').trim().toLowerCase();
          if (lowerEmail && receivedAdEmailsSet.has(lowerEmail)) {
            skippedCount++;
            continue;
          }
        }
        eligibleLeads.push(lead);
      }

      if (eligibleLeads.length === 0) {
        if (campaignId) {
          const existingCamp = await MarketingCampaign.findByIdAndUpdate(
            campaignId,
            {
              $inc: { skippedCount },
              ...(isFinalBatch ? { $set: { status: 'completed' } } : {}),
            },
            { new: true }
          ).lean();
          return NextResponse.json({
            success: true,
            campaign: existingCamp,
            summary: { total: 0, sent: 0, failed: 0, skipped: skippedCount },
          });
        }
        return NextResponse.json(
          {
            success: false,
            error:
              skippedCount > 0
                ? 'Todos os leads selecionados já foram contactados ou pediram remoção (opt-out).'
                : 'Nenhum lead elegível encontrado.',
          },
          { status: 400 }
        );
      }

      const campaignName = (name || `Campanha ${new Date().toLocaleDateString('pt-PT')}`).trim();
      const effectiveFromEmail = fromEmail?.trim() || DEFAULT_MARKETING_FROM || DEFAULT_FROM;
      const effectiveFromName = fromName?.trim() || 'WEHOSTHERE Comercial';
      const effectiveReplyTo = replyTo?.trim() || effectiveFromEmail;

      const loadedAttachments = await loadPdfAttachments(attachmentFilenames);

      let campaign: any;
      if (targetExistingId) {
        campaign = await MarketingCampaign.findById(targetExistingId);
      }
      const isRetryUpdate = Boolean(retryCampaignId && campaign);
      if (!campaign) {
        campaign = await MarketingCampaign.create({
          name: campaignName,
          subject: trimmedSubject,
          body: rawBody,
          fromEmail: effectiveFromEmail,
          fromName: effectiveFromName,
          replyTo: effectiveReplyTo,
          templateId: cleanTemplateId,
          adKey: cleanAdKey,
          variantLabel: typeof variantLabel === 'string' ? variantLabel.trim().slice(0, 80) : '',
          followUpEnabled: Boolean(followUpEnabled),
          status: 'sending',
          totalRecipients: Number(totalCampaignRecipients) || eligibleLeads.length,
          skippedCount: 0,
          attachments: loadedAttachments.map((a) => a.filename),
          sentAt: new Date(),
        });
      }

      const safeDelay = Math.max(450, Math.min(Number(delayMs) || 700, 3000));
      const mktSettings = await getMarketingSettings();
      const effectiveWhatsappNumber = sanitizeWhatsAppNumber(
        rawWhatsappNumber || mktSettings.whatsappNumber
      );
      const showWhatsApp =
        includeWhatsAppButton !== undefined
          ? Boolean(includeWhatsAppButton)
          : mktSettings.whatsappButtonEnabled;
      let sentCount = 0;
      let failedCount = 0;
      let limitReachedCount = 0;
      const sentLeadEmails: string[] = [];
      const providersUsedSet = new Set<string>();
      const failedDetails: { email: string; error: string }[] = [];

      for (let i = 0; i < eligibleLeads.length; i++) {
        const lead = eligibleLeads[i];
        if (lead.mxValid === 'invalid') {
          continue;
        }
        const leadWithWa = { ...lead, whatsappNumber: effectiveWhatsappNumber };
        const renderedSubject = renderMarketingTemplate(subject, leadWithWa);
        const renderedBody = renderMarketingTemplate(rawBody, leadWithWa);
        const unsubscribeUrl = `${SITE_URL}/api/marketing/unsubscribe?email=${encodeURIComponent(lead.email)}`;
        const whatsappUrl = showWhatsApp
          ? buildWhatsAppLink(lead.companyName, effectiveWhatsappNumber)
          : undefined;
        const html = buildMarketingEmailHtml({
          bodyText: renderedBody,
          unsubscribeUrl,
          siteUrl: SITE_URL,
          whatsappUrl,
          whatsappNumber: effectiveWhatsappNumber,
          includeVisualGallery: Boolean(includeVisualGallery),
          layout: layout === 'formal' ? 'formal' : 'marketing',
          campaignId: String(campaign._id),
          leadId: String(lead._id),
        });

        const res = await sendEmail({
          to: lead.email,
          fromEmail: effectiveFromEmail,
          fromName: effectiveFromName,
          replyTo: effectiveReplyTo,
          subject: renderedSubject,
          text: `${renderedBody}${whatsappUrl ? `\n\nWhatsApp: ${whatsappUrl}` : ''}\n\n---\nPara não receber mais contactos comerciais: ${unsubscribeUrl}`,
          html,
          attachments: loadedAttachments,
          preferredProvider: resolvePreferredProvider(emailProvider),
          headers: {
            'List-Unsubscribe': `<${unsubscribeUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        });

        if (res.success) {
          sentCount++;
          sentLeadEmails.push(lead.email);
          if (res.provider) providersUsedSet.add(res.provider);

          const shouldMarkContacted = lead.status !== 'convertido' && lead.status !== 'respondeu';
          const shouldScheduleFollowUp =
            Boolean(followUpEnabled) &&
            shouldMarkContacted &&
            (Number(lead.followUpStep) || 0) === 0;
          await MarketingLead.updateOne(
            { _id: lead._id },
            {
              $set: {
                ...(shouldMarkContacted ? { status: 'contactado' } : {}),
                lastContactedAt: new Date(),
                ...(shouldScheduleFollowUp
                  ? { nextFollowUpAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000) }
                  : {}),
              },
              $inc: { contactCount: 1 },
            }
          );

          await CommunicationLog.create({
            recipientEmail: lead.email,
            recipientName: lead.companyName,
            subject: renderedSubject,
            body: renderedBody,
            templateName: `Campanha: ${campaignName}`,
            channel: 'email',
            status: 'sent',
            isAutomatic: false,
            eventType: 'marketing_prospection',
            sentAt: new Date(),
          });
        } else {
          failedCount++;
          const errorMessage = res.error || 'Erro desconhecido no envio';
          if (
            res.limitReached ||
            /limit|quota|exceeded|550 5\.7\.1|outgoing limits|daily/i.test(errorMessage)
          ) {
            limitReachedCount++;
          }
          failedDetails.push({ email: lead.email, error: errorMessage });

          await CommunicationLog.create({
            recipientEmail: lead.email,
            recipientName: lead.companyName,
            subject: renderedSubject,
            body: renderedBody,
            templateName: `Campanha: ${campaignName}`,
            channel: 'email',
            status: 'failed',
            isAutomatic: false,
            eventType: 'marketing_prospection',
            sentAt: new Date(),
            error: errorMessage,
          });
        }

        // Pausa controlada para respeitar rate-limit da API e melhorar entregabilidade no Gmail
        if (i < eligibleLeads.length - 1) {
          await sleep(safeDelay);
        }
      }

      const providersUsed = Array.from(providersUsedSet);
      let finalCampaign: any;

      if (isRetryUpdate) {
        const sentEmailSet = new Set(sentLeadEmails.map((e) => e.toLowerCase()));
        const existingFailed: { email?: string; error?: string }[] = Array.isArray(campaign.failedDetails)
          ? campaign.failedDetails
          : [];
        const failedByEmail = new Map(failedDetails.map((f) => [f.email.toLowerCase(), f]));

        const nextFailedDetails: { email: string; error: string }[] = [];
        const seenFailed = new Set<string>();
        for (const item of existingFailed) {
          const email = (item.email || '').trim();
          if (!email) continue;
          const lower = email.toLowerCase();
          if (sentEmailSet.has(lower)) continue;
          seenFailed.add(lower);
          const updatedFail = failedByEmail.get(lower);
          nextFailedDetails.push({
            email,
            error: updatedFail ? updatedFail.error : item.error || 'Erro no envio',
          });
        }
        for (const f of failedDetails) {
          const lower = f.email.toLowerCase();
          if (!seenFailed.has(lower) && !sentEmailSet.has(lower)) {
            seenFailed.add(lower);
            nextFailedDetails.push(f);
          }
        }

        const existingSent: string[] = Array.isArray(campaign.sentLeadEmails) ? campaign.sentLeadEmails : [];
        const seenSent = new Set(existingSent.map((e) => e.toLowerCase()));
        const newlyAddedSent: string[] = [];
        for (const email of sentLeadEmails) {
          const lower = email.toLowerCase();
          if (!seenSent.has(lower)) {
            seenSent.add(lower);
            newlyAddedSent.push(email);
          }
        }
        const nextSentLeadEmails = [...existingSent, ...newlyAddedSent];

        campaign.failedDetails = nextFailedDetails;
        campaign.sentLeadEmails = nextSentLeadEmails;
        campaign.failedCount = nextFailedDetails.length;
        campaign.sentCount = Math.max((campaign.sentCount || 0) + newlyAddedSent.length, nextSentLeadEmails.length);
        campaign.skippedCount = (campaign.skippedCount || 0) + skippedCount;
        if (providersUsed.length > 0) {
          const existingProviders: string[] = Array.isArray(campaign.providersUsed) ? campaign.providersUsed : [];
          campaign.providersUsed = Array.from(new Set([...existingProviders, ...providersUsed]));
        }
        if (isFinalBatch) {
          campaign.status = nextFailedDetails.length === 0 ? 'completed' : 'partial';
        }
        await campaign.save();
        finalCampaign = campaign.toObject();
      } else {
        const updatedCampaign = await MarketingCampaign.findByIdAndUpdate(
          campaign._id,
          {
            $inc: {
              sentCount,
              failedCount,
              skippedCount,
            },
            ...(sentLeadEmails.length > 0 ? { $push: { sentLeadEmails: { $each: sentLeadEmails } } } : {}),
            ...(providersUsed.length > 0 ? { $addToSet: { providersUsed: { $each: providersUsed } } } : {}),
            ...(failedDetails.length > 0 ? { $push: { failedDetails: { $each: failedDetails } } } : {}),
          },
          { new: true }
        ).lean() as any;

        finalCampaign = updatedCampaign;
        if (isFinalBatch && updatedCampaign) {
          const finalStatus =
            (updatedCampaign.failedCount || 0) === 0 ? 'completed' : 'partial';
          finalCampaign = await MarketingCampaign.findByIdAndUpdate(
            campaign._id,
            { $set: { status: finalStatus } },
            { new: true }
          ).lean();
        }
      }

      return NextResponse.json({
        success: true,
        campaign: finalCampaign,
        summary: {
          total: eligibleLeads.length,
          sent: sentCount,
          failed: failedCount,
          skipped: skippedCount,
          limitReached: limitReachedCount > 0,
        },
      });
    }

    // 2b. Executar follow-ups automáticos agendados (D+3 / D+7) manualmente
    if (action === 'run_followups') {
      const { runDueMarketingFollowUps } = await import('@/lib/marketingFollowups');
      const summary = await runDueMarketingFollowUps(25);
      return NextResponse.json({ success: true, summary });
    }

    // 3. Envio direto 1-para-1 (Proposta comercial / Candidatura / Cliente específico)
    if (action === 'send_direct') {
      const {
        toEmail,
        companyName,
        contactName,
        reference,
        subject,
        body: rawBody,
        fromEmail,
        fromName,
        replyTo,
        attachmentFilenames = [],
        includeVisualGallery = false,
        layout = 'formal',
        emailProvider = 'auto',
      } = body;

      const cleanEmail = String(toEmail || '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return NextResponse.json(
          { success: false, error: 'Informe um e-mail de destino válido.' },
          { status: 400 }
        );
      }
      if (!subject?.trim() || !rawBody?.trim()) {
        return NextResponse.json(
          { success: false, error: 'Assunto e conteúdo da proposta são obrigatórios.' },
          { status: 400 }
        );
      }

      const cleanCompany = String(companyName || '').trim() || cleanEmail.split('@')[0];
      const suggestedDomain = suggestCorporateDomain(cleanCompany);
      const suggestedEmail = suggestCorporateEmail(cleanCompany, suggestedDomain);

      await connectDB();
      const mktSettings = await getMarketingSettings();
      const effectiveWhatsappNumber = sanitizeWhatsAppNumber(
        body.whatsappNumber || mktSettings.whatsappNumber
      );
      const showWhatsApp =
        body.includeWhatsAppButton !== undefined
          ? Boolean(body.includeWhatsAppButton)
          : mktSettings.whatsappButtonEnabled;

      const leadData = {
        companyName: cleanCompany,
        email: cleanEmail,
        contactName: String(contactName || '').trim(),
        reference: String(reference || '').trim(),
        suggestedDomain,
        suggestedEmail,
        whatsappNumber: effectiveWhatsappNumber,
      };

      const renderedSubject = renderMarketingTemplate(subject, leadData);
      const renderedBody = renderMarketingTemplate(rawBody, leadData);
      const unsubscribeUrl = `${SITE_URL}/api/marketing/unsubscribe?email=${encodeURIComponent(cleanEmail)}`;
      const whatsappUrl = showWhatsApp
        ? buildWhatsAppLink(cleanCompany, effectiveWhatsappNumber)
        : undefined;
      const isFormal = layout === 'formal';

      const html = buildMarketingEmailHtml({
        bodyText: renderedBody,
        unsubscribeUrl,
        siteUrl: SITE_URL,
        whatsappUrl,
        whatsappNumber: effectiveWhatsappNumber,
        includeVisualGallery: Boolean(includeVisualGallery),
        layout: isFormal ? 'formal' : 'marketing',
      });

      const loadedAttachments = await loadPdfAttachments(attachmentFilenames);
      const effectiveFromEmail = fromEmail?.trim() || DEFAULT_MARKETING_FROM || DEFAULT_FROM;
      const effectiveFromName = fromName?.trim() || 'WEHOSTHERE';
      const effectiveReplyTo = replyTo?.trim() || effectiveFromEmail;

      const res = await sendEmail({
        to: cleanEmail,
        fromEmail: effectiveFromEmail,
        fromName: effectiveFromName,
        replyTo: effectiveReplyTo,
        subject: renderedSubject,
        text: isFormal
          ? `${renderedBody}${whatsappUrl ? `\n\nWhatsApp: ${whatsappUrl}` : ''}`
          : `${renderedBody}${whatsappUrl ? `\n\nWhatsApp: ${whatsappUrl}` : ''}\n\n---\nPara não receber mais contactos comerciais: ${unsubscribeUrl}`,
        html,
        attachments: loadedAttachments,
        preferredProvider: resolvePreferredProvider(emailProvider),
        headers: isFormal
          ? undefined
          : {
              'List-Unsubscribe': `<${unsubscribeUrl}>`,
              'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            },
      });

      await connectDB();

      if (!res.success) {
        await CommunicationLog.create({
          recipientEmail: cleanEmail,
          recipientName: cleanCompany,
          subject: renderedSubject,
          body: renderedBody,
          templateName: `Proposta Directa: ${cleanCompany}`,
          channel: 'email',
          status: 'failed',
          isAutomatic: false,
          eventType: 'marketing_prospection',
          sentAt: new Date(),
          error: res.error || 'Falha ao enviar proposta.',
        });

        return NextResponse.json(
          {
            success: false,
            error: res.error || 'Falha ao enviar proposta.',
            limitReached: Boolean(res.limitReached),
          },
          { status: 500 }
        );
      }

      await MarketingLead.findOneAndUpdate(
        { email: cleanEmail },
        {
          $setOnInsert: {
            companyName: cleanCompany,
            email: cleanEmail,
            sector: 'Consultoria / Proposta',
            priority: 'alta',
            emailProvider: detectEmailProvider(cleanEmail),
            suggestedDomain,
            suggestedEmail,
            tags: ['proposta_directa'],
          },
          $set: {
            status: 'contactado',
            lastContactedAt: new Date(),
            ...(reference ? { notes: `Ref.: ${String(reference).trim()}` } : {}),
          },
          $inc: { contactCount: 1 },
        },
        { upsert: true, new: true }
      );

      const campaign = await MarketingCampaign.create({
        name: `Proposta 1-para-1: ${cleanCompany}`,
        subject: renderedSubject,
        body: renderedBody,
        fromEmail: effectiveFromEmail,
        fromName: effectiveFromName,
        replyTo: effectiveReplyTo,
        targetFilter: 'direct_1to1',
        status: 'completed',
        totalRecipients: 1,
        sentCount: 1,
        failedCount: 0,
        skippedCount: 0,
        sentLeadEmails: [cleanEmail],
        providersUsed: res.provider ? [res.provider] : [],
        attachments: loadedAttachments.map((a) => a.filename),
        sentAt: new Date(),
      });

      await CommunicationLog.create({
        recipientEmail: cleanEmail,
        recipientName: cleanCompany,
        subject: renderedSubject,
        body: renderedBody,
        templateName: `Proposta Directa: ${cleanCompany}`,
        channel: 'email',
        status: 'sent',
        isAutomatic: false,
        eventType: 'marketing_prospection',
        sentAt: new Date(),
      });

      return NextResponse.json({
        success: true,
        provider: res.provider,
        message: `Proposta enviada com sucesso para ${cleanEmail} (via ${
          res.provider === 'migadu'
            ? 'Migadu SMTP'
            : res.provider === 'sendgrid'
            ? 'SendGrid'
            : 'Resend'
        })!`,
        campaign,
      });
    }

    return NextResponse.json({ success: false, error: 'Ação inválida.' }, { status: 400 });
  } catch (err: any) {
    console.error('[Marketing Campaigns POST] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao processar campanha.' },
      { status: 500 }
    );
  }
}
