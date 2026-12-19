import { connectDB } from '@/lib/mongodb';
import { decryptPassword } from '@/lib/encryption';
import { migaduImapSmtp } from '@/lib/migaduImapSmtp';
import MarketingLead from '@/lib/models/MarketingLead';
import { sendPushToAdmins } from '@/lib/pushService';
import { EmailAgentConfig } from '@/models/EmailAgentConfig';
import { ExternalEmailAccount } from '@/models/ExternalEmailAccount';
import { DEFAULT_MARKETING_FROM } from '@/lib/marketingProspection';

export interface InboxReplyCandidate {
  fromEmail: string;
  subject: string;
  date?: Date | string;
  textPreview?: string;
}

export interface ReplySyncResult {
  checkedMessages: number;
  matchedNewReplies: number;
  updatedLeads: Array<{ companyName: string; email: string; subject: string }>;
  error?: string;
}

/**
 * Compara mensagens recebidas na caixa de entrada com os leads de prospeção.
 * Quando encontra uma resposta nova de um lead, marca-o como 'respondeu' e envia Push aos admins.
 */
export async function syncLeadRepliesFromInboxMessages(
  messages: InboxReplyCandidate[]
): Promise<ReplySyncResult> {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { checkedMessages: 0, matchedNewReplies: 0, updatedLeads: [] };
  }

  await connectDB();

  const senderMap = new Map<string, InboxReplyCandidate>();
  for (const msg of messages) {
    const email = (msg.fromEmail || '').toLowerCase().trim();
    if (!email || !email.includes('@')) continue;
    // Ignorar o próprio remetente
    if (email === DEFAULT_MARKETING_FROM.toLowerCase()) continue;

    const existing = senderMap.get(email);
    const msgTime = msg.date ? new Date(msg.date).getTime() : 0;
    const existingTime = existing?.date ? new Date(existing.date).getTime() : 0;
    if (!existing || msgTime > existingTime) {
      senderMap.set(email, msg);
    }
  }

  const uniqueEmails = Array.from(senderMap.keys());
  if (uniqueEmails.length === 0) {
    return { checkedMessages: messages.length, matchedNewReplies: 0, updatedLeads: [] };
  }

  const leads = await MarketingLead.find({
    email: { $in: uniqueEmails },
    status: { $in: ['aguarda_validacao', 'validado', 'contactado'] },
  });

  const updatedLeads: Array<{ companyName: string; email: string; subject: string }> = [];

  for (const lead of leads) {
    const msg = senderMap.get(lead.email.toLowerCase());
    if (!msg) continue;

    const replyDate = msg.date ? new Date(msg.date) : new Date();
    // Se já foi contactado depois desta mensagem, ignorar (a mensagem é anterior ao disparo)
    if (lead.lastContactedAt && replyDate.getTime() < new Date(lead.lastContactedAt).getTime() - 60_000) {
      continue;
    }

    const cleanSubject = (msg.subject || '(Sem assunto)').trim();
    const dateLabel = replyDate.toLocaleDateString('pt-PT');
    const replyNote = `[Resposta ${dateLabel}]: ${cleanSubject}`;
    const updatedNotes = lead.notes
      ? `${lead.notes}\n${replyNote}`
      : replyNote;

    await MarketingLead.updateOne(
      { _id: lead._id },
      {
        $set: {
          status: 'respondeu',
          lastReplyAt: replyDate,
          notes: updatedNotes,
        },
      }
    );

    updatedLeads.push({
      companyName: lead.companyName,
      email: lead.email,
      subject: cleanSubject,
    });

    try {
      await sendPushToAdmins({
        title: `Nova Resposta B2B: ${lead.companyName}`,
        message: `${lead.email} respondeu: "${cleanSubject}"`,
        url: '/admin/comunicacao',
        tag: `b2b-reply-${lead._id}`,
      });
    } catch (pushErr) {
      console.warn('[Marketing Reply Detector] Falha ao enviar push para admins:', pushErr);
    }
  }

  return {
    checkedMessages: messages.length,
    matchedNewReplies: updatedLeads.length,
    updatedLeads,
  };
}

