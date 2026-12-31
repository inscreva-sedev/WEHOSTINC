import { connectDB } from '@/lib/mongodb';
import MarketingLead from '@/lib/models/MarketingLead';
import { getMarketingSettings } from '@/lib/models/MarketingSettings';
import CommunicationLog from '@/lib/models/CommunicationLog';
import { sendEmail, DEFAULT_FROM } from '@/lib/sendgrid';
import { SITE_URL } from '@/lib/siteConfig';
import {
  buildMarketingEmailHtml,
  buildWhatsAppLink,
  DEFAULT_MARKETING_FROM,
  renderMarketingTemplate,
  sanitizeWhatsAppNumber,
  suggestCorporateDomain,
  suggestCorporateEmail,
} from '@/lib/marketingProspection';

const FOLLOWUP_STEP_1_SUBJECT = 'Re: {{nome_empresa}} - e-mail corporativo em {{dominio_sugerido}}';
const FOLLOWUP_STEP_1_BODY = `Olá {{nome_contacto}},

Enviei-lhe uma mensagem há alguns dias sobre a presença digital da {{nome_empresa}}.

Verificámos que o domínio {{dominio_sugerido}} continua disponível para registar com caixas de e-mail profissionais ({{email_sugerido}}).

Teria 5 minutos esta semana para lhe mostrarmos como ativar tudo em menos de 24 horas?

Cumprimentos,
Equipa Comercial WEHOSTHERE`;

const FOLLOWUP_STEP_2_SUBJECT = 'Última nota sobre {{dominio_sugerido}} · {{nome_empresa}}';
const FOLLOWUP_STEP_2_BODY = `Olá {{nome_contacto}},

Para não sobrecarregar a sua caixa de entrada, este é o meu último lembrete sobre o domínio {{dominio_sugerido}} para a {{nome_empresa}}.

Caso pretenda profissionalizar o atendimento da empresa com e-mail corporativo e website em Moçambique, basta responder a este e-mail ou clicar no botão do WhatsApp abaixo.

Com os melhores cumprimentos,
Equipa Comercial WEHOSTHERE`;

export async function runDueMarketingFollowUps(limit = 25): Promise<{
  processed: number;
  sent: number;
  failed: number;
}> {
  await connectDB();
  const now = new Date();
  const settings = await getMarketingSettings();
  const fromEmail = DEFAULT_MARKETING_FROM || DEFAULT_FROM;
  const fromName = 'WEHOSTHERE Comercial';
  const replyTo = fromEmail;
  const waDigits = sanitizeWhatsAppNumber(settings.whatsappNumber);
  const waUrl = buildWhatsAppLink('WEHOSTHERE', waDigits);

  const dueLeads = await MarketingLead.find({
    status: 'contactado',
    excludeFromCampaigns: { $ne: true },
    mxValid: { $ne: 'invalid' },
    followUpStep: { $lt: 2 },
    nextFollowUpAt: { $ne: null, $lte: now },
  })
    .sort({ nextFollowUpAt: 1 })
    .limit(limit)
    .lean() as any[];

  let sent = 0;
  let failed = 0;

  for (const lead of dueLeads) {
    const step = Number(lead.followUpStep) || 0;
    const isSecond = step >= 1;
    const rawSubject = isSecond ? FOLLOWUP_STEP_2_SUBJECT : FOLLOWUP_STEP_1_SUBJECT;
    const rawBody = isSecond ? FOLLOWUP_STEP_2_BODY : FOLLOWUP_STEP_1_BODY;

    const domain = lead.suggestedDomain || suggestCorporateDomain(lead.companyName);
    const corpEmail = lead.suggestedEmail || suggestCorporateEmail(lead.companyName, domain);

    const vars = {
      companyName: lead.companyName,
      contactName: lead.contactName || lead.companyName,
      email: lead.email,
      sector: lead.sector || 'Geral',
      suggestedDomain: domain,
      suggestedEmail: corpEmail,
    };

    const subject = renderMarketingTemplate(rawSubject, vars);
    const bodyText = renderMarketingTemplate(rawBody, vars);
    const unsubscribeUrl = `${SITE_URL}/api/marketing/unsubscribe?email=${encodeURIComponent(lead.email)}`;

    const html = buildMarketingEmailHtml({
      bodyText,
      unsubscribeUrl,
      siteUrl: SITE_URL,
      whatsappUrl: waUrl,
      whatsappNumber: waDigits,
      layout: 'marketing',
      leadId: String(lead._id),
    });

    const result = await sendEmail({
      to: lead.email,
      fromEmail,
      fromName,
      replyTo,
      subject,
      text: bodyText,
      html,
    });

    if (result.success) {
      sent++;
      const nextStep = step + 1;
      const nextDate = nextStep < 2 ? new Date(Date.now() + 4 * 24 * 60 * 60 * 1000) : null;
      await MarketingLead.updateOne(
        { _id: lead._id },
        {
          $set: {
            followUpStep: nextStep,
            nextFollowUpAt: nextDate,
            lastContactedAt: new Date(),
          },
          $inc: { contactCount: 1 },
        }
      );
      await CommunicationLog.create({
        recipientEmail: lead.email,
        recipientName: lead.companyName,
        subject,
        body: bodyText,
        templateName: `Follow-up D+${isSecond ? '7' : '3'}`,
        channel: 'email',
        status: 'sent',
        isAutomatic: true,
        eventType: 'marketing_followup',
        sentAt: new Date(),
      }).catch(() => {});
    } else {
      failed++;
    }
  }

  return { processed: dueLeads.length, sent, failed };
}
