import { SITE_URL } from '@/lib/siteConfig';

// Remetente padrão da plataforma
export const DEFAULT_FROM = process.env.EMAIL_USER || 'info@wehosthere.com';
export const DEFAULT_FROM_NAME = 'WEHOSTHERE';

// Gradiente mesh oficial WEHOSTHERE compatível com clientes de e-mail
export const WEHOSTHERE_EMAIL_BANNER =
  `<div style="background:#fcfdf9;border-bottom:1px solid #e5e7eb;"><img src="https://www.wehosthere.com/socialbanner.jpg" alt="WEHOSTHERE" style="width:100%;max-width:100%;height:auto;display:block;" /></div>`;

export const WEHOSTHERE_MESH_HEADER_BG =
  'background-color:#ffffff;border-bottom:1px solid #e5e7eb;';

export type EmailSendProvider = 'auto' | 'resend' | 'migadu' | 'sendgrid';

export interface SendEmailOptions {
  to: string;
  fromEmail?: string;
  fromName?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  subject: string;
  text?: string;
  html?: string;
  attachments?: { filename: string; content: string }[];
  preferredProvider?: EmailSendProvider;
}

function isResendFallbackTrigger(status: number, errorMsg: string): boolean {
  if (status === 429 || status === 402 || status === 403 || status >= 500) {
    return true;
  }
  const lower = errorMsg.toLowerCase();
  return (
    lower.includes('limit') ||
    lower.includes('quota') ||
    lower.includes('rate') ||
    lower.includes('exceeded') ||
    lower.includes('too many') ||
    lower.includes('daily') ||
    lower.includes('monthly') ||
    lower.includes('credit')
  );
}

async function sendViaMigaduSmtp(
  opts: SendEmailOptions
): Promise<{ success: boolean; error?: string }> {
  const smtpUser = (
    process.env.MIGADU_SMTP_USER ||
    process.env.EMAIL_USER ||
    ''
  ).trim();
  const smtpPass = (
    process.env.MIGADU_SMTP_PASS ||
    process.env.EMAIL_PASS ||
    process.env.EMAIL_PASSWORD ||
    ''
  ).trim();

  if (!smtpUser || !smtpPass) {
    return {
      success: false,
      error:
        'Fallback Migadu indisponível: configure MIGADU_SMTP_USER e MIGADU_SMTP_PASS nas variáveis de ambiente.',
    };
  }

  const host = (
    process.env.MIGADU_SMTP_HOST ||
    process.env.DEFAULT_SMTP_SERVER ||
    'smtp.migadu.com'
  ).trim();
  const port = Number(process.env.MIGADU_SMTP_PORT || 465);
  const fromName = opts.fromName || DEFAULT_FROM_NAME;
  const fromEmail = opts.fromEmail || smtpUser;
  const bodyHtml = opts.html || (opts.text ? opts.text.replace(/\n/g, '<br>') : '<p></p>');
  const bodyText = opts.text || '';

  try {
    if (typeof window !== 'undefined') {
      return { success: false, error: 'Envio SMTP disponível apenas no servidor.' };
    }
    const nodemailerModule = await import('nodemailer');
    const nodemailer = nodemailerModule.default || nodemailerModule;
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    const info = await transporter.sendMail({
      from: `${fromName} <${fromEmail}>`,
      to: opts.to,
      replyTo: opts.replyTo || fromEmail,
      subject: opts.subject,
      text: bodyText,
      html: bodyHtml,
      ...(opts.headers && Object.keys(opts.headers).length > 0 ? { headers: opts.headers } : {}),
      ...(opts.attachments && opts.attachments.length > 0
        ? {
            attachments: opts.attachments.map((att) => ({
              filename: att.filename,
              content: att.content,
              encoding: 'base64',
            })),
          }
        : {}),
    });

    console.log(`[Migadu SMTP Fallback] E-mail enviado para: ${opts.to} | ID: ${info.messageId}`);
    return { success: true };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error('[Migadu SMTP Fallback] Erro:', errMsg);
    return { success: false, error: `Falha no fallback Migadu: ${errMsg}` };
  }
}

async function sendViaSendGrid(
  opts: SendEmailOptions
): Promise<{ success: boolean; error?: string; limitReached?: boolean }> {
  const apiKey = (process.env.SENDGRID_API_KEY || '').trim();
  if (!apiKey) {
    return {
      success: false,
      error: 'SendGrid indisponível: configure SENDGRID_API_KEY nas variáveis de ambiente.',
    };
  }

  const fromEmail = (process.env.SENDGRID_FROM_EMAIL || opts.fromEmail || DEFAULT_FROM).trim();
  const fromName = opts.fromName || DEFAULT_FROM_NAME;
  const bodyHtml = opts.html || (opts.text ? opts.text.replace(/\n/g, '<br>') : '<p></p>');
  const bodyText = opts.text || '';

  const content: { type: string; value: string }[] = [];
  if (bodyText) {
    content.push({ type: 'text/plain', value: bodyText });
  }
  content.push({ type: 'text/html', value: bodyHtml });

  const payload: Record<string, any> = {
    personalizations: [{ to: [{ email: opts.to }] }],
    from: { email: fromEmail, name: fromName },
    subject: opts.subject,
    content,
  };

  if (opts.replyTo) {
    payload.reply_to = { email: opts.replyTo };
  }
  if (opts.headers && Object.keys(opts.headers).length > 0) {
    payload.headers = opts.headers;
  }
  if (opts.attachments && opts.attachments.length > 0) {
    payload.attachments = opts.attachments.map((att) => ({
      content: att.content,
      filename: att.filename,
      type: att.filename.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream',
      disposition: 'attachment',
    }));
  }

  try {
    const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => null);
      const errMsg =
        errData?.errors?.map((e: any) => e.message).filter(Boolean).join('; ') ||
        `Erro HTTP ${response.status} ao enviar via SendGrid`;
      const isLimit = isResendFallbackTrigger(response.status, errMsg);
      console.error('[SendGrid] Erro API SendGrid:', errMsg);
      return { success: false, error: `SendGrid: ${errMsg}`, limitReached: isLimit };
    }

    console.log(`[SendGrid] E-mail enviado para: ${opts.to}`);
    return { success: true };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error('[SendGrid] Erro:', errMsg);
    return { success: false, error: `Falha no SendGrid: ${errMsg}` };
  }
}

/**
 * Envia um e-mail via Resend API com fallback automático para Migadu SMTP
 * quando a Resend atingir limite/quota ou estiver indisponível.
 */
export async function sendEmail(
  opts: SendEmailOptions
): Promise<{ success: boolean; error?: string; provider?: 'resend' | 'migadu' | 'sendgrid'; limitReached?: boolean }> {
  const mode: EmailSendProvider = opts.preferredProvider || 'auto';

  if (mode === 'sendgrid') {
    const sgRes = await sendViaSendGrid(opts);
    return sgRes.success ? { ...sgRes, provider: 'sendgrid' } : sgRes;
  }

  if (mode === 'migadu') {
    const migaduRes = await sendViaMigaduSmtp(opts);
    return migaduRes.success ? { ...migaduRes, provider: 'migadu' } : migaduRes;
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    if (mode === 'resend') {
      return { success: false, error: 'RESEND_API_KEY não configurado no servidor.' };
    }
    console.warn('[Resend] RESEND_API_KEY não configurado. Tentando fallback Migadu SMTP...');
    const fallback = await sendViaMigaduSmtp(opts);
    return fallback.success ? { ...fallback, provider: 'migadu' } : fallback;
  }

  const fromName = opts.fromName || DEFAULT_FROM_NAME;
  const fromEmail = opts.fromEmail || DEFAULT_FROM;
  const fromFormatted = `${fromName} <${fromEmail}>`;

  try {
    const bodyHtml = opts.html || (opts.text ? opts.text.replace(/\n/g, '<br>') : '<p></p>');
    const bodyText = opts.text || '';

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromFormatted,
        to: [opts.to],
        ...(opts.replyTo ? { reply_to: opts.replyTo } : {}),
        ...(opts.headers && Object.keys(opts.headers).length > 0 ? { headers: opts.headers } : {}),
        subject: opts.subject,
        html: bodyHtml,
        text: bodyText,
        ...(opts.attachments && opts.attachments.length > 0 ? { attachments: opts.attachments } : {})
      })
    });

    const data = await response.json();

    if (!response.ok) {
      const errorMsg = data?.message || data?.name || 'Erro ao enviar e-mail via Resend API';
      console.error('[Resend] Erro API Resend:', errorMsg, data);
      const isLimit = isResendFallbackTrigger(response.status, errorMsg);

      if (isLimit && mode === 'auto') {
        console.warn(`[Resend] Limite/indisponibilidade detetada (${response.status}). Ativando fallback Migadu SMTP...`);
        const fallback = await sendViaMigaduSmtp(opts);
        if (fallback.success) {
          return { success: true, provider: 'migadu' };
        }
        return {
          success: false,
          limitReached: true,
          error: `Resend: ${errorMsg} | ${fallback.error}`,
        };
      }

      return { success: false, error: errorMsg, limitReached: isLimit };
    }

    console.log(`[Resend] E-mail enviado para: ${opts.to} | ID: ${data.id}`);
    return { success: true, provider: 'resend' };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error('[Resend] Exceção ao enviar e-mail:', errMsg);
    if (mode === 'auto') {
      console.warn('[Resend] Tentando fallback Migadu SMTP após exceção de rede...');
      const fallback = await sendViaMigaduSmtp(opts);
      if (fallback.success) {
        return { success: true, provider: 'migadu' };
      }
      return { success: false, limitReached: true, error: `Resend: ${errMsg} | ${fallback.error}` };
    }
    return { success: false, error: `Resend: ${errMsg}` };
  }
}

// --------------------------------------
// Templates de E-mails Transacionais
// --------------------------------------

/** E-mail de boas-vindas enviado após registo */
export async function sendWelcomeEmail(toEmail: string, userName: string, plan: string, confirmationCode?: string) {
  const planNames: Record<string, string> = {
    basic: 'Básico',
    pro: 'Profissional',
    enterprise: 'Empresarial',
  };

  console.log('[SendGrid] Enviando email de boas-vindas:', { 
    toEmail, 
    userName, 
    plan, 
    hasConfirmationCode: !!confirmationCode,
    codeLength: confirmationCode?.length 
  });

  const confirmPageLink = `${SITE_URL}/confirm-email?email=${encodeURIComponent(toEmail)}`;

  return sendEmail({
    to: toEmail,
    subject: `Confirme sua conta WEHOSTHERE, ${userName}!`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:40px 32px;border-radius:16px 16px 0 0;text-align:center;">
          <p style="color:#374151;margin:8px 0 0;font-size:14px;">Plataforma de Hospedagem Profissional</p>
        </div>
        <div style="background:#f9fafb;padding:40px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;">
          <h2 style="color:#1e3a8a;font-size:22px;margin-top:0;">Bem-vindo, ${userName}!</h2>
          <p style="color:#4b5563;line-height:1.7;">A sua conta foi criada com sucesso. Plano: <strong>${planNames[plan] || plan}</strong>.</p>
          <p style="color:#4b5563;line-height:1.7;">Para ativar sua conta, insira o código de 6 dígitos abaixo na página de confirmação:</p>
          <div style="background:#1e3a8a;color:white;font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;padding:20px;border-radius:10px;margin:24px 0;">
            ${confirmationCode || '------'}
          </div>
          <div style="text-align:center;margin:24px 0;">
            <a href="${confirmPageLink}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">Ir para página de confirmação →</a>
          </div>
          <p style="color:#6b7280;font-size:12px;margin:0;">Este código expira em 24 horas. Equipa WEHOSTHERE - Hospedagem Profissional em Moçambique</p>
        </div>
      </div>`,
  });
}

/** Confirmação de pagamento / fatura */
export async function sendInvoiceEmail(toEmail: string, userName: string, invoiceRef: string, amount: string, plan: string) {
  return sendEmail({
    to: toEmail,
    subject: `Pagamento Confirmado - Fatura ${invoiceRef} | WEHOSTHERE`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:40px 32px;border-radius:16px 16px 0 0;text-align:center;">
          <p style="color:#374151;margin:8px 0 0;font-size:13px;">Fatura ${invoiceRef}</p>
        </div>
        <div style="background:#f9fafb;padding:40px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;">
          <p>Olá <strong>${userName}</strong>, o seu pagamento foi confirmado.</p>
          <table style="width:100%;border-collapse:collapse;margin:20px 0;">
            <tr style="background:#f9fafb;"><td style="padding:12px;font-weight:700;color:#1e3a8a;">Plano</td><td style="padding:12px;">${plan}</td></tr>
            <tr><td style="padding:12px;font-weight:700;color:#1e3a8a;">Valor</td><td style="padding:12px;">${amount}</td></tr>
            <tr style="background:#f9fafb;"><td style="padding:12px;font-weight:700;color:#1e3a8a;">Referência</td><td style="padding:12px;">${invoiceRef}</td></tr>
          </table>
          <div style="text-align:center;margin:24px 0;">
            <a href="${SITE_URL}/dashboard/billing" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">Ver Faturamento →</a>
          </div>
          <p style="color:#6b7280;font-size:12px;margin:0;">WEHOSTHERE - info@wehosthere.com</p>
        </div>
      </div>`,
  });
}