/**
 * Conecta via IMAP na caixa info@wehosthere.com (usando senha do agente, conta externa ou env)
 * e verifica se há novas respostas dos leads de prospeção.
 */
export async function syncMarketingRepliesViaImap(opts?: {
  email?: string;
  password?: string;
}): Promise<ReplySyncResult> {
  const mailboxEmail = (opts?.email || DEFAULT_MARKETING_FROM).toLowerCase().trim();
  let password = (opts?.password || '').trim();

  await connectDB();

  if (!password) {
    const agentCfg = await EmailAgentConfig.findOne({ email: mailboxEmail }).lean() as any;
    if (agentCfg?.encryptedPassword) {
      try {
        password = decryptPassword(agentCfg.encryptedPassword);
      } catch {}
    }
  }

  if (!password) {
    const extAccount = await ExternalEmailAccount.findOne({
      email: mailboxEmail,
      isActive: true,
    }).lean() as any;
    if (extAccount?.encryptedPassword) {
      try {
        password = decryptPassword(extAccount.encryptedPassword);
      } catch {}
    }
  }

  if (!password) {
    password = (process.env.INFO_EMAIL_PASSWORD || process.env.EMAIL_PASSWORD || '').trim();
  }

  if (!password) {
    return {
      checkedMessages: 0,
      matchedNewReplies: 0,
      updatedLeads: [],
      error: `Senha IMAP de ${mailboxEmail} não encontrada. Ative o Modo Agente em ${mailboxEmail} no webmail ou abra o webmail para sincronizar automaticamente.`,
    };
  }

  try {
    const imapMessages = await migaduImapSmtp.listMessages(
      mailboxEmail,
      password,
      'INBOX',
      50,
      undefined,
      true
    );

    const candidates: InboxReplyCandidate[] = imapMessages.map((m) => ({
      fromEmail: m.from?.address || '',
      subject: m.subject || '(Sem assunto)',
      date: m.date,
      textPreview: m.textPreview,
    }));

    return await syncLeadRepliesFromInboxMessages(candidates);
  } catch (err: any) {
    console.error('[Marketing Reply Sync] Erro IMAP:', err);
    return {
      checkedMessages: 0,
      matchedNewReplies: 0,
      updatedLeads: [],
      error: err?.message || 'Erro ao ler caixa IMAP.',
    };
  }
}

/**
 * Verifica se um utilizador que acabou de criar conta pertence à base de Prospeção B2B.
 * Se sim, marca o lead como 'convertido' e dispara notificação push específica para os admins.
 */
export async function checkAndNotifyMarketingLeadSignup(
  email: string,
  userName?: string
): Promise<{ matched: boolean; companyName?: string; leadId?: string }> {
  const cleanEmail = (email || '').toLowerCase().trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { matched: false };
  }

  try {
    await connectDB();
    const lead = await MarketingLead.findOne({ email: cleanEmail });
    if (!lead) {
      return { matched: false };
    }

    const now = new Date();
    const dateLabel = now.toLocaleDateString('pt-PT');
    const signupNote = `[Conta criada em ${dateLabel}]: ${userName || cleanEmail} registou-se na WEHOSTHERE (Prospeção B2B).`;
    const updatedNotes = lead.notes ? `${lead.notes}\n${signupNote}` : signupNote;

    await MarketingLead.updateOne(
      { _id: lead._id },
      {
        $set: {
          status: 'convertido',
          convertedAt: now,
          notes: updatedNotes,
        },
        $addToSet: { tags: 'convertido-signup' },
      }
    );

    await sendPushToAdmins({
      title: `Lead B2B Criou Conta: ${lead.companyName}`,
      message: `${userName || lead.companyName} (${cleanEmail}) veio da lista de Prospeção B2B e acabou de criar conta!`,
      url: '/admin/comunicacao',
      tag: `b2b-signup-${lead._id}`,
    });

    return {
      matched: true,
      companyName: lead.companyName,
      leadId: String(lead._id),
    };
  } catch (err) {
    console.warn('[Marketing Signup Detector] Erro não impeditivo:', err);
    return { matched: false };
  }
}

