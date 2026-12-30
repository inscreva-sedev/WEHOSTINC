import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import TicketModel from '@/lib/models/Ticket';
import UserModel from '@/lib/models/User';
import { addAdminNotification, dispatchMessage } from '@/lib/notifications';
import { sendPushToUser } from '@/lib/pushService';
import { isAdminRole, requireAuth } from '@/lib/serverAuth';

const TICKET_STATUS_LABELS: Record<string, string> = {
  open: 'Aberto',
  in_progress: 'Em Análise Técnica',
  answered: 'Respondido',
  closed: 'Fechado',
};

function normalizeTicketMessage(raw: any) {
  const text = String(raw?.message ?? raw?.content ?? '').trim();
  const sender = raw?.sender === 'client' || raw?.sender === 'admin' || raw?.sender === 'support'
    ? raw.sender
    : 'client';
  return {
    id: String(raw?.id || `msg-${Date.now()}`),
    sender,
    senderName: String(raw?.senderName || (sender === 'client' ? 'Cliente' : 'Equipa de Suporte WeHostHere')),
    message: text,
    content: text,
    timestamp: String(raw?.timestamp || new Date().toISOString()),
    attachments: Array.isArray(raw?.attachments) ? raw.attachments : [],
  };
}

function normalizeTicket(raw: any) {
  if (!raw) return raw;
  return {
    ...raw,
    messages: Array.isArray(raw.messages) ? raw.messages.map(normalizeTicketMessage) : [],
  };
}

async function sendClientTicketPush(ticket: any, replyText: string) {
  try {
    const identifiers = [ticket.userEmail, ticket.userId]
      .map((v) => String(v || '').trim())
      .filter(Boolean);
    if (identifiers.length === 0) return;

    const preview = replyText ? replyText.slice(0, 120) : 'Nova resposta disponível no seu ticket.';
    await sendPushToUser(identifiers, {
      title: `💬 Resposta no Ticket #${ticket.id}`,
      message: `${ticket.subject}: ${preview}`,
      url: '/dashboard/tickets',
      tag: `ticket-reply-${ticket.id}`,
      data: { ticketId: ticket.id, url: '/dashboard/tickets', type: 'support_ticket_reply' },
    });
  } catch (err) {
    console.warn('[Tickets Push] Aviso ao enviar push ao cliente:', err);
  }
}

let FALLBACK_TICKETS: any[] = [];

async function tryMongo() {
  try {
    await connectDB();
    return true;
  } catch (err) {
    console.warn('MongoDB connection issue (tickets):', err);
    return false;
  }
}

export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;
  const isAdmin = isAdminRole(auth.user.role);
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    if (await tryMongo()) {
      const query = isAdmin
        ? (userId ? { userId } : {})
        : { $or: [{ userId: auth.user.id }, { userEmail: auth.user.email }] };
      const tickets = await TicketModel.find(query).sort({ updatedAt: -1 }).lean();
      return NextResponse.json({ tickets: tickets.map(normalizeTicket) });
    }
  } catch (e) { console.error('MongoDB indisponível (tickets):', e); }
  const { searchParams } = new URL(req.url);
  const userId = searchParams.get('userId');
  const tickets = isAdmin
    ? (userId ? FALLBACK_TICKETS.filter(t => t.userId === userId) : FALLBACK_TICKETS)
    : FALLBACK_TICKETS.filter(t => t.userId === auth.user.id || t.userEmail === auth.user.email);
  return NextResponse.json({ tickets: tickets.map(normalizeTicket) });
}