/** E-mail enviado do Webmail corporativo */
export interface InvoiceEmailItem {
  service: string;
  description?: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  subtotal: number;
}

export interface SendInvoiceIssuedEmailOptions {
  toEmail: string;
  customerName: string;
  invoiceNumber: string;
  issuedAt: string;
  dueDate?: string;
  servicePeriodStart?: string;
  servicePeriodEnd?: string;
  status: string;
  paymentMethod?: string;
  items: InvoiceEmailItem[];
  subtotal: number;
  discount?: number;
  total: number;
  notes?: string;
}

/** E-mail oficial disparado quando uma fatura é emitida ou atualizada pela administração */
export async function sendInvoiceIssuedEmail(opts: SendInvoiceIssuedEmailOptions) {
  const isPaid = opts.status === 'paid' || opts.status === 'completed';
  const isPending = opts.status === 'pending' || opts.status === 'draft';
  const isOverdue = opts.status === 'overdue';

  const statusLabel = isPaid ? 'PAGO / LIQUIDADO' : isOverdue ? 'VENCIDO' : 'PAGAMENTO PENDENTE';
  const statusBg = isPaid ? '#f9fafb' : isOverdue ? '#f9fafb' : '#f9fafb';
  const statusColor = isPaid ? '#047857' : isOverdue ? '#b91c1c' : '#b45309';
  const statusBorder = isPaid ? '#a7f3d0' : isOverdue ? '#fecaca' : '#fde68a';

  const methodLabel = {
    mpesa: 'M-Pesa Moçambique',
    emola: 'eMola Moçambique',
    vpay: 'VPay Moçambique',
    card: 'Cartão de Crédito / Débito',
    bank_transfer: 'Transferência Bancária / Depósito',
    cash: 'Numerário / Caixa'
  }[opts.paymentMethod?.toLowerCase() || ''] || opts.paymentMethod || 'M-Pesa / eMola / Transferência';

  const formatDate = (val?: string) => {
    if (!val) return '-';
    try {
      return new Date(val).toLocaleDateString('pt-MZ', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch {
      return val;
    }
  };

  const formattedIssued = formatDate(opts.issuedAt);
  const formattedDue = opts.dueDate ? formatDate(opts.dueDate) : 'A pronto pagamento';
  const hasPeriod = opts.servicePeriodStart && opts.servicePeriodEnd;
  const formattedPeriod = hasPeriod
    ? `${formatDate(opts.servicePeriodStart)} a ${formatDate(opts.servicePeriodEnd)}`
    : null;

  const subject = isPaid
    ? `Fatura Liquidada: ${opts.invoiceNumber} (${opts.total.toLocaleString('pt-MZ')} MT) - WEHOSTHERE`
    : `Nova Fatura Emitida: ${opts.invoiceNumber} (${opts.total.toLocaleString('pt-MZ')} MT) - WEHOSTHERE`;

  const itemsHtml = opts.items && opts.items.length > 0
    ? opts.items.map((it, idx) => `
      <tr style="border-bottom:1px solid #e5e7eb;background:${idx % 2 === 0 ? '#ffffff' : '#f9fafb'};">
        <td style="padding:12px 14px;color:#111827;font-size:13px;line-height:1.4;">
          <div style="font-weight:700;">${it.service}</div>
          ${it.description ? `<div style="font-size:11px;color:#6b7280;margin-top:2px;">${it.description}</div>` : ''}
        </td>
        <td align="center" style="padding:12px 14px;color:#374151;font-size:13px;font-weight:600;">
          ${it.quantity}
        </td>
        <td align="right" style="padding:12px 14px;color:#111827;font-size:13px;font-weight:700;">
          ${it.subtotal.toLocaleString('pt-MZ')} MT
        </td>
      </tr>
    `).join('')
    : `
      <tr style="border-bottom:1px solid #e5e7eb;background:#ffffff;">
        <td style="padding:12px 14px;color:#111827;font-size:13px;line-height:1.4;">
          <div style="font-weight:700;">Serviços de Hospedagem & Cloud</div>
        </td>
        <td align="center" style="padding:12px 14px;color:#374151;font-size:13px;font-weight:600;">1</td>
        <td align="right" style="padding:12px 14px;color:#111827;font-size:13px;font-weight:700;">
          ${opts.total.toLocaleString('pt-MZ')} MT
        </td>
      </tr>
    `;

  const billingDashboardUrl = `${SITE_URL}/dashboard/billing`;

  const html = `
    <div style="font-family:'Segoe UI',-apple-system,BlinkMacSystemFont,Roboto,Helvetica,Arial,sans-serif;max-width:620px;margin:0 auto;color:#111827;background:#ffffff;">
      <!-- Cabeçalho com Branding WEHOSTHERE -->
      ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:36px 32px 30px;border-radius:18px 18px 0 0;text-align:center;">
        <span style="display:inline-block;background:#f9fafb;color:#111827;font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;padding:5px 14px;border-radius:20px;border:1px solid rgba(15,23,42,0.12);">
          Fatura Comercial Oficial
        </span>
        <h1 style="color:#111827;font-size:22px;font-weight:800;margin:12px 0 4px;letter-spacing:-0.5px;">
          ${opts.invoiceNumber}
        </h1>
        <p style="color:#374151;margin:0;font-size:13px;">
          WEHOSTHERE Infraestruturas & Cloud Moçambique
        </p>
      </div>

      <!-- Corpo da Fatura -->
      <div style="background:#f9fafb;padding:32px 28px;border:1px solid #e5e7eb;border-top:none;border-radius:0 0 18px 18px;">
        <!-- Saudação -->
        <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px;">
          Prezado(a) <strong>${opts.customerName}</strong>,
        </p>
        <p style="color:#4b5563;font-size:14px;line-height:1.6;margin:0 0 24px;">
          ${isPaid 
            ? 'Confirmamos a receção e quitação da sua fatura. Abaixo encontra os dados oficiais do documento emitido:' 
            : 'Informamos que foi gerada uma nova fatura referente aos seus serviços contratados. Seguem os detalhes para conferência e liquidação:'}
        </p>

        <!-- Metadados do Documento -->
        <div style="background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;padding:18px;margin-bottom:24px;">
          <table style="width:100%;border-collapse:collapse;font-size:13px;">
            <tr>
              <td style="padding:6px 0;color:#6b7280;font-weight:600;width:40%;">Data de Emissão:</td>
              <td style="padding:6px 0;color:#111827;font-weight:700;">${formattedIssued}</td>
            </tr>
            <tr>
              <td style="padding:6px 0;color:#6b7280;font-weight:600;">Data de Vencimento:</td>
              <td style="padding:6px 0;color:#111827;font-weight:700;">${formattedDue}</td>
            </tr>
            ${formattedPeriod ? `
            <tr>
              <td style="padding:6px 0;color:#6b7280;font-weight:600;">Período do Serviço:</td>
              <td style="padding:6px 0;color:#111827;font-weight:700;">${formattedPeriod}</td>
            </tr>
            ` : ''}
            <tr>
              <td style="padding:6px 0;color:#6b7280;font-weight:600;">Método Indicado:</td>
              <td style="padding:6px 0;color:#111827;font-weight:700;">${methodLabel}</td>
            </tr>
            <tr>
              <td style="padding:8px 0 2px;color:#6b7280;font-weight:600;">Estado do Pagamento:</td>
              <td style="padding:8px 0 2px;">
                <span style="display:inline-block;background:${statusBg};color:${statusColor};border:1px solid ${statusBorder};font-size:11px;font-weight:800;padding:3px 10px;border-radius:12px;text-transform:uppercase;letter-spacing:0.5px;">
                  ${statusLabel}
                </span>
              </td>
            </tr>
          </table>
        </div>

        <!-- Tabela de Itens -->
        <div style="background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;margin-bottom:24px;">
          <table style="width:100%;border-collapse:collapse;text-align:left;">
            <thead>
              <tr style="background:#f9fafb;border-bottom:1px solid #e5e7eb;">
                <th style="padding:10px 14px;font-size:11px;font-weight:800;color:#4b5563;text-transform:uppercase;letter-spacing:0.5px;">Descrição</th>
                <th style="padding:10px 14px;font-size:11px;font-weight:800;color:#4b5563;text-transform:uppercase;letter-spacing:0.5px;text-align:center;">Qtd</th>
                <th style="padding:10px 14px;font-size:11px;font-weight:800;color:#4b5563;text-transform:uppercase;letter-spacing:0.5px;text-align:right;">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>

          <!-- Totais -->
          <div style="background:#f9fafb;padding:16px;border-top:1px solid #e5e7eb;">
            <table style="width:100%;font-size:13px;border-collapse:collapse;">
              <tr>
                <td style="color:#6b7280;padding:4px 0;">Subtotal (sem IVA):</td>
                <td align="right" style="color:#374151;font-weight:600;">${(opts.total * 0.84).toLocaleString('pt-MZ', { maximumFractionDigits: 2 })} MT</td>
              </tr>
              <tr>
                <td style="color:#6b7280;padding:4px 0;">IVA (16% legal):</td>
                <td align="right" style="color:#374151;font-weight:600;">${(opts.total * 0.16).toLocaleString('pt-MZ', { maximumFractionDigits: 2 })} MT</td>
              </tr>
              <tr style="border-top:1px solid #e5e7eb;">
                <td style="padding:10px 0 2px;font-weight:800;font-size:15px;color:#111827;">
                  ${isPaid ? 'TOTAL PAGO:' : 'TOTAL A PAGAR:'}
                </td>
                <td align="right" style="padding:10px 0 2px;font-weight:900;font-size:18px;color:${isPaid ? '#047857' : '#0052cc'};">
                  ${opts.total.toLocaleString('pt-MZ')} MT
                </td>
              </tr>
            </table>
          </div>
        </div>

        <!-- Instruções de Pagamento (Se não estiver pago) -->
        ${!isPaid ? `
        <div style="background:#ffffff;border:1px solid #e5e7eb;border-left:4px solid #e5e7eb;border-radius:12px;padding:18px;margin-bottom:24px;">
          <h3 style="margin:0 0 10px;font-size:14px;font-weight:800;color:#111827;">
            Coordenadas de Pagamento Rápidas:
          </h3>
          <ul style="margin:0;padding-left:18px;color:#374151;font-size:13px;line-height:1.8;">
            <li><strong>M-Pesa:</strong> +258 84 787 7405 (Titular: WEHOSTHERE / Afonso Domingos)</li>
            <li><strong>e-Mola:</strong> +258 87 964 2412</li>
            <li><strong>Millennium BIM:</strong> NIB: <code>433372004293948</code></li>
          </ul>
          <p style="margin:10px 0 0;font-size:12px;color:#6b7280;">
            Após efetuar o pagamento, o comprovativo pode ser enviado para <a href="mailto:info@wehosthere.com" style="color:#0052cc;">info@wehosthere.com</a> ou via WhatsApp para <strong>+258 84 787 7405</strong>.
          </p>
        </div>
        ` : ''}

        ${opts.notes ? `
        <div style="background:#f9fafb;border-radius:10px;padding:12px 16px;margin-bottom:24px;font-size:12px;color:#4b5563;">
          <strong>Observações:</strong> ${opts.notes}
        </div>
        ` : ''}

        <!-- Botão de Ação -->
        <div style="text-align:center;margin:30px 0 16px;">
          <a href="${billingDashboardUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">
            Aceder ao Painel & Ver Fatura / Recibo →
          </a>
        </div>

        <p style="text-align:center;color:#4b5563;font-size:12px;margin:20px 0 0;">
          A fatura e recibo em formato PDF estão disponíveis a qualquer momento no seu painel em <strong>${billingDashboardUrl}</strong>.
        </p>
      </div>

      <!-- Rodapé Oficial -->
      <div style="padding:24px 20px;text-align:center;color:#4b5563;font-size:11px;line-height:1.6;">
        <p style="margin:0 0 4px;font-weight:600;color:#6b7280;">
          WEHOSTHERE Infraestruturas & Cloud Moçambique
        </p>
        <p style="margin:0 0 6px;">
          Maputo, Moçambique • <a href="mailto:info@wehosthere.com" style="color:#6b7280;text-decoration:none;">info@wehosthere.com</a> • +258 84 787 7405
        </p>
        <p style="margin:0;font-size:10px;color:#cbd5e1;">
          Processado por computador ao abrigo do Código do IVA. Documento válido como comprovativo após boa cobrança.
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to: opts.toEmail,
    subject,
    html
  });
}

/** E-mail enviado do Webmail corporativo */
export async function sendWebmailMessage(fromEmail: string, toEmail: string, subject: string, body: string) {
  return sendEmail({
    to: toEmail,
    fromEmail: DEFAULT_FROM,
    fromName: `${fromEmail} via WEHOSTHERE Webmail`,
    subject,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
        <div style="background:#1e3a8a;padding:24px;text-align:center;">
          </div>
        <div style="padding:32px 24px;">
          <p style="margin:0 0 6px;color:#6b7280;font-size:12px;"><strong>De:</strong> ${fromEmail}</p>
          <p style="margin:0 0 24px;color:#6b7280;font-size:12px;"><strong>Para:</strong> ${toEmail}</p>
          <hr style="border:none;border-top:1px solid #e5e7eb;margin-bottom:24px;">
          <div style="white-space:pre-line;line-height:1.8;color:#111827;font-size:15px;">${body}</div>
        </div>
        <div style="background:#f9fafb;padding:14px 24px;font-size:11px;color:#6b7280;">
          Enviado via WEHOSTHERE Webmail Corporativo - ${SITE_URL.replace('https://', '')}
        </div>
      </div>`,
  });
}