/**
 * Verifica se um pedido aprovado/pago pertence a um lead de Prospeção B2B.
 */
export async function checkAndNotifyMarketingLeadPurchase(params: {
  email: string;
  serviceName?: string;
  amount?: number;
  orderId?: string;
}): Promise<{ matched: boolean; companyName?: string; leadId?: string }> {
  const cleanEmail = (params.email || '').toLowerCase().trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { matched: false };
  }

  try {
    await connectDB();
    const lead = await MarketingLead.findOne({ email: cleanEmail });
    if (!lead) {
      return { matched: false };
    }

    const now = new Date();
    const dateLabel = now.toLocaleDateString('pt-PT');
    const amountLabel = params.amount
      ? `${Number(params.amount).toLocaleString('pt-MZ')} MT`
      : 'Valor não especificado';
    const serviceLabel = params.serviceName || 'Serviço WEHOSTHERE';
    const saleNote = `[Venda B2B ${dateLabel} #${params.orderId || '-'}]: ${serviceLabel} (${amountLabel})`;
    const updatedNotes = lead.notes ? `${lead.notes}\n${saleNote}` : saleNote;

    await MarketingLead.updateOne(
      { _id: lead._id },
      {
        $set: {
          status: 'convertido',
          convertedAt: lead.convertedAt || now,
          notes: updatedNotes,
        },
        $addToSet: { tags: 'venda-b2b' },
      }
    );

    await sendPushToAdmins({
      title: `Venda B2B Fechada: ${lead.companyName}`,
      message: `${lead.companyName} (${cleanEmail}) pagou ${serviceLabel} (${amountLabel})!`,
      url: '/admin/comunicacao',
      tag: `b2b-sale-${lead._id}-${params.orderId || Date.now()}`,
    });

    return {
      matched: true,
      companyName: lead.companyName,
      leadId: String(lead._id),
    };
  } catch (err) {
    console.warn('[Marketing Purchase Detector] Erro não impeditivo:', err);
    return { matched: false };
  }
}

/**
 * Verifica leads contactados há 6+ dias sem resposta e envia 1 resumo push para os admins.
 */
export async function checkAndNotifyFollowupDueLeads(): Promise<{
  dueCount: number;
  notified: boolean;
}> {
  try {
    await connectDB();
    const sixDaysAgo = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);

    const dueLeads = await MarketingLead.find({
      status: 'contactado',
      lastContactedAt: { $lte: sixDaysAgo },
      $or: [{ followupNotifiedAt: null }, { followupNotifiedAt: { $exists: false } }],
    })
      .limit(50)
      .lean() as any[];

    if (!dueLeads || dueLeads.length === 0) {
      return { dueCount: 0, notified: false };
    }

    const sampleNames = dueLeads
      .slice(0, 3)
      .map((l) => l.companyName)
      .join(', ');

    await sendPushToAdmins({
      title: `Follow-up B2B Pendente (${dueLeads.length})`,
      message: `${dueLeads.length} empresa(s) sem resposta há +6 dias (${sampleNames}...). Hora do Follow-up!`,
      url: '/admin/comunicacao',
      tag: 'b2b-followup-due',
    });

    await MarketingLead.updateMany(
      { _id: { $in: dueLeads.map((l) => l._id) } },
      { $set: { followupNotifiedAt: new Date() } }
    );

    return { dueCount: dueLeads.length, notified: true };
  } catch (err) {
    console.warn('[Marketing Followup Reminder] Erro:', err);
    return { dueCount: 0, notified: false };
  }
}