export async function POST(req: Request) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;
  const isAdmin = isAdminRole(auth.user.role);
  try {
    const body = await req.json();
    const { action, ticket, ticketId, message, status, priority, newStatus } = body;
    const useMongo = await tryMongo();

    if (action === 'reply') {
      const now = new Date().toISOString();
      const safeRawMsg = isAdmin ? message : { ...message, sender: 'client', senderName: auth.user.name || message?.senderName };
      const normalizedMessage = normalizeTicketMessage(safeRawMsg);
      const finalStatus = isAdmin
        ? (newStatus || (normalizedMessage.sender === 'client' ? 'open' : 'answered'))
        : 'open';

      let updatedTicket: any = null;
      if (useMongo) {
        if (!isAdmin) {
          const existing = await TicketModel.findOne({ id: ticketId }).lean() as any;
          if (!existing) return NextResponse.json({ error: 'Ticket não encontrado' }, { status: 404 });
          if (existing.userId !== auth.user.id && String(existing.userEmail || '').toLowerCase() !== auth.user.email) {
            return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
          }
        }
        const updated = await TicketModel.findOneAndUpdate(
          { id: ticketId },
          { $push: { messages: normalizedMessage }, $set: { updatedAt: now, status: finalStatus } },
          { new: true }
        ).lean();
        if (!updated) return NextResponse.json({ error: 'Ticket não encontrado' }, { status: 404 });
        updatedTicket = normalizeTicket(updated);
      } else {
        const idx = FALLBACK_TICKETS.findIndex(t => t.id === ticketId);
        if (idx === -1) return NextResponse.json({ error: 'Ticket não encontrado' }, { status: 404 });
        FALLBACK_TICKETS[idx] = normalizeTicket({
          ...FALLBACK_TICKETS[idx],
          updatedAt: now,
          status: finalStatus,
          messages: [...(FALLBACK_TICKETS[idx].messages || []), normalizedMessage],
        });
        updatedTicket = FALLBACK_TICKETS[idx];
      }

      let emailDispatched = false;
      const notifiedEmails: string[] = [];
      if (normalizedMessage.sender === 'client') {
        await addAdminNotification({
          title: `💬 Nova resposta no Ticket #${updatedTicket.id}`,
          message: `${updatedTicket.userName || updatedTicket.userEmail || 'Cliente'} respondeu em "${updatedTicket.subject}": "${normalizedMessage.message.slice(0, 120) || 'Anexo enviado'}"`,
          type: 'support_ticket',
          userEmail: updatedTicket.userEmail,
          userName: updatedTicket.userName,
          link: '/admin?tab=tickets',
        });
        try {
          const { sendPushToAdmins } = await import('@/lib/pushService');
          await sendPushToAdmins({
            title: `💬 Resposta no Ticket #${updatedTicket.id}`,
            message: `${updatedTicket.userName || updatedTicket.userEmail || 'Cliente'}: ${normalizedMessage.message.slice(0, 120) || 'Anexo enviado'}`,
            url: '/admin?tab=tickets',
            tag: `ticket-reply-${updatedTicket.id}`
          });
        } catch (pushErr) {
          console.warn('[Tickets API] Falha não impeditiva ao enviar push (resposta):', pushErr);
        }
        try {
          const { sendEmail } = await import('@/lib/sendgrid');
          const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL || 'info@wehosthere.com';
          await sendEmail({
            to: adminEmail,
            subject: `💬 Resposta no Ticket #${updatedTicket.id}: ${updatedTicket.subject || 'Suporte'}`,
            text: `Olá Administrador,\n\nO cliente ${updatedTicket.userName || updatedTicket.userEmail || 'Cliente'} (${updatedTicket.userEmail || 'N/A'}) respondeu ao ticket #${updatedTicket.id}:\n\nAssunto: ${updatedTicket.subject || 'Sem assunto'}\nMensagem:\n"${normalizedMessage.message || 'Anexo enviado'}"\n\nResponder no painel:\nhttps://wehosthere.com/admin?tab=tickets`,
          });
        } catch (emailErr) {
          console.warn('[Tickets API] Falha não impeditiva ao enviar e-mail para admin (resposta):', emailErr);
        }
      } else {
        // Garantir envio para o e-mail de cadastro do cliente na tabela User (e do ticket caso diferente)
        const targetEmails = new Set<string>();
        let recipientName = updatedTicket.userName || '';

        if (useMongo) {
          const userQuery: any[] = [];
          if (updatedTicket.userId) userQuery.push({ id: String(updatedTicket.userId) });
          if (updatedTicket.userEmail) userQuery.push({ email: String(updatedTicket.userEmail).toLowerCase().trim() });
          if (userQuery.length > 0) {
            const registeredUser = await UserModel.findOne({ $or: userQuery }).lean();
            if (registeredUser?.email) {
              targetEmails.add(String(registeredUser.email).toLowerCase().trim());
              if (!recipientName && registeredUser.name) {
                recipientName = registeredUser.name;
              }
            }
          }
        }

        if (updatedTicket.userEmail) {
          targetEmails.add(String(updatedTicket.userEmail).toLowerCase().trim());
        }

        const attachmentNotice = normalizedMessage.attachments.length > 0
          ? `\n\nAnexos incluídos: ${normalizedMessage.attachments.map((a: any) => a.name).join(', ')}`
          : '';
        const replySummary = `${normalizedMessage.message || 'Foi enviada uma resposta com anexo(s) no seu ticket.'}${attachmentNotice}`;

        for (const emailAddr of Array.from(targetEmails)) {
          if (!emailAddr) continue;
          const emailRes = await dispatchMessage({
            recipientEmail: emailAddr,
            recipientName: recipientName || emailAddr.split('@')[0],
            templateId: 'support-ticket-reply',
            variables: {
              numero_ticket: updatedTicket.id,
              assunto: updatedTicket.subject || 'Suporte Técnico',
              estado_ticket: TICKET_STATUS_LABELS[finalStatus] || finalStatus,
              nome_atendente: normalizedMessage.senderName || 'Equipa de Suporte WeHostHere',
              resposta_suporte: replySummary,
            },
            isAutomatic: true,
            eventType: 'support_ticket_reply',
          });
          if (emailRes?.success) {
            emailDispatched = true;
            notifiedEmails.push(emailAddr);
          }
        }

        if (useMongo) {
          await sendClientTicketPush(updatedTicket, normalizedMessage.message);
        }
      }

      return NextResponse.json({ success: true, ticket: updatedTicket, emailDispatched, notifiedEmails });
    }

    if (action === 'update_status') {
      if (!isAdmin) {
        return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
      }
      if (useMongo) {
        await TicketModel.findOneAndUpdate({ id: ticketId }, { status, ...(priority ? { priority } : {}), updatedAt: new Date().toISOString() });
        const docs = await TicketModel.find({}).sort({ updatedAt: -1 }).lean();
        return NextResponse.json({ success: true, tickets: docs.map(normalizeTicket) });
      }
      FALLBACK_TICKETS = FALLBACK_TICKETS.map(t => t.id === ticketId ? { ...t, status, ...(priority ? { priority } : {}), updatedAt: new Date().toISOString() } : t);
      return NextResponse.json({ success: true, tickets: FALLBACK_TICKETS.map(normalizeTicket) });
    }

    if (action === 'delete') {
      if (!isAdmin) {
        return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
      }
      const targetId = String(ticketId || body.id || '').toLowerCase().trim();
      if (useMongo) {
        if (targetId) {
          const escapedTicketId = targetId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          await TicketModel.deleteMany({ id: { $regex: new RegExp(`^${escapedTicketId}$`, 'i') } });
        }
        const docs = await TicketModel.find({}).sort({ updatedAt: -1 }).lean();
        return NextResponse.json({ success: true, tickets: docs.map(normalizeTicket) });
      }
      FALLBACK_TICKETS = FALLBACK_TICKETS.filter(t => t.id?.toLowerCase() !== targetId);
      return NextResponse.json({ success: true, tickets: FALLBACK_TICKETS.map(normalizeTicket) });
    }

    if (action === 'create' || ticket) {
      const rawTicket = ticket || { id: `TCK-${Math.floor(1000 + Math.random() * 9000)}`, userId: body.userId, userName: body.userName, userEmail: body.userEmail, subject: body.subject, category: body.category || 'technical', priority: body.priority || 'medium', status: body.status || 'open', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: body.messages || [] };
      const newTicket = normalizeTicket(rawTicket);

      // Notificar administrador do novo ticket
      await addAdminNotification({
        title: `🎫 Novo Ticket de Suporte: #${newTicket.id}`,
        message: `${newTicket.userName || newTicket.userEmail || 'Cliente'} abriu um ticket: "${newTicket.subject}".`,
        type: 'support_ticket',
        userEmail: newTicket.userEmail,
        userName: newTicket.userName,
        link: '/admin?tab=tickets'
      });

      try {
        const { sendPushToAdmins } = await import('@/lib/pushService');
        await sendPushToAdmins({
          title: `🎫 Novo Ticket #${newTicket.id}`,
          message: `${newTicket.userName || newTicket.userEmail || 'Cliente'}: "${newTicket.subject}"`,
          url: '/admin?tab=tickets',
          tag: `ticket-new-${newTicket.id}`
        });
      } catch (pushErr) {
        console.warn('[Tickets API] Falha não impeditiva ao enviar push (novo ticket):', pushErr);
      }

      try {
        const { sendEmail } = await import('@/lib/sendgrid');
        const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL || 'info@wehosthere.com';
        const firstMsg = newTicket.messages?.[0]?.message || '';
        await sendEmail({
          to: adminEmail,
          subject: `🎫 Novo Ticket #${newTicket.id}: ${newTicket.subject || 'Suporte'}`,
          text: `Olá Administrador,\n\nFoi aberto um novo ticket de suporte:\n\n• Ticket: #${newTicket.id}\n• Cliente: ${newTicket.userName || 'Cliente'} (${newTicket.userEmail || 'N/A'})\n• Categoria: ${newTicket.category}\n• Prioridade: ${newTicket.priority}\n• Assunto: ${newTicket.subject || 'Sem assunto'}${firstMsg ? `\n\nMensagem:\n"${firstMsg}"` : ''}\n\nResponder no painel:\nhttps://wehosthere.com/admin?tab=tickets`,
        });
      } catch (emailErr) {
        console.warn('[Tickets API] Falha não impeditiva ao enviar e-mail para admin (novo ticket):', emailErr);
      }

      // Confirmar ao cliente que o ticket foi recebido
      if (newTicket.userEmail) {
        await dispatchMessage({
          recipientEmail: newTicket.userEmail,
          recipientName: newTicket.userName || newTicket.userEmail.split('@')[0],
          templateId: 'support-ticket-received',
          variables: {
            numero_ticket: newTicket.id,
            assunto: newTicket.subject || 'Sem assunto',
            prioridade: newTicket.priority === 'high' ? 'Alta' : newTicket.priority === 'low' ? 'Baixa' : 'Média'
          },
          isAutomatic: true,
          eventType: 'support_ticket_created'
        });
      }

      if (useMongo) {
        await TicketModel.findOneAndUpdate({ id: newTicket.id }, newTicket, { upsert: true, new: true });
        const docs = await TicketModel.find({}).sort({ updatedAt: -1 }).lean();
        return NextResponse.json({ success: true, ticket: newTicket, tickets: docs.map(normalizeTicket) });
      }
      FALLBACK_TICKETS.unshift(newTicket);
      return NextResponse.json({ success: true, ticket: newTicket, tickets: FALLBACK_TICKETS.map(normalizeTicket) });
    }

    return NextResponse.json({ error: 'Ação inválida' }, { status: 400 });
  } catch (error) {
    console.error('Erro na API de Tickets:', error);
    return NextResponse.json({ error: 'Erro interno ao processar ticket' }, { status: 500 });
  }
}