/** Ticket de Suporte criado */
export async function sendSupportTicketEmail(toEmail: string, userName: string, ticketId: string, subject: string) {
  return sendEmail({
    to: toEmail,
    subject: `Ticket de Suporte Aberto - #${ticketId} | WEHOSTHERE`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:40px 32px;border-radius:16px 16px 0 0;text-align:center;">
          <p style="color:#374151;margin:8px 0 0;font-size:13px;">#${ticketId}</p>
        </div>
        <div style="background:#f9fafb;padding:40px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;">
          <p>Olá <strong>${userName}</strong>, o seu pedido foi registado:</p>
          <div style="background:#f3f0ff;border-left:4px solid #e5e7eb;padding:16px;border-radius:8px;margin:16px 0;">
            <p style="margin:0;font-weight:700;color:#111827;">${subject}</p>
          </div>
          <div style="text-align:center;margin:24px 0;">
            <a href="${SITE_URL}/dashboard/tickets" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">Ver Ticket →</a>
          </div>
          <p style="color:#6b7280;font-size:12px;margin:0;">WEHOSTHERE - info@wehosthere.com</p>
        </div>
      </div>`,
  });
}

/** Email de recuperação de senha */
export async function sendPasswordResetEmail(toEmail: string, userName: string, resetToken: string) {
  const resetUrl = `${SITE_URL}/reset-password?token=${resetToken}`;
  
  return sendEmail({
    to: toEmail,
    subject: 'Recuperação de Senha - WEHOSTHERE',
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="background:#ffffff;border-bottom:1px solid #e5e7eb;padding:32px;text-align:center;">
          <p style="color:#4b5563;margin:8px 0 0;font-size:13px;">Recuperação de Senha</p>
        </div>
        <div style="background:#f9fafb;padding:40px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;">
          <p style="color:#4b5563;line-height:1.7;">Olá <strong>${userName}</strong>,</p>
          <p style="color:#4b5563;line-height:1.7;">Recebemos um pedido para redefinir a sua senha. Se não fez este pedido, pode ignorar este email.</p>
          <div style="text-align:center;margin:32px 0;">
            <a href="${resetUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">Redefinir Senha →</a>
          </div>
          <p style="color:#6b7280;font-size:12px;margin:0;">Este link expira em 1 hora por segurança.</p>
          <p style="color:#6b7280;font-size:12px;margin:16px 0 0;">Equipa WEHOSTHERE - Hospedagem Profissional em Moçambique</p>
        </div>
      </div>`,
  });
}

/** Email de notificação de exclusão de conta */
export async function sendAccountDeletionEmail(toEmail: string, userName: string, reason?: string) {
  return sendEmail({
    to: toEmail,
    subject: 'Sua conta WEHOSTHERE foi eliminada',
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="background:#ffffff;border-bottom:1px solid #e5e7eb;padding:32px;text-align:center;">
          <p style="color:#fecaca;margin:8px 0 0;font-size:13px;">Conta Eliminada</p>
        </div>
        <div style="background:#f9fafb;padding:40px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;">
          <p style="color:#4b5563;line-height:1.7;">Olá <strong>${userName}</strong>,</p>
          <p style="color:#4b5563;line-height:1.7;">Informamos que a sua conta na plataforma WEHOSTHERE foi eliminada pela administração.</p>
          ${reason ? `
          <div style="background:#f9fafb;border-left:4px solid #e5e7eb;padding:16px;border-radius:8px;margin:16px 0;">
            <p style="margin:0;font-weight:700;color:#111827;">Motivo:</p>
            <p style="margin:8px 0 0;color:#4b5563;">${reason}</p>
          </div>
          ` : ''}
          <p style="color:#4b5563;line-height:1.7;">Todos os seus dados, serviços e informações associados a esta conta foram removidos permanentemente.</p>
          <p style="color:#4b5563;line-height:1.7;">Se acredita que esta ação foi um erro ou tem alguma dúvida, entre em contacto com o nosso suporte:</p>
          <div style="background:#f9fafb;padding:16px;border-radius:8px;margin:16px 0;">
            <p style="margin:0;color:#1e3a8a;font-weight:700;">Email:</p>
            <p style="margin:4px 0 0;color:#4b5563;">info@wehosthere.com</p>
            <p style="margin:8px 0 0;color:#1e3a8a;font-weight:700;">Telefone Principal:</p>
            <p style="margin:4px 0 0;color:#4b5563;">+258 84 787 7405</p>
            <p style="margin:8px 0 0;color:#1e3a8a;font-weight:700;">Telefone Secundário:</p>
            <p style="margin:4px 0 0;color:#4b5563;">+258 84 787 7405</p>
          </div>
          <p style="color:#6b7280;font-size:12px;margin:16px 0 0;">Equipa WEHOSTHERE - Hospedagem Profissional em Moçambique</p>
        </div>
      </div>`,
  });
}

/** Email de confirmação de ativação de conta */
export async function sendAccountActivatedEmail(toEmail: string, userName: string) {
  const loginUrl = `${SITE_URL}/login`;
  
  return sendEmail({
    to: toEmail,
    subject: 'Sua conta WEHOSTHERE foi ativada com sucesso!',
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:40px 32px;border-radius:16px 16px 0 0;text-align:center;">
          <p style="color:#374151;margin:8px 0 0;font-size:13px;">Conta Ativada</p>
        </div>
        <div style="background:#f9fafb;padding:40px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;">
          <p style="color:#4b5563;line-height:1.7;">Parabéns, <strong>${userName}</strong>!</p>
          <p style="color:#4b5563;line-height:1.7;">A sua conta na plataforma WEHOSTHERE foi ativada com sucesso. Você já pode começar a utilizar todos os nossos serviços.</p>
          <div style="background:#f9fafb;border-left:4px solid #e5e7eb;padding:16px;border-radius:8px;margin:16px 0;">
            <p style="margin:0;font-weight:700;color:#111827;">O que você pode fazer agora:</p>
            <ul style="margin:8px 0 0;padding-left:20px;color:#4b5563;">
              <li style="margin:4px 0;">Fazer login na sua conta</li>
              <li style="margin:4px 0;">Acessar o painel de controlo</li>
              <li style="margin:4px 0;">Configurar o seu site</li>
              <li style="margin:4px 0;">Gerenciar seus serviços</li>
            </ul>
          </div>
          <div style="text-align:center;margin:32px 0;">
            <a href="${loginUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">Fazer Login Agora →</a>
          </div>
          <p style="color:#6b7280;font-size:12px;margin:0;">Se tiver alguma dúvida, entre em contacto com o nosso suporte.</p>
          <p style="color:#6b7280;font-size:12px;margin:16px 0 0;">Equipa WEHOSTHERE - Hospedagem Profissional em Moçambique</p>
        </div>
      </div>`,
  });
}

/** Email de notificação de login */
export async function sendLoginNotificationEmail(toEmail: string, userName: string, loginTime: string, ipAddress?: string, device?: string) {
  const dashboardUrl = `${SITE_URL}/dashboard`;
  
  return sendEmail({
    to: toEmail,
    subject: 'Nova sessão iniciada na sua conta WEHOSTHERE',
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:40px 32px;border-radius:16px 16px 0 0;text-align:center;">
          <p style="color:#374151;margin:8px 0 0;font-size:13px;">Notificação de Login</p>
        </div>
        <div style="background:#f9fafb;padding:40px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;">
          <p style="color:#4b5563;line-height:1.7;">Olá, <strong>${userName}</strong>!</p>
          <p style="color:#4b5563;line-height:1.7;">Informamos que uma nova sessão foi iniciada na sua conta WEHOSTHERE.</p>
          
          <div style="background:#f9fafb;border-left:4px solid #e5e7eb;padding:16px;border-radius:8px;margin:16px 0;">
            <p style="margin:0;font-weight:700;color:#111827;">Detalhes do login:</p>
            <ul style="margin:8px 0 0;padding-left:20px;color:#4b5563;">
              <li style="margin:4px 0;"><strong>Data e hora:</strong> ${loginTime}</li>
              ${ipAddress ? `<li style="margin:4px 0;"><strong>Endereço IP:</strong> ${ipAddress}</li>` : ''}
              ${device ? `<li style="margin:4px 0;"><strong>Dispositivo:</strong> ${device}</li>` : ''}
            </ul>
          </div>
          
          <p style="color:#4b5563;line-height:1.7;margin-top:16px;">Se você reconhece esta atividade, não é necessário tomar nenhuma ação.</p>
          <p style="color:#111827;line-height:1.7;margin-top:8px;">Se você não reconhece este login, por favor altere a sua senha imediatamente e entre em contacto com o nosso suporte.</p>
          
          <div style="text-align:center;margin:32px 0;">
            <a href="${dashboardUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">Acessar Painel →</a>
          </div>
          <p style="color:#6b7280;font-size:12px;margin:0;">Se tiver alguma dúvida, entre em contacto com o nosso suporte.</p>
          <p style="color:#6b7280;font-size:12px;margin:16px 0 0;">Equipa WEHOSTHERE - Hospedagem Profissional em Moçambique</p>
        </div>
      </div>`,
  });
}

/** Email de newsletter */
export async function sendNewsletterEmail(toEmail: string, subject: string, content: string, unsubscribeUrl: string) {
  return sendEmail({
    to: toEmail,
    subject: subject,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:40px 32px;border-radius:16px 16px 0 0;text-align:center;">
          <p style="color:#e9d5ff;margin:8px 0 0;font-size:13px;">Newsletter</p>
        </div>
        <div style="background:#f9fafb;padding:40px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;">
          ${content}
          
          <div style="text-align:center;margin:32px 0;padding-top:24px;border-top:1px solid #e5e7eb;">
            <p style="color:#6b7280;font-size:12px;margin:0;">
              Recebe este email porque subscreveu à newsletter WEHOSTHERE.
            </p>
            <a href="${unsubscribeUrl}" style="color:#6b7280;font-size:12px;text-decoration:underline;margin-top:8px;display:inline-block;">
              Cancelar subscrição
            </a>
          </div>
          <p style="color:#6b7280;font-size:12px;margin:16px 0 0;">Equipa WEHOSTHERE - Hospedagem Profissional em Moçambique</p>
        </div>
      </div>`,
  });
}

/** Email de inscrição no curso (Boas-vindas à aula de introdução) */
export async function sendCourseEnrollmentEmail(toEmail: string, userName: string, courseTitle: string) {
  const academyUrl = `${SITE_URL}/dashboard/academy`;

  return sendEmail({
    to: toEmail,
    subject: `Bem-vindo ao curso: ${courseTitle}!`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:40px 32px;border-radius:16px 16px 0 0;text-align:center;">
          <p style="color:#374151;margin:8px 0 0;font-size:14px;font-weight:600;">Academia Web WEHOSTHERE</p>
        </div>
        <div style="background:#f9fafb;padding:40px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;">
          <p style="color:#374151;font-size:16px;line-height:1.7;">Olá, <strong>${userName}</strong>!</p>
          <p style="color:#374151;font-size:15px;line-height:1.7;">
            A sua inscrição no curso <strong>${courseTitle}</strong> foi confirmada com sucesso!
          </p>
          
          <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin:24px 0;">
            <p style="margin:0 0 8px;font-weight:800;color:#111827;font-size:15px;">O que está disponível para si agora:</p>
            <ul style="margin:0;padding-left:20px;color:#4b5563;font-size:14px;line-height:1.8;">
              <li>Acesso completo à <strong>Aula 1 (Introdução e Conceitos)</strong> gratuita.</li>
              <li>Estrutura passo a passo e visão geral dos 13 módulos.</li>
              <li>Acesso à comunidade e suporte da plataforma.</li>
            </ul>
          </div>
          
          <div style="text-align:center;margin:32px 0;">
            <a href="${academyUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">Começar a Assistir Agora →</a>
          </div>
          
          <p style="color:#6b7280;font-size:12px;margin:24px 0 0;text-align:center;">Equipa WEHOSTHERE - Academia de Desenvolvimento Web</p>
        </div>
      </div>`,
  });
}

/** Email de confirmação de pagamento do curso completo */
export async function sendCoursePurchaseEmail(toEmail: string, userName: string, courseTitle: string, amount: number = 500, claimToken?: string) {
  const academyUrl = claimToken ? `${SITE_URL}/academy/claim?token=${claimToken}` : `${SITE_URL}/dashboard/academy`;

  return sendEmail({
    to: toEmail,
    subject: `Acesso Completo Liberado: ${courseTitle}!`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:40px 32px;border-radius:16px 16px 0 0;text-align:center;">
          <p style="color:#374151;margin:8px 0 0;font-size:14px;font-weight:600;">Pagamento Confirmado</p>
        </div>
        <div style="background:#f9fafb;padding:40px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;">
          <p style="color:#374151;font-size:16px;line-height:1.7;">Olá, <strong>${userName}</strong>!</p>
          <p style="color:#374151;font-size:15px;line-height:1.7;">
            Confirmamos a receção do seu pagamento de <strong>${amount} MT</strong> para o curso <strong>${courseTitle}</strong>.
          </p>
          
          <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin:24px 0;">
            <p style="margin:0 0 8px;font-weight:800;color:#111827;font-size:15px;">O seu curso completo está 100% desbloqueado:</p>
            <ul style="margin:0;padding-left:20px;color:#374151;font-size:14px;line-height:1.8;">
              <li>Acesso vitalício aos <strong>13 módulos práticos</strong>.</li>
              <li>Downloads de modelos de código e materiais em PDF.</li>
              <li>Direito à emissão do <strong>Certificado Oficial WEHOSTHERE</strong> ao concluir.</li>
            </ul>
          </div>
          
          <div style="text-align:center;margin:32px 0;">
            <a href="${academyUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">${claimToken ? 'Ativar Acesso & Assistir Aulas →' : 'Acessar Todas as Aulas →'}</a>
          </div>
          
          <p style="color:#6b7280;font-size:12px;margin:24px 0 0;text-align:center;">Equipa WEHOSTHERE - Academia de Desenvolvimento Web</p>
        </div>
      </div>`,
  });
}

