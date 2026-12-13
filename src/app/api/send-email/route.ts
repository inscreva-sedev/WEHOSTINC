import { NextResponse } from 'next/server';
import {
  sendEmail,
  sendWebmailMessage,
  sendCourseEnrollmentEmail,
  sendCoursePurchaseEmail,
  sendCourseCompletionEmail,
  sendRoleChangeEmail,
  sendInvoiceEmail
} from '@/lib/sendgrid';
import { getSessionUser, canAccessDomain, isAdminRole } from '@/lib/serverAuth';
import { rateLimit, getRateLimitIdentifier, getClientIp } from '@/lib/rateLimiter';

export const dynamic = 'force-dynamic';

// Tipos com template fixo gerado no servidor - podem ser usados sem sessão
// (ex.: checkout de convidado). O conteúdo não é controlado pelo cliente.
const PUBLIC_TEMPLATE_TYPES = new Set([
  'invoice',
  'order-pending',
  'admin-notification',
  'course_enrollment',
  'course_purchase',
  'course_completion',
  'role_change'
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function extractEmailAddress(addr?: string): string {
  const raw = String(addr || '').trim();
  const match = raw.match(/<([^>]+)>/);
  return (match ? match[1] : raw).trim().toLowerCase();
}

async function userOwnsFromAddress(
  req: Request,
  sessionUser: { email: string; role?: string },
  fromAddr: string
): Promise<boolean> {
  if (!fromAddr || !EMAIL_REGEX.test(fromAddr)) return false;
  if (fromAddr === sessionUser.email.toLowerCase()) return true;
  const domain = fromAddr.split('@')[1];
  if (!domain) return false;
  if (isAdminRole(sessionUser.role)) return true;
  const access = await canAccessDomain(req, domain);
  return !!access;
}

export async function POST(req: Request) {
  try {
    // Rate limit por IP para todos os envios (protecção contra spam/bombing)
    const clientIp = getClientIp(req);
    const rl = rateLimit(getRateLimitIdentifier(clientIp, 'send-email'), 30, 10 * 60 * 1000);
    if (!rl.success) {
      return NextResponse.json(
        { success: false, error: 'Limite de envios excedido. Tente novamente mais tarde.' },
        { status: 429 }
      );
    }

    const body = await req.json();
    const { type, from, to, subject, body: msgBody, text, html, userName, courseTitle, amount, certificateNumber, verificationUrl, role, invoiceRef, plan, claimToken } = body;

    // Validação básica
    if (!to || !EMAIL_REGEX.test(String(to).trim())) {
      return NextResponse.json(
        { success: false, error: 'Campo obrigatório: to (email válido)' },
        { status: 400 }
      );
    }

    const sessionUser = await getSessionUser(req);
    const isTemplateType = typeof type === 'string' && PUBLIC_TEMPLATE_TYPES.has(type);

    // Pedidos com conteúdo arbitrário (webmail ou genérico) exigem sessão autenticada
    if (type === 'webmail' || !isTemplateType) {
      if (!sessionUser) {
        return NextResponse.json(
          { success: false, error: 'Não autenticado. Inicie sessão para enviar e-mails.' },
          { status: 401 }
        );
      }
    }

    // Resolver remetente permitido: só aceitar "from" customizado se o
    // utilizador for dono do endereço/domínio; caso contrário usar o padrão.
    let allowedFrom: string | undefined;
    const fromAddr = extractEmailAddress(from);
    if (fromAddr && sessionUser && (await userOwnsFromAddress(req, sessionUser, fromAddr))) {
      allowedFrom = fromAddr;
    }

    let result;

    if (type === 'invoice') {
      result = await sendInvoiceEmail(to, userName || 'Cliente', invoiceRef || 'FAT-001', `${(amount || 0).toLocaleString('pt-MZ')} MT`, plan || 'Serviços WEHOSTHERE');
    } else if (type === 'order-pending') {
      result = await sendEmail({
        to,
        fromEmail: 'info@wehosthere.com',
        subject: `📦 Encomenda Recebida - ${body.orderRef || 'WEHOSTHERE'}`,
        text: `Olá ${userName || 'Cliente'},\n\nRecebemos a sua encomenda ${body.orderRef || 'N/A'} com sucesso!\n\nDetalhes da Encomenda:\n• Referência: ${body.orderRef || 'N/A'}\n• Serviço: ${plan || 'Serviços WEHOSTHERE'}\n• Valor a Pagar: ${(amount || 0).toLocaleString('pt-MZ')} MT\n• Estado: Pagamento Pendente\n\nPara ativar o seu serviço, por favor conclua o pagamento. Pode fazê-lo através do seu painel de cliente.\n\nAtenciosamente,\nEquipa WEHOSTHERE`,
      });
    } else if (type === 'admin-notification') {
      // Notificação de novo pedido ao administrador - destinatário sempre
      // controlado pelo servidor, conteúdo em template fixo.
      const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || 'info@wehosthere.com';
      result = await sendEmail({
        to: adminEmail,
        subject: `🛒 Novo Pedido: ${userName || 'Cliente'} - ${plan || body.serviceName || 'Serviço'}`,
        text: `Olá Administrador,\n\nNovo pedido recebido:\n\n• Cliente: ${userName || 'N/A'} (${body.clientEmail || to})\n• Telefone: ${body.clientPhone || 'N/A'}\n• Serviço: ${plan || body.serviceName || 'N/A'}\n• Valor: ${(amount || 0).toLocaleString('pt-MZ')} MZN\n• Método: ${body.paymentMethod || 'N/A'}\n• Status: ${body.status || 'N/A'}\n• Referência: ${body.orderRef || invoiceRef || 'N/A'}\n• Data: ${new Date().toLocaleString('pt-MZ')}\n\nVerifique o pedido no painel admin.\nEquipe WEHOSTHERE`,
      });
    } else if (type === 'course_enrollment') {
      result = await sendCourseEnrollmentEmail(to, userName || 'Aluno', courseTitle || 'Curso');
    } else if (type === 'course_purchase') {
      result = await sendCoursePurchaseEmail(to, userName || 'Aluno', courseTitle || 'Curso', amount || 500, claimToken);
    } else if (type === 'course_completion') {
      result = await sendCourseCompletionEmail(to, userName || 'Aluno', courseTitle || 'Curso', certificateNumber || 'WH-CERT', verificationUrl || '');
    } else if (type === 'role_change') {
      result = await sendRoleChangeEmail(to, userName || 'Utilizador', role || 'user');
    } else if (type === 'webmail') {
      if (!fromAddr) {
        return NextResponse.json(
          { success: false, error: 'Remetente (from) é obrigatório para Webmail.' },
          { status: 400 }
        );
      }
      if (!allowedFrom) {
        return NextResponse.json(
          { success: false, error: 'Não tem permissão para enviar em nome deste remetente.' },
          { status: 403 }
        );
      }
      result = await sendWebmailMessage(fromAddr, to, subject || '(Sem assunto)', msgBody || text || '');
    } else {
      // E-mail transacional genérico - requer sessão (verificado acima).
      // "from" só é usado se pertencer ao utilizador; caso contrário usa o padrão.
      result = await sendEmail({
        to,
        fromEmail: allowedFrom,
        replyTo: sessionUser?.email,
        subject: subject || '(Sem assunto)',
        text: typeof msgBody === 'string' ? msgBody : text,
        html: html,
      });
    }

    if (result.success) {
      return NextResponse.json({ success: true, message: 'E-mail enviado com sucesso via Resend.' });
    } else {
      // Fallback gracioso - regista o erro mas não quebra a UI
      console.warn('[API/send-email] Resend falhou:', result.error);
      return NextResponse.json({
        success: false,
        error: result.error || 'Erro desconhecido no Resend.',
        fallback: true,
        message: 'E-mail registado localmente. Verifica as variáveis RESEND_API_KEY e EMAIL_USER no .env.local.',
      }, { status: 200 });
    }
  } catch (err) {
    console.error('[API/send-email] Erro interno:', err);
    return NextResponse.json(
      { success: false, error: 'Erro interno no servidor.' },
      { status: 500 }
    );
  }
}