/** Email de conclusão de curso e emissão de certificado */
export async function sendCourseCompletionEmail(toEmail: string, userName: string, courseTitle: string, certificateNumber: string, verificationUrl: string) {
  return sendEmail({
    to: toEmail,
    subject: `Parabéns! O seu Certificado de ${courseTitle} está pronto!`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:40px 32px;border-radius:16px 16px 0 0;text-align:center;">
          <p style="color:#374151;margin:8px 0 0;font-size:14px;font-weight:600;">Certificado Oficial de Conclusão</p>
        </div>
        <div style="background:#f9fafb;padding:40px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;">
          <p style="color:#374151;font-size:16px;line-height:1.7;">Parabéns, <strong>${userName}</strong>! </p>
          <p style="color:#374151;font-size:15px;line-height:1.7;">
            Você concluiu com distinção todas as lições e módulos do curso <strong>${courseTitle}</strong>.
          </p>
          
          <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin:24px 0;text-align:center;">
            <p style="margin:0;font-size:13px;color:#6b21a8;font-weight:700;text-transform:uppercase;letter-spacing:1px;">Código de Autenticidade do Certificado</p>
            <p style="margin:8px 0 0;font-family:monospace;font-size:22px;font-weight:900;color:#581c87;letter-spacing:2px;">${certificateNumber}</p>
          </div>
          
          <div style="text-align:center;margin:32px 0;">
            <a href="${verificationUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">Visualizar e Imprimir Certificado →</a>
          </div>
          
          <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:16px 0 0;">
            Pode adicionar este certificado ao seu currículo e perfil do LinkedIn através do link oficial de validação.
          </p>
          <p style="color:#6b7280;font-size:12px;margin:24px 0 0;text-align:center;">Equipa WEHOSTHERE - Academia de Desenvolvimento Web</p>
        </div>
      </div>`,
  });
}

/** Email de notificação de promoção ou despromoção de Administrador / Super Administrador */
export async function sendRoleChangeEmail(toEmail: string, userName: string, newRole: 'super_admin' | 'admin' | 'user') {
  const isSuperAdmin = newRole === 'super_admin';
  const isAdmin = newRole === 'admin';
  const isElevated = isSuperAdmin || isAdmin;
  const targetUrl = isElevated ? `${SITE_URL}/admin` : `${SITE_URL}/dashboard`;

  let subject = `ℹAtualização de Permissões na sua conta WEHOSTHERE`;
  if (isSuperAdmin) {
    subject = `Acesso Total Concedido: Promovido a Super Administrador da WEHOSTHERE!`;
  } else if (isAdmin) {
    subject = `Acesso Concedido: Promovido a Administrador da WEHOSTHERE!`;
  }

  const gradientHeader = isSuperAdmin
    ? 'linear-gradient(135deg, #4c1d95, #6b21a8, #c026d3)' // Roxo Real Luxuoso
    : isAdmin
      ? 'linear-gradient(135deg, #1e40af, #3b82f6, #0284c7)' // Azul Índigo Operacional
      : 'linear-gradient(135deg, #4b5563, #374151)'; // Neutro

  return sendEmail({
    to: toEmail,
    subject,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="background:#ffffff;padding:28px 32px;border-bottom:1px solid #e5e7eb;text-align:center;">
          <p style="color:#111827;margin:0;font-size:14px;font-weight:800;letter-spacing:0.5px;">
            ${isSuperAdmin ? 'NÍVEL MÁXIMO DE ACESSO' : isAdmin ? 'GESTÃO OPERACIONAL' : 'ATUALIZAÇÃO DE PERFIL'}
          </p>
        </div>
        <div style="background:#ffffff;padding:40px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;border-top:none;">
          <p style="color:#374151;font-size:16px;line-height:1.7;">Olá, <strong>${userName}</strong>,</p>
          
          ${isSuperAdmin ? `
            <p style="color:#374151;font-size:15px;line-height:1.7;">
              Informamos com grande honra que a sua conta recebeu privilégios de <strong>Super Administrador da plataforma WEHOSTHERE </strong>.
            </p>
            <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:22px;margin:24px 0;">
              <p style="margin:0 0 10px;font-weight:800;color:#581c87;font-size:15px;">Privilégios Totais Concedidos:</p>
              <ul style="margin:0;padding-left:20px;color:#4b5563;font-size:14px;line-height:1.9;">
                <li>Acesso irrestrito a todas as abas do <strong>Painel Administrativo (/admin)</strong>.</li>
                <li><strong>Gestão Financeira &amp; Payouts:</strong> Autorização e execução de transferências B2C.</li>
                <li><strong>Gestão de Administradores:</strong> Promover, delegar e revogar cargos de outros utilizadores.</li>
                <li><strong>Segurança &amp; Auditoria:</strong> Acesso a logs de segurança, presença e configurações de infraestrutura.</li>
              </ul>
            </div>
            <div style="text-align:center;margin:32px 0;">
              <a href="${targetUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">Aceder como Super Admin →</a>
            </div>
          ` : isAdmin ? `
            <p style="color:#374151;font-size:15px;line-height:1.7;">
              Informamos que a sua conta foi promovida para <strong>Administrador da plataforma WEHOSTHERE </strong>.
            </p>
            <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:22px;margin:24px 0;">
              <p style="margin:0 0 10px;font-weight:800;color:#111827;font-size:15px;">Privilégios Operacionais Ativados:</p>
              <ul style="margin:0;padding-left:20px;color:#4b5563;font-size:14px;line-height:1.9;">
                <li>Acesso ao <strong>Painel Administrativo (/admin)</strong> para gestão diária.</li>
                <li>Gestão de clientes, encomendas de sites e serviços ativos.</li>
                <li>Atendimento e resposta a <strong>tickets de suporte</strong> técnico.</li>
                <li>Gestão de cursos, matrículas e certificados na <strong>Academia</strong>.</li>
              </ul>
            </div>
            <div style="text-align:center;margin:32px 0;">
              <a href="${targetUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">Aceder ao Painel Administrativo →</a>
            </div>
          ` : `
            <p style="color:#374151;font-size:15px;line-height:1.7;">
              Informamos que as permissões administrativas da sua conta foram atualizadas. A sua conta funciona agora no modo de <strong>Utilizador / Cliente</strong>.
            </p>
            <p style="color:#6b7280;font-size:14px;line-height:1.6;">
              Continua a ter acesso total a todos os seus sites, contas de e-mail, domínios, faturas e cursos na Academia.
            </p>
            <div style="text-align:center;margin:32px 0;">
              <a href="${targetUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">Aceder ao Dashboard do Cliente →</a>
            </div>
          `}
          
          <p style="color:#6b7280;font-size:12px;margin:28px 0 0;text-align:center;border-top:1px solid #e5e7eb;padding-top:16px;">
            Equipa de Segurança &amp; Infraestrutura WEHOSTHERE
          </p>
        </div>
      </div>`,
  });
}

export interface DomainSearchAlertData {
  domain: string;
  sld: string;
  extension: string;
  isAvailable: boolean;
  price?: number;
  searchCount: number;
  ip: string;
  userAgent?: string;
  userEmail?: string;
  userName?: string;
  searchedAt: Date;
}

/**
 * Notificação por e-mail para Administrador quando um visitante pesquisa por um domínio
 */
export async function sendDomainSearchAlertEmail(toEmail: string, data: DomainSearchAlertData) {
  const adminUrl = `${SITE_URL}/admin/domain-search-logs`;
  const formattedDate = new Intl.DateTimeFormat('pt-MZ', {
    dateStyle: 'full',
    timeStyle: 'medium',
    timeZone: 'Africa/Maputo'
  }).format(data.searchedAt);

  const statusColor = data.isAvailable ? '#059669' : '#dc2626';
  const statusBg = data.isAvailable ? '#f9fafb' : '#f9fafb';
  const statusBorder = data.isAvailable ? '#a7f3d0' : '#fecaca';
  const statusText = data.isAvailable ? 'DISPONÍVEL PARA REGISTO' : 'OCUPADO / JÁ REGISTADO';

  const userAgentShort = data.userAgent
    ? data.userAgent.includes('Mobile')
      ? 'Dispositivo Móvel'
      : 'Computador / Desktop'
    : 'Desconhecido';

  const subject = data.isAvailable
    ? `Oportunidade: Pesquisa de Domínio "${data.domain}" [DISPONÍVEL]`
    : `Alerta: Pesquisa de Domínio "${data.domain}" [OCUPADO]`;

  return sendEmail({
    to: toEmail,
    subject,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:620px;margin:0 auto;color:#111;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 4px 20px rgba(0,0,0,0.06);">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:32px 28px;text-align:center;">
          <div style="display:inline-block;background:#f9fafb;backdrop-filter:blur(8px);padding:6px 14px;border-radius:20px;margin-top:6px;">
            <span style="color:#38bdf8;font-size:12px;font-weight:700;letter-spacing:0.5px;text-transform:uppercase;">Alerta de Pesquisa em Tempo Real</span>
          </div>
        </div>

        <div style="padding:32px 28px;background:#ffffff;">
          <h2 style="color:#111827;font-size:20px;font-weight:800;margin:0 0 8px;text-align:center;">
            Alguém acabou de pesquisar um domínio!
          </h2>
          <p style="color:#6b7280;font-size:14px;text-align:center;margin:0 0 24px;">
            Um visitante realizou uma consulta no verificador de domínios da plataforma.
          </p>

          <!-- Status Card -->
          <div style="background:${statusBg};border:2px solid ${statusBorder};border-radius:12px;padding:20px;text-align:center;margin-bottom:24px;">
            <p style="font-size:12px;font-weight:700;color:${statusColor};text-transform:uppercase;letter-spacing:1px;margin:0 0 6px;">
              ${statusText}
            </p>
            <p style="font-family:monospace;font-size:26px;font-weight:900;color:#111827;margin:0 0 8px;letter-spacing:0.5px;">
              ${data.domain}
            </p>
            ${data.price ? `<p style="color:#111827;font-weight:700;font-size:15px;margin:0;">Preço Estimado: ${data.price.toLocaleString('pt-MZ')} MT/ano</p>` : ''}
          </div>

          <!-- Informações Detalhadas -->
          <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin-bottom:24px;">
            <p style="color:#111827;font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin:0 0 14px;">
              Detalhes da Consulta
            </p>
            <table style="width:100%;border-collapse:collapse;font-size:13px;">
              <tr style="border-bottom:1px solid #e5e7eb;">
                <td style="padding:8px 0;color:#6b7280;font-weight:600;">Visitante:</td>
                <td style="padding:8px 0;color:#111827;text-align:right;font-weight:700;">
                  ${data.userEmail ? `${data.userName ? `${data.userName} (` : ''}${data.userEmail}${data.userName ? ')' : ''}` : 'Visitante Anónimo'}
                </td>
              </tr>
              <tr style="border-bottom:1px solid #e5e7eb;">
                <td style="padding:8px 0;color:#6b7280;font-weight:600;">Endereço IP:</td>
                <td style="padding:8px 0;color:#111827;text-align:right;font-family:monospace;">${data.ip || 'Desconhecido'}</td>
              </tr>
              <tr style="border-bottom:1px solid #e5e7eb;">
                <td style="padding:8px 0;color:#6b7280;font-weight:600;">Dispositivo:</td>
                <td style="padding:8px 0;color:#111827;text-align:right;">${userAgentShort}</td>
              </tr>
              <tr style="border-bottom:1px solid #e5e7eb;">
                <td style="padding:8px 0;color:#6b7280;font-weight:600;">Total de Buscas deste Domínio:</td>
                <td style="padding:8px 0;color:#111827;text-align:right;font-weight:700;">
                  <span style="background:#f9fafb;color:#111827;padding:2px 8px;border-radius:6px;">${data.searchCount}x</span>
                </td>
              </tr>
              <tr>
                <td style="padding:8px 0;color:#6b7280;font-weight:600;">Data e Hora:</td>
                <td style="padding:8px 0;color:#111827;text-align:right;">${formattedDate}</td>
              </tr>
            </table>
          </div>

          <!-- Botão de Ação -->
          <div style="text-align:center;margin:32px 0 16px;">
            <a href="${adminUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">
              Abrir Painel de Pesquisas de Domínio →
            </a>
          </div>
        </div>

        <div style="background:#f9fafb;padding:20px 28px;text-align:center;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">
          <p style="margin:0 0 4px;">WEHOSTHERE - Plataforma de Hospedagem Profissional em Moçambique</p>
          <p style="margin:0;">Notificação interna automática gerada pelo sistema de inteligência de domínios.</p>
        </div>
      </div>`,
  });
}

export interface DomainLeadAlertData {
  domain: string;
  userName?: string;
  userEmail?: string;
  userPhone?: string;
  checkoutStatus?: string;
  checkoutOrderId?: string;
  attemptedAt: Date;
}

/**
 * Notificação por e-mail para Administrador quando um cliente avança para checkout com um domínio (Lead Quente)
 */
export async function sendDomainLeadAlertEmail(toEmail: string, data: DomainLeadAlertData) {
  const adminUrl = `${SITE_URL}/admin/domain-search-logs?filter=checkout`;
  const formattedDate = new Intl.DateTimeFormat('pt-MZ', {
    dateStyle: 'full',
    timeStyle: 'medium',
    timeZone: 'Africa/Maputo'
  }).format(data.attemptedAt);

  // Formatação do telefone para WhatsApp (Moçambique +258)
  let whatsappUrl = '';
  if (data.userPhone) {
    const digits = data.userPhone.replace(/\D/g, '');
    const cleanPhone = digits.startsWith('258') ? digits : digits.length === 9 ? `258${digits}` : digits;
    const initialMsg = encodeURIComponent(
      `Olá ${data.userName || ''}! Notámos que iniciou o registo do domínio "${data.domain}" na WEHOSTHERE. Podemos ajudar a concluir a sua ativação?`
    );
    whatsappUrl = `https://wa.me/${cleanPhone}?text=${initialMsg}`;
  }

  const subject = `Lead Quente: Tentativa de Compra do Domínio "${data.domain}"`;

  return sendEmail({
    to: toEmail,
    subject,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:620px;margin:0 auto;color:#111;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 4px 20px rgba(0,0,0,0.06);">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="background:#ffffff;border-bottom:1px solid #e5e7eb;padding:28px;text-align:center;">
          <div style="display:inline-block;background:rgba(255,255,255,0.18);backdrop-filter:blur(8px);padding:6px 16px;border-radius:20px;margin-top:6px;">
            <span style="color:#111827;font-size:12px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;">NOVO LEAD QUENTE - TENTATIVA DE COMPRA</span>
          </div>
        </div>

        <div style="padding:32px 28px;background:#ffffff;">
          <h2 style="color:#111827;font-size:22px;font-weight:800;margin:0 0 8px;text-align:center;">
            Um cliente avançou para o checkout!
          </h2>
          <p style="color:#6b7280;font-size:14px;text-align:center;margin:0 0 24px;">
            O cliente preencheu os dados de contacto e iniciou o processo de checkout para registar o domínio abaixo.
          </p>

          <!-- Card do Domínio -->
          <div style="background:#f9fafb;border:2px solid #e5e7eb;border-radius:12px;padding:20px;text-align:center;margin-bottom:24px;">
            <p style="font-size:11px;font-weight:800;color:#111827;text-transform:uppercase;letter-spacing:1px;margin:0 0 6px;">
              Domínio Solicitado
            </p>
            <p style="font-family:monospace;font-size:26px;font-weight:900;color:#111827;margin:0 0 6px;letter-spacing:0.5px;">
              ${data.domain}
            </p>
            ${data.checkoutOrderId ? `<p style="font-size:12px;color:#6b7280;margin:0;">Ref. Pagamento: <strong style="color:#111827;">${data.checkoutOrderId}</strong></p>` : ''}
          </div>

          <!-- Informações de Contacto do Lead -->
          <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin-bottom:24px;">
            <p style="color:#111827;font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin:0 0 14px;">
              Dados de Contacto do Cliente
            </p>
            <table style="width:100%;border-collapse:collapse;font-size:14px;">
              <tr style="border-bottom:1px solid #e5e7eb;">
                <td style="padding:10px 0;color:#6b7280;font-weight:600;">Nome Completo:</td>
                <td style="padding:10px 0;color:#111827;text-align:right;font-weight:700;">
                  ${data.userName || '<span style="color:#6b7280;font-weight:normal;">Não informado</span>'}
                </td>
              </tr>
              <tr style="border-bottom:1px solid #e5e7eb;">
                <td style="padding:10px 0;color:#6b7280;font-weight:600;">Telefone / Celular:</td>
                <td style="padding:10px 0;color:#111827;text-align:right;font-weight:700;">
                  ${data.userPhone ? `<a href="tel:${data.userPhone}" style="color:#111827;text-decoration:none;">${data.userPhone}</a>` : '<span style="color:#6b7280;font-weight:normal;">Não informado</span>'}
                </td>
              </tr>
              <tr style="border-bottom:1px solid #e5e7eb;">
                <td style="padding:10px 0;color:#6b7280;font-weight:600;">E-mail:</td>
                <td style="padding:10px 0;color:#111827;text-align:right;font-weight:700;">
                  ${data.userEmail ? `<a href="mailto:${data.userEmail}" style="color:#111827;text-decoration:none;">${data.userEmail}</a>` : '<span style="color:#6b7280;font-weight:normal;">Não informado</span>'}
                </td>
              </tr>
              <tr style="border-bottom:1px solid #e5e7eb;">
                <td style="padding:10px 0;color:#6b7280;font-weight:600;">Status do Checkout:</td>
                <td style="padding:10px 0;color:#111827;text-align:right;">
                  <span style="background:#f9fafb;color:#92400e;font-weight:700;font-size:12px;padding:3px 10px;border-radius:6px;text-transform:uppercase;">
                    ${data.checkoutStatus || 'Pendente'}
                  </span>
                </td>
              </tr>
              <tr>
                <td style="padding:10px 0;color:#6b7280;font-weight:600;">Data e Hora:</td>
                <td style="padding:10px 0;color:#111827;text-align:right;">${formattedDate}</td>
              </tr>
            </table>
          </div>

          <!-- Ações Rápidas de Fechamento -->
          <div style="margin:24px 0 16px;text-align:center;">
            ${whatsappUrl ? `
              <a href="${whatsappUrl}" target="_blank" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">
                Falar com Cliente no WhatsApp →
              </a>
            ` : ''}
            <a href="${adminUrl}" style="display:block;width:100%;padding:14px 24px;background:#ffffff;color:#0a0a0a;border:1px solid #d1d5db;border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;">
              Ver no Painel de Leads →
            </a>
          </div>
        </div>

        <div style="background:#f9fafb;padding:20px 28px;text-align:center;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">
          <p style="margin:0 0 4px;">WEHOSTHERE - Gestão Inteligente de Vendas e Leads</p>
          <p style="margin:0;">Notificação gerada automaticamente para recuperação de carrinho e leads quentes.</p>
        </div>
      </div>
    `,
  });
}

export interface SiteQuoteAlertData {
  projectName: string;
  projectType: string;
  basePrice: number;
  domain?: string;
  userName?: string;
  userEmail?: string;
  userPhone?: string;
  channel: 'whatsapp_quote' | 'checkout_started' | 'checkout_completed';
  createdAt: Date;
}

/**
 * Notificação por e-mail para Administrador quando um cliente solicita cotação ou inicia compra de desenvolvimento de site (Lead de Alto Valor)
 */
export async function sendSiteQuoteAlertEmail(toEmail: string, data: SiteQuoteAlertData) {
  const adminUrl = `${SITE_URL}/admin/site-quotes`;
  const formattedDate = new Intl.DateTimeFormat('pt-MZ', {
    dateStyle: 'full',
    timeStyle: 'medium',
    timeZone: 'Africa/Maputo',
  }).format(data.createdAt);

  const priceFormatted = data.basePrice >= 100000 ? 'Sob orçamento' : `${data.basePrice.toLocaleString('pt-MZ')} MT`;
  const channelLabel =
    data.channel === 'checkout_completed'
      ? 'Pagamento Confirmado no Checkout'
      : data.channel === 'checkout_started'
      ? 'Iniciou Checkout de Criação de Site'
      : 'Solicitou Cotação pelo WhatsApp';

  let whatsappUrl = '';
  if (data.userPhone) {
    const digits = data.userPhone.replace(/\D/g, '');
    const cleanPhone = digits.startsWith('258') ? digits : digits.length === 9 ? `258${digits}` : digits;
    const initialMsg = encodeURIComponent(
      `Olá ${data.userName || ''}! Recebemos a sua solicitação de cotação para o projeto "${data.projectName}" na WEHOSTHERE. Podemos alinhar os detalhes e o cronograma do desenvolvimento?`
    );
    whatsappUrl = `https://wa.me/${cleanPhone}?text=${initialMsg}`;
  }

  const subject = `Novo Lead de Criação de Site: ${data.projectName} (${priceFormatted})`;

  return sendEmail({
    to: toEmail,
    subject,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:620px;margin:0 auto;color:#111;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 4px 20px rgba(0,0,0,0.06);">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:32px 28px;text-align:center;">
          <div style="display:inline-block;background:#f9fafb;backdrop-filter:blur(8px);padding:6px 16px;border-radius:20px;margin-top:6px;">
            <span style="color:#111827;font-size:12px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;">NOVO LEAD DE CRIAÇÃO DE SITE</span>
          </div>
        </div>

        <div style="padding:32px 28px;background:#ffffff;">
          <h2 style="color:#111827;font-size:22px;font-weight:800;margin:0 0 8px;text-align:center;">
            Interesse em Projeto de Alto Valor!
          </h2>
          <p style="color:#6b7280;font-size:14px;text-align:center;margin:0 0 24px;">
            Um potencial cliente acabou de solicitar cotação ou avançar para contratação de desenvolvimento de website.
          </p>

          <!-- Card do Projeto -->
          <div style="background:#f9fafb;border:2px solid #e5e7eb;border-radius:12px;padding:20px;text-align:center;margin-bottom:24px;">
            <p style="font-size:11px;font-weight:800;color:#111827;text-transform:uppercase;letter-spacing:1px;margin:0 0 6px;">
              Tipo de Projeto
            </p>
            <p style="font-size:24px;font-weight:900;color:#1e1b4b;margin:0 0 6px;">
              ${data.projectName}
            </p>
            <p style="font-size:18px;font-weight:800;color:#111827;margin:0 0 6px;">
              Investimento Estimado: ${priceFormatted}
            </p>
            ${data.domain ? `<p style="font-size:13px;color:#111827;margin:0;font-family:monospace;font-weight:bold;">Domínio Atrelado: ${data.domain}</p>` : ''}
          </div>

          <!-- Informações de Contacto do Lead -->
          <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin-bottom:24px;">
            <h3 style="color:#374151;font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:0.8px;margin:0 0 14px;border-bottom:1px solid #e5e7eb;padding-bottom:8px;">
              Detalhes do Lead
            </h3>
            <table style="width:100%;border-collapse:collapse;font-size:14px;">
              <tr>
                <td style="padding:7px 0;color:#6b7280;width:120px;">Cliente:</td>
                <td style="padding:7px 0;font-weight:700;color:#111827;">${data.userName || '<em style="color:#6b7280;font-weight:normal;">Não informado (visitante anónimo)</em>'}</td>
              </tr>
              ${data.userEmail ? `
              <tr>
                <td style="padding:7px 0;color:#6b7280;">E-mail:</td>
                <td style="padding:7px 0;font-weight:600;color:#111827;font-family:monospace;"><a href="mailto:${data.userEmail}" style="color:#111827;text-decoration:none;">${data.userEmail}</a></td>
              </tr>` : ''}
              ${data.userPhone ? `
              <tr>
                <td style="padding:7px 0;color:#6b7280;">WhatsApp / Tel:</td>
                <td style="padding:7px 0;font-weight:700;color:#111827;font-family:monospace;"><a href="tel:${data.userPhone}" style="color:#111827;text-decoration:none;">${data.userPhone}</a></td>
              </tr>` : ''}
              <tr>
                <td style="padding:7px 0;color:#6b7280;">Canal de Origem:</td>
                <td style="padding:7px 0;font-weight:700;color:#111827;">${channelLabel}</td>
              </tr>
              <tr>
                <td style="padding:7px 0;color:#6b7280;">Data & Hora:</td>
                <td style="padding:7px 0;color:#6b7280;font-size:12px;">${formattedDate}</td>
              </tr>
            </table>
          </div>

          <!-- Ações Rápidas -->
          <div style="margin:24px 0 16px;text-align:center;">
            ${whatsappUrl ? `
              <a href="${whatsappUrl}" target="_blank" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">
                Falar com o Lead no WhatsApp →
              </a>
            ` : ''}
            <a href="${adminUrl}" style="display:block;width:100%;padding:14px 24px;background:#ffffff;color:#0a0a0a;border:1px solid #d1d5db;border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;">
              Ver no Painel de Cotações →
            </a>
          </div>
        </div>

        <div style="background:#f9fafb;padding:20px 28px;text-align:center;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">
          <p style="margin:0 0 4px;">WEHOSTHERE - Gestão Inteligente de Projetos e Vendas</p>
          <p style="margin:0;">Alerta gerado automaticamente ao cotar desenvolvimento de site.</p>
        </div>
      </div>
    `,
  });
}

export interface AnalyticsMilestoneEmailData {
  type: 'page_views' | 'unique_visitors';
  milestone: number;
  totalPageViews: number;
  totalUniqueVisitors: number;
  topPages?: Array<{ page: string; count: number }>;
}

/**
 * Envia um e-mail comemorativo automático ao Admin quando o site atinge um novo marco
 * de +100 visualizações ou +10 visitantes únicos.
 */
export async function sendAnalyticsMilestoneEmail(data: AnalyticsMilestoneEmailData) {
  const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL || 'info@wehosthere.com';
  const adminUrl = `${SITE_URL}/admin`;

  const isViews = data.type === 'page_views';
  const formattedMilestone = new Intl.NumberFormat('pt-MZ').format(data.milestone);
  const formattedTotalViews = new Intl.NumberFormat('pt-MZ').format(data.totalPageViews);
  const formattedUniqueVisitors = new Intl.NumberFormat('pt-MZ').format(data.totalUniqueVisitors);

  const title = isViews
    ? `Marco de ${formattedMilestone} Visualizações Atingido`
    : `Marco de ${formattedMilestone} Visitantes Únicos`;

  const subtitle = isViews
    ? `O seu site WEHOSTHERE ultrapassou a marca de <strong style="color:#111827;">${formattedMilestone} páginas vistas</strong> (+100 visualizações).`
    : `O seu site registou <strong style="color:#111827;">${formattedMilestone} visitantes únicos</strong> (+100 novos utilizadores).`;

  const topPagesRows = (data.topPages || []).slice(0, 4).map((p, idx) => `
    <tr style="border-bottom:1px solid #e5e7eb;">
      <td style="padding:10px 8px;color:#6b7280;font-weight:700;width:32px;font-size:12px;">0${idx + 1}</td>
      <td style="padding:10px 8px;color:#111827;font-family:'SFMono-Regular',Consolas,monospace;font-size:12px;font-weight:600;">${p.page}</td>
      <td style="padding:10px 8px;color:#111827;text-align:right;font-weight:700;font-size:12px;">${new Intl.NumberFormat('pt-MZ').format(p.count)} vistas</td>
    </tr>
  `).join('');

  return sendEmail({
    to: adminEmail,
    subject: isViews
      ? `[WEHOSTHERE Analytics] Novo Marco: ${formattedMilestone} Visualizações`
      : `[WEHOSTHERE Analytics] Novo Marco: ${formattedMilestone} Visitantes Únicos`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111827;border-radius:16px;overflow:hidden;box-shadow:0 12px 36px rgba(15,23,42,0.08);border:1px solid #e5e7eb;background:#ffffff;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:36px 28px;text-align:center;color:#111827;">
          <div style="display:inline-block;padding:5px 14px;background:#f9fafb;border:1px solid rgba(15,23,42,0.12);border-radius:999px;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;margin-bottom:14px;color:#111827;">
            ${isViews ? 'Marco de Visualizações • +100' : 'Marco de Audiência • +100'}
          </div>
          <h1 style="margin:0 0 8px;font-size:24px;font-weight:800;letter-spacing:-0.4px;color:#111827;">
            ${title}
          </h1>
          <p style="margin:0;font-size:14px;color:#374151;line-height:1.55;">
            ${subtitle}
          </p>
        </div>

        <div style="padding:30px 28px;">
          <div style="background:#f9fafb;border-radius:14px;padding:24px;text-align:center;border:1px solid #e5e7eb;margin-bottom:20px;">
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.4px;color:#6b7280;font-weight:700;margin-bottom:8px;">
              ${isViews ? 'Total de Páginas Vistas' : 'Total de Visitantes Únicos'}
            </div>
            <div style="font-size:44px;font-weight:900;color:#111827;line-height:1;margin-bottom:10px;letter-spacing:-1px;">
              ${formattedMilestone}
            </div>
            <div style="display:inline-block;background:${isViews ? '#f9fafb' : '#f9fafb'};color:${isViews ? '#4338ca' : '#047857'};border:1px solid ${isViews ? '#c7d2fe' : '#a7f3d0'};font-size:12px;font-weight:600;padding:4px 12px;border-radius:999px;">
              ${isViews ? '+100 páginas vistas acumuladas' : '+100 novos utilizadores distintos'}
            </div>
          </div>

          <table style="width:100%;border-collapse:separate;border-spacing:0;margin-bottom:24px;">
            <tr>
              <td style="width:50%;padding:14px;background:#ffffff;border-radius:12px 0 0 12px;border:1px solid #e5e7eb;border-right:none;text-align:center;">
                <div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:0.6px;font-weight:700;">Visualizações Totais</div>
                <div style="font-size:20px;font-weight:800;color:#111827;margin-top:4px;">${formattedTotalViews}</div>
              </td>
              <td style="width:50%;padding:14px;background:#ffffff;border-radius:0 12px 12px 0;border:1px solid #e5e7eb;text-align:center;">
                <div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:0.6px;font-weight:700;">Visitantes Únicos</div>
                <div style="font-size:20px;font-weight:800;color:#111827;margin-top:4px;">${formattedUniqueVisitors}</div>
              </td>
            </tr>
          </table>

          ${topPagesRows ? `
            <div style="margin-bottom:26px;">
              <h3 style="margin:0 0 10px;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#6b7280;font-weight:700;">
                Páginas Mais Acedidas
              </h3>
              <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;border-radius:10px;">
                ${topPagesRows}
              </table>
            </div>
          ` : ''}

          <div style="text-align:center;padding:8px 0 4px;">
            <a href="${adminUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">
              Abrir Painel de Visitantes &rarr;
            </a>
          </div>
        </div>

        <div style="background:#f9fafb;padding:18px 28px;text-align:center;border-top:1px solid #e5e7eb;font-size:11px;color:#6b7280;line-height:1.5;">
          <p style="margin:0 0 3px;font-weight:600;color:#6b7280;">WEHOSTHERE - Monitoramento de Tráfego &amp; Audiência</p>
          <p style="margin:0;">Notificação automática gerada a cada marco de +100 visualizações e +100 visitantes únicos.</p>
        </div>
      </div>
    `,
  });
}

// --------------------------------------
// Revista "Codando Histórias" - Story Broadcast
// --------------------------------------

export interface StoryBroadcastOptions {
  toEmail: string;
  recipientName?: string;
  storyTitle: string;
  storySlug: string;
  storyExcerpt: string;
  authorName: string;
  coverImageUrl?: string;
  /** Category label e.g. "Empreendedorismo" */
  category?: string;
  /** Reading time e.g. "5 min" */
  readTime?: string;
  /** Unsubscribe link (required for newsletter subscribers) */
  unsubscribeUrl?: string;
}

/**
 * Envia o e-mail de nova história publicada na Revista "Codando Histórias"
 * para utilizadores da plataforma e subscritores da newsletter.
 */
export async function sendStoryBroadcastEmail(opts: StoryBroadcastOptions): Promise<{ success: boolean; error?: string }> {
  const storyUrl = `${SITE_URL}/revista/${opts.storySlug}`;
  const recipientLabel = opts.recipientName?.trim() || 'Leitor(a)';
  const categoryTag = opts.category ? opts.category.toUpperCase() : 'CODANDO HISTÓRIAS';
  const readTimeLabel = opts.readTime ? `${opts.readTime} de leitura` : '';

  const coverBlock = opts.coverImageUrl
    ? `<img src="${opts.coverImageUrl}" alt="${opts.storyTitle}" style="width:100%;height:220px;object-fit:cover;display:block;border-radius:12px 12px 0 0;" />`
    : `<div style="width:100%;height:180px;background:#f9fafb;border-radius:12px 12px 0 0;display:flex;align-items:center;justify-content:center;">
        <span style="font-size:48px;"></span>
       </div>`;

  const unsubscribeBlock = opts.unsubscribeUrl
    ? `<p style="color:#6b7280;font-size:11px;margin:12px 0 0;text-align:center;">
        Recebe este email porque subscreveu à newsletter ou criou uma conta na WEHOSTHERE.&nbsp;
        <a href="${opts.unsubscribeUrl}" style="color:#6b7280;text-decoration:underline;">Cancelar subscrição</a>
       </p>`
    : '';

  return sendEmail({
    to: opts.toEmail,
    subject: `Nova história: ${opts.storyTitle} | Codando Histórias`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;background:#ffffff;">

        <!-- Header -->
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:28px 32px 20px;border-radius:16px 16px 0 0;text-align:center;">
          <div style="display:inline-block;background:#f9fafb;border:1px solid rgba(15,23,42,0.12);padding:5px 14px;border-radius:20px;">
            <span style="color:#a5b4fc;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">Codando Histórias · Nova Publicação</span>
          </div>
        </div>

        <!-- Cover / story card -->
        <div style="background:#f9fafb;border-left:1px solid #e5e7eb;border-right:1px solid #e5e7eb;padding:24px 28px;">

          <!-- Category + read time pill -->
          <div style="margin-bottom:16px;display:flex;gap:8px;flex-wrap:wrap;">
            <span style="background:#f9fafb;color:#111827;font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;padding:4px 12px;border-radius:20px;">${categoryTag}</span>
            ${readTimeLabel ? `<span style="background:#f9fafb;color:#6b7280;font-size:11px;font-weight:600;padding:4px 12px;border-radius:20px;">⏱ ${readTimeLabel}</span>` : ''}
          </div>

          <!-- Cover image (if available) -->
          <div style="border-radius:12px;overflow:hidden;margin-bottom:20px;">${coverBlock}</div>

          <!-- Greeting -->
          <p style="color:#4b5563;font-size:14px;margin:0 0 8px;">Olá, <strong>${recipientLabel}</strong>!</p>
          <p style="color:#4b5563;font-size:14px;line-height:1.6;margin:0 0 20px;">
            Uma nova história foi publicada na <strong>Revista Codando Histórias</strong> - leituras sobre tech, empreendedorismo e inovação em Moçambique.
          </p>

          <!-- Story card -->
          <div style="background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;margin-bottom:24px;box-shadow:0 2px 8px rgba(0,0,0,0.06);">
            <div style="padding:24px 22px;">
              <h2 style="color:#111827;font-size:20px;font-weight:800;margin:0 0 10px;line-height:1.3;">${opts.storyTitle}</h2>
              <p style="color:#6b7280;font-size:13px;margin:0 0 6px;">Por <strong style="color:#374151;">${opts.authorName}</strong></p>
              <p style="color:#4b5563;font-size:14px;line-height:1.7;margin:14px 0 20px;">${opts.storyExcerpt.length > 220 ? opts.storyExcerpt.slice(0, 220) + '…' : opts.storyExcerpt}</p>
              <div style="text-align:center;">
                <a href="${storyUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">
                  Ler história completa →
                </a>
              </div>
            </div>
          </div>

          <!-- CTA secondary -->
          <div style="text-align:center;margin-bottom:8px;">
            <a href="${SITE_URL}/revista" style="color:#111827;font-size:13px;font-weight:600;text-decoration:none;">
              Ver todas as histórias na revista
            </a>
          </div>
        </div>

        <!-- Footer -->
        <div style="background:#f9fafb;padding:18px 28px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;border-top:none;text-align:center;">
          <p style="color:#6b7280;font-size:12px;margin:0 0 4px;">
            WEHOSTHERE · Plataforma de Hospedagem Profissional em Moçambique
          </p>
          ${unsubscribeBlock}
        </div>

      </div>`,
  });
}

// --------------------------------------
// Felicitações de Aniversário (Birthday Greetings)
// --------------------------------------

export interface BirthdayEmailOptions {
  toEmail: string;
  userName: string;
  customMessage?: string;
  specialGiftText?: string;
}

/**
 * Envia o e-mail de felicitações de aniversário personalizado
 * com a imagem comemorativa oficial da WEHOSTHERE.
 */
export async function sendBirthdayEmail(opts: BirthdayEmailOptions): Promise<{ success: boolean; error?: string }> {
  const firstName = (opts.userName || 'Cliente').trim().split(' ')[0] || 'Cliente';
  const fullName = (opts.userName || 'Cliente').trim();
  const dashboardUrl = `${SITE_URL}/dashboard`;
  // Imagem oficial de felicitações localizada em public/wehosthere-aniversario.png
  const birthdayImageUrl = `${SITE_URL}/wehosthere-aniversario.png`;

  return sendEmail({
    to: opts.toEmail,
    subject: `Parabéns pelo seu Aniversário, ${firstName}! | WEHOSTHERE`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:620px;margin:0 auto;color:#111827;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 8px 30px rgba(0,0,0,0.08);">

        <!-- Header Festivo com Gradiente Dourado / Roxo / Azul -->
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:36px 28px 28px;text-align:center;">
          <div style="display:inline-block;background:#f9fafb;backdrop-filter:blur(10px);border:1px solid rgba(15,23,42,0.12);padding:6px 18px;border-radius:30px;">
            <span style="color:#111827;font-size:12px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;">DIA ESPECIAL · FELIZ ANIVERSÁRIO! </span>
          </div>
        </div>

        <!-- Corpo Principal -->
        <div style="padding:32px 28px;background:#ffffff;">

          <h1 style="color:#111827;font-size:24px;font-weight:900;margin:0 0 12px;text-align:center;line-height:1.3;">
            Parabéns, ${fullName}! </h1>

          <p style="color:#4b5563;font-size:15px;line-height:1.7;margin:0 0 20px;text-align:center;">
            Hoje é o seu dia! Em nome de toda a equipa e da família <strong>WEHOSTHERE</strong>, queremos desejar-lhe um <strong>Feliz Aniversário</strong> repleto de saúde, alegria, grandes realizações e muito sucesso em todos os seus projetos digitais e pessoais.
          </p>

          <!-- Imagem Oficial de Felicitações (Wehosthere Felicitacoes de Aniversário.png) -->
          <div style="text-align:center;margin:24px 0 28px;border-radius:16px;overflow:hidden;box-shadow:0 6px 20px rgba(0,0,0,0.1);border:1px solid #e5e7eb;">
            <img 
              src="${birthdayImageUrl}" 
              alt="Wehosthere Felicitações de Aniversário" 
              style="width:100%;max-width:564px;height:auto;display:block;margin:0 auto;" 
            />
          </div>

          <!-- Mensagem Personalizada / Destaque -->
          <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:14px;padding:20px 22px;margin-bottom:28px;">
            <p style="margin:0 0 8px;font-weight:800;color:#6b21a8;font-size:14px;text-transform:uppercase;letter-spacing:0.5px;">
              Uma mensagem especial para si:
            </p>
            <p style="margin:0;color:#4b5563;font-size:14px;line-height:1.7;">
              ${opts.customMessage || 'É uma honra e um privilégio tê-lo(a) connosco na nossa plataforma. Que este novo ano de vida traga horizontes ainda maiores, prosperidade e novos marcos conquistados! Conte sempre connosco para apoiar a sua jornada.'}
            </p>
          </div>

          <!-- Botão de Ação -->
          <div style="text-align:center;margin:32px 0 16px;">
            <a 
              href="${dashboardUrl}" 
              style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);"
            >
              Aceder ao meu Painel WEHOSTHERE →
            </a>
          </div>

        </div>

        <!-- Rodapé Corporativo -->
        <div style="background:#f9fafb;padding:22px 28px;border-top:1px solid #e5e7eb;text-align:center;">
          <p style="color:#111827;font-weight:700;font-size:13px;margin:0 0 4px;">
            Equipa WEHOSTHERE - Moçambique
          </p>
          <p style="color:#6b7280;font-size:12px;margin:0 0 12px;">
            A apoiar a sua presença digital e os seus projetos todos os dias do ano.
          </p>
          <p style="color:#cbd5e1;font-size:11px;margin:0;">
            info@wehosthere.com &bull; +258 84 787 7405 &bull; www.wehosthere.com
          </p>
        </div>

      </div>`,
  });
}

export type SeasonalGreetingOccasion = 'family-day' | 'new-years-eve' | 'new-year';

export interface SeasonalGreetingEmailOptions {
  toEmail: string;
  userName: string;
  occasion: SeasonalGreetingOccasion;
  year: number;
  customMessage?: string;
}

/**
 * Envia e-mail automático de felicitações sazonais:
 * - 25 de Dezembro (Dia da Família)
 * - 31 de Dezembro (Véspera de Ano Novo)
 * - 01 de Janeiro (Dia de Ano Novo)
 */
export async function sendSeasonalGreetingEmail(
  opts: SeasonalGreetingEmailOptions
): Promise<{ success: boolean; error?: string }> {
  const firstName = (opts.userName || 'Cliente').trim().split(' ')[0] || 'Cliente';
  const fullName = (opts.userName || 'Cliente').trim();
  const dashboardUrl = `${SITE_URL}/dashboard`;

  const templates: Record<
    SeasonalGreetingOccasion,
    {
      badge: string;
      subject: string;
      heading: string;
      intro: string;
      highlightTitle: string;
      highlightBody: string;
    }
  > = {
    'family-day': {
      badge: '25 DE DEZEMBRO · DIA DA FAMÍLIA',
      subject: `Feliz Dia da Família, ${firstName}! 🎄 | WEHOSTHERE`,
      heading: `Feliz Dia da Família, ${fullName}! 🎄✨`,
      intro:
        'Neste <strong>25 de Dezembro, Dia da Família</strong>, toda a equipa da <strong>WEHOSTHERE</strong> deseja-lhe momentos de muita paz, união, saúde e alegria junto das pessoas que mais ama.',
      highlightTitle: 'Obrigado por fazer parte da nossa família:',
      highlightBody:
        'É um privilégio caminhar ao seu lado durante todo o ano. Que esta quadra festiva renove as suas energias para grandes conquistas pessoais e digitais!',
    },
    'new-years-eve': {
      badge: `31 DE DEZEMBRO · FIM DE ANO ${opts.year}`,
      subject: `Boas Entradas e Feliz Virada de Ano, ${firstName}! 🎆 | WEHOSTHERE`,
      heading: `Feliz Virada de Ano, ${fullName}! 🎆✨`,
      intro:
        `Chegámos ao último dia de <strong>${opts.year}</strong>! A equipa da <strong>WEHOSTHERE</strong> agradece a sua confiança ao longo deste ano e deseja-lhe uma passagem de ano memorável, segura e cheia de esperança.`,
      highlightTitle: `Prontos para um ${opts.year + 1} extraordinário:`,
      highlightBody:
        'Que o novo ciclo traga novos projetos, crescimento contínuo e muitas vitórias. Conte sempre com a nossa infraestrutura e suporte ao seu dispor!',
    },
    'new-year': {
      badge: `01 DE JANEIRO · FELIZ ANO NOVO ${opts.year}`,
      subject: `Feliz Ano Novo ${opts.year}, ${firstName}! 🎉 | WEHOSTHERE`,
      heading: `Feliz Ano Novo, ${fullName}! 🎉✨`,
      intro:
        `Bem-vindo a <strong>${opts.year}</strong>! Em nome de toda a família <strong>WEHOSTHERE</strong>, desejamos-lhe um Ano Novo repleto de saúde, prosperidade, inovação e sucesso em cada meta traçada.`,
      highlightTitle: `Os nossos votos para ${opts.year}:`,
      highlightBody:
        'Que este novo ano seja marcado por grandes realizações e novos horizontes para si e para o seu negócio. Estamos juntos para impulsionar a sua presença digital!',
    },
  };

  const tpl = templates[opts.occasion];

  return sendEmail({
    to: opts.toEmail,
    subject: tpl.subject,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:620px;margin:0 auto;color:#111827;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 8px 30px rgba(0,0,0,0.08);">

        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:34px 28px 26px;text-align:center;">
          <div style="display:inline-block;background:#f9fafb;backdrop-filter:blur(10px);border:1px solid rgba(15,23,42,0.12);padding:6px 18px;border-radius:30px;">
            <span style="color:#111827;font-size:12px;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;">${tpl.badge}</span>
          </div>
        </div>

        <div style="padding:32px 28px;background:#ffffff;">
          <h1 style="color:#111827;font-size:24px;font-weight:900;margin:0 0 14px;text-align:center;line-height:1.3;">
            ${tpl.heading}
          </h1>

          <p style="color:#4b5563;font-size:15px;line-height:1.7;margin:0 0 24px;text-align:center;">
            ${tpl.intro}
          </p>

          <div style="background:#f8fafc;border:1px solid #dbeafe;border-radius:14px;padding:20px 22px;margin-bottom:28px;">
            <p style="margin:0 0 8px;font-weight:800;color:#1d4ed8;font-size:14px;text-transform:uppercase;letter-spacing:0.5px;">
              ${tpl.highlightTitle}
            </p>
            <p style="margin:0;color:#334155;font-size:14px;line-height:1.7;">
              ${opts.customMessage || tpl.highlightBody}
            </p>
          </div>

          <div style="text-align:center;margin:28px 0 14px;">
            <a 
              href="${dashboardUrl}" 
              style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(59,130,246,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);"
            >
              Aceder ao meu Painel WEHOSTHERE →
            </a>
          </div>
        </div>

        <div style="background:#f9fafb;padding:22px 28px;border-top:1px solid #e5e7eb;text-align:center;">
          <p style="color:#111827;font-weight:700;font-size:13px;margin:0 0 4px;">
            Equipa WEHOSTHERE - Moçambique
          </p>
          <p style="color:#6b7280;font-size:12px;margin:0 0 12px;">
            A apoiar a sua presença digital e os seus projetos todos os dias do ano.
          </p>
          <p style="color:#cbd5e1;font-size:11px;margin:0;">
            info@wehosthere.com &bull; +258 84 787 7405 &bull; www.wehosthere.com
          </p>
        </div>

      </div>`,
  });
}

// --------------------------------------
// Revista "Codando Histórias" - Submissões da Comunidade
// --------------------------------------

export interface StorySubmissionNotificationOpts {
  toEmail: string;
  authorName: string;
  storyTitle: string;
  category: string;
  storySlug: string;
}

/**
 * Envia e-mail de confirmação ao autor que submeteu uma história para a revista.
 */
export async function sendStorySubmissionReceivedEmail(opts: StorySubmissionNotificationOpts): Promise<{ success: boolean; error?: string }> {
  return sendEmail({
    to: opts.toEmail,
    subject: `Recebemos a tua história: "${opts.storyTitle}" | Revista Codando Histórias`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111827;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:28px 32px;text-align:center;">
          <h2 style="color:#111827;margin:0;font-size:22px;font-weight:800;letter-spacing:-0.02em;">Codando Histórias</h2>
          <p style="color:#E0AAFF;margin:6px 0 0;font-size:13px;font-weight:600;">Revista Digital WEHOSTHERE</p>
        </div>
        <div style="padding:32px 28px;">
          <p style="font-size:16px;line-height:1.6;margin:0 0 16px;">
            Olá, <strong>${opts.authorName}</strong>! </p>
          <p style="font-size:14px;color:#374151;line-height:1.6;margin:0 0 20px;">
            A tua história <strong>"${opts.storyTitle}"</strong> foi submetida com sucesso para análise editorial da nossa equipa.
          </p>
          <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:18px;margin-bottom:24px;">
            <p style="font-size:13px;color:#111827;font-weight:700;margin:0 0 6px;">O que acontece a seguir?</p>
            <ul style="margin:0;padding-left:18px;font-size:13px;color:#4b5563;line-height:1.6;">
              <li>A nossa equipa editorial irá rever a formatação e conteúdo.</li>
              <li>Podemos fazer pequenos ajustes de revisão ortográfica para manter o padrão da revista.</li>
              <li>Assim que for aprovada e publicada, receberás um e-mail com o link ao vivo para partilhares com a comunidade.</li>
            </ul>
          </div>
          <p style="font-size:13px;color:#6b7280;margin:0;">
            Obrigado por enriqueceres o ecossistema tech de Moçambique com a tua jornada!
          </p>
        </div>
        <div style="background:#f9fafb;padding:18px 28px;border-top:1px solid #e5e7eb;text-align:center;">
          <p style="color:#6b7280;font-size:12px;margin:0;">
            WEHOSTHERE &bull; Codando Histórias &bull; <a href="${SITE_URL}/revista" style="color:#111827;text-decoration:none;font-weight:600;">wehosthere.com/revista</a>
          </p>
        </div>
      </div>`,
  });
}

/**
 * Alerta o Administrador da WEHOSTHERE sobre uma nova submissão da comunidade.
 */
export async function sendAdminNewSubmissionEmail(opts: {
  authorName: string;
  authorEmail: string;
  storyTitle: string;
  category: string;
  storyId: string;
}): Promise<{ success: boolean; error?: string }> {
  const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL || 'info@wehosthere.com';
  const adminReviewUrl = `${SITE_URL}/admin/revista/editar/${opts.storyId}`;

  return sendEmail({
    to: adminEmail,
    subject: `[Revista] Nova história submetida: "${opts.storyTitle}" por ${opts.authorName}`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111827;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="background:#ffffff;padding:24px 32px;text-align:center;border-bottom:1px solid #e5e7eb;">
          <h2 style="color:#111827;margin:0;font-size:20px;font-weight:800;">Nova Submissão na Revista</h2>
          <p style="color:#6b7280;margin:4px 0 0;font-size:13px;">Codando Histórias &bull; Painel de Moderação</p>
        </div>
        <div style="padding:28px;">
          <p style="font-size:14px;color:#374151;line-height:1.6;margin:0 0 16px;">
            Um novo artigo foi submetido pela comunidade e aguarda aprovação:
          </p>
          <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:16px;margin-bottom:24px;">
            <p style="margin:0 0 8px;font-size:14px;"><strong>Título:</strong> ${opts.storyTitle}</p>
            <p style="margin:0 0 8px;font-size:13px;"><strong>Autor:</strong> ${opts.authorName} (${opts.authorEmail})</p>
            <p style="margin:0;font-size:13px;"><strong>Categoria:</strong> ${opts.category}</p>
          </div>
          <div style="text-align:center;">
            <a href="${adminReviewUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">
              Rever & Aprovar no Painel →
            </a>
          </div>
        </div>
      </div>`,
  });
}

/**
 * Envia e-mail de parabéns ao autor quando a sua história é APROVADA e PUBLICADA.
 */
export async function sendStoryApprovedEmail(opts: {
  toEmail: string;
  authorName: string;
  storyTitle: string;
  storySlug: string;
}): Promise<{ success: boolean; error?: string }> {
  const storyUrl = `${SITE_URL}/revista/${opts.storySlug}`;

  return sendEmail({
    to: opts.toEmail,
    subject: `Parabéns! A tua história foi publicada: "${opts.storyTitle}" | Codando Histórias`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111827;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:28px 32px;text-align:center;">
                    <h2 style="color:#111827;margin:8px 0 0;font-size:22px;font-weight:800;">A tua história está no ar!</h2>
          <p style="color:#374151;margin:4px 0 0;font-size:13px;">Revista Codando Histórias &bull; WEHOSTHERE</p>
        </div>
        <div style="padding:32px 28px;text-align:center;">
          <p style="font-size:16px;line-height:1.6;margin:0 0 16px;">
            Olá, <strong>${opts.authorName}</strong>! Temos excelentes notícias.
          </p>
          <p style="font-size:14px;color:#374151;line-height:1.6;margin:0 0 24px;">
            A tua história <strong>"${opts.storyTitle}"</strong> foi aprovada pela equipa editorial e já está publicada e visível para toda a comunidade.
          </p>
          <div style="margin-bottom:28px;">
            <a href="${storyUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">
              Ver a minha história ao vivo →
            </a>
          </div>
          <p style="font-size:13px;color:#6b7280;margin:0;">
            Partilha com os teus colegas, no LinkedIn, Twitter ou grupos de desenvolvedores!
          </p>
        </div>
      </div>`,
  });
}

/**
 * Envia e-mail de convite VIP da equipa editorial para um criador/desenvolvedor contar a sua história.
 */
export async function sendRevistaInviteEmail(opts: {
  toEmail: string;
  inviteeName: string;
  proposedTopic?: string;
  customNote?: string;
  category?: string;
}): Promise<{ success: boolean; error?: string }> {
  const queryParams = new URLSearchParams({
    name: opts.inviteeName,
    email: opts.toEmail,
  });
  if (opts.proposedTopic) queryParams.set('topic', opts.proposedTopic);
  if (opts.category) queryParams.set('category', opts.category);

  const inviteUrl = `${SITE_URL}/revista/submeter?${queryParams.toString()}`;

  return sendEmail({
    to: opts.toEmail,
    subject: `Convite Editorial: Partilha a tua jornada na Revista "Codando Histórias" | WEHOSTHERE`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111827;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(123,44,191,0.08);">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:36px 32px;text-align:center;">
          <div style="display:inline-block;background:#f9fafb;padding:6px 14px;border-radius:9999px;color:#f9fafb;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;margin-bottom:12px;">
            Convite Especial da Redacção
          </div>
          <h1 style="color:#111827;margin:0;font-size:24px;font-weight:800;line-height:1.3;">
            Queremos destacar a tua história na Codando Histórias
          </h1>
          <p style="color:#f9fafb;margin:8px 0 0;font-size:13px;">Revista Digital WEHOSTHERE &bull; Moçambique</p>
        </div>

        <div style="padding:32px 28px;">
          <p style="font-size:16px;line-height:1.6;margin:0 0 16px;">
            Olá, <strong>${opts.inviteeName}</strong>! </p>
          <p style="font-size:14px;color:#374151;line-height:1.7;margin:0 0 18px;">
            A nossa equipa editorial tem acompanhado a tua trajectória e gostaríamos muito de te convidar a publicar uma história ou relato de experiência na <strong>Codando Histórias</strong>.
          </p>

          ${opts.proposedTopic ? `
          <div style="background:#f9fafb;border-left:4px solid #e5e7eb;border-radius:0 10px 10px 0;padding:14px 18px;margin:20px 0;">
            <p style="margin:0 0 4px;font-size:11px;font-weight:800;color:#111827;text-transform:uppercase;letter-spacing:0.05em;">
              Pauta / Tema Sugerido pela Redacção:
            </p>
            <p style="margin:0;font-size:14px;font-weight:600;color:#111827;">
              "${opts.proposedTopic}"
            </p>
          </div>` : ''}

          ${opts.customNote ? `
          <div style="background:#f9fafb;border:1px dashed #cbd5e1;border-radius:10px;padding:14px 18px;margin:18px 0;font-size:13px;color:#4b5563;line-height:1.6;">
            <strong>Mensagem do Editor:</strong><br>
            "${opts.customNote.replace(/\n/g, '<br>')}"
          </div>` : ''}

          <p style="font-size:14px;color:#374151;line-height:1.7;margin:0 0 24px;">
            Criámos um formulário simples com <strong>Copiloto IA integrado</strong> para te ajudar a estruturar e polir os parágrafos em minutos, sem perderes tempo com formatação técnica.
          </p>

          <div style="text-align:center;margin:30px 0;">
            <a href="${inviteUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">
              Abrir Formulário Pré-Preenchido →
            </a>
            <p style="font-size:11px;color:#4b5563;margin:8px 0 0;">O teu nome e e-mail já serão preenchidos automaticamente.</p>
          </div>

          <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">

          <p style="font-size:12px;color:#6b7280;line-height:1.6;margin:0;">
            Tens alguma dúvida ou preferes uma conversa prévia? Responde directamente a este e-mail.<br>
            <strong>Equipa Editorial &bull; WEHOSTHERE Codando Histórias</strong>
          </p>
        </div>
      </div>`,
  });
}

/**
 * E-mail enviado automaticamente quando alguém tenta fazer login com um e-mail
 * que ainda não possui conta registada na plataforma.
 */
export async function sendUnregisteredLoginInviteEmail(toEmail: string) {
  const registerUrl = `${SITE_URL}/register?email=${encodeURIComponent(toEmail)}`;

  return sendEmail({
    to: toEmail,
    subject: 'Notámos que tentou aceder à WEHOSTHERE — Crie a sua conta em 1 minuto',
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="${WEHOSTHERE_MESH_HEADER_BG}padding:28px 32px;border-radius:16px 16px 0 0;text-align:center;">
          <p style="color:#374151;margin:0;font-size:14px;font-weight:600;">Plataforma de Hospedagem, Domínios &amp; Soluções Digitais</p>
        </div>
        <div style="background:#f9fafb;padding:36px 32px;border-radius:0 0 16px 16px;border:1px solid #e5e7eb;">
          <h2 style="color:#1e3a8a;font-size:21px;margin-top:0;">Ainda não tem conta na WEHOSTHERE?</h2>
          <p style="color:#374151;line-height:1.7;font-size:14px;">
            Olá! O nosso sistema verificou que tentou iniciar sessão na plataforma com o endereço <strong>${toEmail}</strong>, mas este e-mail ainda não está associado a nenhuma conta.
          </p>
          <p style="color:#374151;line-height:1.7;font-size:14px;">
            Criar a sua conta leva menos de 1 minuto e dá-lhe acesso imediato ao painel de cliente, registo de domínios, hospedagem profissional, e-mail corporativo e suporte dedicado.
          </p>

          <div style="text-align:center;margin:28px 0;">
            <a href="${registerUrl}" style="display:block;width:100%;padding:14px 24px;background:#0a0a0a;color:#ffffff;border:1px solid rgba(16,185,129,0.35);border-radius:9999px;font-size:14px;font-weight:700;text-decoration:none;text-align:center;box-sizing:border-box;box-shadow:0 2px 10px rgba(0,0,0,0.12);">
              Criar a Minha Conta Agora →
            </a>
            <p style="font-size:11px;color:#6b7280;margin:8px 0 0;">O seu e-mail já vai pré-preenchido no formulário de registo.</p>
          </div>

          <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">

          <p style="color:#6b7280;font-size:12px;line-height:1.6;margin:0;">
            Se não foi você quem tentou aceder à plataforma, pode ignorar este e-mail com segurança.<br>
            <strong>Equipa WEHOSTHERE</strong> &bull; <a href="${SITE_URL}" style="color:#1e3a8a;text-decoration:none;">${SITE_URL}</a>
          </p>
        </div>
      </div>`,
  });
}

/**
 * Alerta de segurança enviado ao administrador quando um bot ou e-mail suspeito
 * é detetado e bloqueado (e-mail + IP) no login.
 */
export async function sendAdminSuspiciousLoginAlertEmail(opts: {
  email: string;
  ipAddress?: string;
  country?: string;
  reason: string;
  attempts?: number;
}) {
  const recipients = Array.from(
    new Set(
      [
        'info@wehosthere.com',
        process.env.ADMIN_NOTIFICATION_EMAIL || '',
        process.env.ADMIN_EMAIL || '',
      ]
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    )
  );
  const auditUrl = `${SITE_URL}/admin#sec-auditoria`;
  const detectedAt = new Date().toLocaleString('pt-MZ', { timeZone: 'Africa/Maputo' });

  const html = `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;color:#111827;border-radius:16px;overflow:hidden;border:1px solid #fecaca;background:#ffffff;">
        ${WEHOSTHERE_EMAIL_BANNER}
        <div style="background:#fef2f2;padding:24px 28px;border-bottom:1px solid #fecaca;text-align:center;">
          <span style="display:inline-block;padding:4px 12px;background:#dc2626;color:#ffffff;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;margin-bottom:10px;">
            Alerta Crítico de Segurança
          </span>
          <h2 style="margin:0;color:#991b1b;font-size:20px;">Bot ou E-mail Suspeito Bloqueado</h2>
        </div>
        <div style="padding:28px;">
          <p style="color:#374151;font-size:14px;line-height:1.6;margin-top:0;">
            O sistema de segurança da <strong>WEHOSTHERE</strong> identificou e bloqueou automaticamente por <strong>24 horas</strong> uma tentativa suspeita de login (e-mail + IP bloqueados). Nenhum e-mail de convite foi enviado.
          </p>
          <table style="width:100%;border-collapse:collapse;background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;font-size:13px;margin:18px 0;">
            <tr>
              <td style="padding:10px 14px;color:#6b7280;font-weight:600;border-bottom:1px solid #e5e7eb;width:140px;">E-mail Alvo</td>
              <td style="padding:10px 14px;color:#111827;font-weight:700;border-bottom:1px solid #e5e7eb;">${opts.email}</td>
            </tr>
            <tr>
              <td style="padding:10px 14px;color:#6b7280;font-weight:600;border-bottom:1px solid #e5e7eb;">IP Bloqueado</td>
              <td style="padding:10px 14px;color:#111827;font-family:monospace;border-bottom:1px solid #e5e7eb;">${opts.ipAddress || 'Desconhecido'}</td>
            </tr>
            <tr>
              <td style="padding:10px 14px;color:#6b7280;font-weight:600;border-bottom:1px solid #e5e7eb;">País</td>
              <td style="padding:10px 14px;color:#111827;border-bottom:1px solid #e5e7eb;">${opts.country && opts.country !== 'XX' ? opts.country : 'Desconhecido'}</td>
            </tr>
            <tr>
              <td style="padding:10px 14px;color:#6b7280;font-weight:600;border-bottom:1px solid #e5e7eb;">Motivo</td>
              <td style="padding:10px 14px;color:#991b1b;font-weight:600;border-bottom:1px solid #e5e7eb;">${opts.reason}</td>
            </tr>
            <tr>
              <td style="padding:10px 14px;color:#6b7280;font-weight:600;">Data/Hora (MZ)</td>
              <td style="padding:10px 14px;color:#111827;">${detectedAt}</td>
            </tr>
          </table>
          <div style="text-align:center;margin:24px 0 8px;">
            <a href="${auditUrl}" style="display:inline-block;padding:12px 24px;background:#111827;color:#ffffff;border-radius:9999px;font-size:13px;font-weight:700;text-decoration:none;">
              Ver Central de Auditoria no Painel →
            </a>
          </div>
        </div>
      </div>`;

  const results = await Promise.all(
    recipients.map((to) =>
      sendEmail({
        to,
        subject: `🚨 [Segurança WEHOSTHERE] Bot/E-mail Suspeito Bloqueado: ${opts.email}`,
        html,
      })
    )
  );
  return results[0];
}

