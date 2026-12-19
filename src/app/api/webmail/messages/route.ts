import { NextRequest, NextResponse } from 'next/server';
import { migaduImapSmtp } from '@/lib/migaduImapSmtp';
import { connectDB } from '@/lib/mongodb';
import { ExternalEmailAccount } from '@/models/ExternalEmailAccount';
import { decryptPassword } from '@/lib/encryption';
import { canAccessMailbox } from '@/lib/serverAuth';
import { getDemoMessages, isDemoAccount } from '@/lib/demoWebmailData';
import { syncLeadRepliesFromInboxMessages } from '@/lib/marketingReplyDetector';

export const dynamic = 'force-dynamic';

// GET - List messages from IMAP
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const email = (searchParams.get('email') || '').trim();
    let password = searchParams.get('password') || '';
    const folder = searchParams.get('folder') || 'INBOX';
    const uidParam = searchParams.get('uid');
    const mode = searchParams.get('mode') || 'summary';
    const rawLimit = Number(searchParams.get('limit'));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 1000) : 100;

    if (!email) {
      return NextResponse.json(
        { error: 'Email é obrigatório' },
        { status: 400 }
      );
    }

    // Modo de Demonstração (teste@wehosthere.com) - Retorna catálogo de mensagens de teste
    if (isDemoAccount(email)) {
      const messages = getDemoMessages(folder);
      return NextResponse.json({ success: true, messages, isDemo: true });
    }

    // If password was not passed, verify authenticated session owns this mailbox before decrypting saved password
    if (!password) {
      const authorized = await canAccessMailbox(request, email);
      if (!authorized) {
        return NextResponse.json(
          { error: 'Não autorizado. Inicie sessão no Webmail para aceder a esta caixa.' },
          { status: 401 }
        );
      }

      try {
        await connectDB();
        const ext = await ExternalEmailAccount.findOne({
          email: email.toLowerCase(),
          isActive: true
        });
        if (ext && ext.encryptedPassword) {
          password = decryptPassword(ext.encryptedPassword);
        }
      } catch (dbErr) {
        console.warn('[Webmail Messages] Failed to lookup external account:', dbErr);
      }
    }

    if (!password) {
      return NextResponse.json(
        { error: 'Email and password are required' },
        { status: 400 }
      );
    }

    // If uid is provided, fetch full body and attachments for that single message
    if (uidParam) {
      const uidNum = Number(uidParam);
      if (!Number.isFinite(uidNum) || uidNum <= 0) {
        return NextResponse.json({ error: 'UID inválido' }, { status: 400 });
      }
      const msg = await migaduImapSmtp.getMessage(email, password, uidNum, folder);
      if (!msg) {
        return NextResponse.json({ error: 'Mensagem não encontrada' }, { status: 404 });
      }
      return NextResponse.json({
        success: true,
        message: {
          id: msg.id,
          uid: msg.uid,
          accountEmail: email,
          fromName: msg.from.name || msg.from.address.split('@')[0],
          fromEmail: msg.from.address,
          toEmail: msg.to[0]?.address || '',
          subject: msg.subject || '(Sem assunto)',
          body: msg.body,
          textPreview: msg.textPreview,
          date: msg.date.toISOString(),
          isRead: msg.isRead,
          starred: msg.starred,
          folder: folder.toLowerCase(),
          bodyLoaded: true,
          avatarColor: 'bg-primary-600',
          attachments: msg.attachments?.map(att => ({
            url: att.url || '',
            name: att.filename,
            size: att.size,
            type: att.contentType,
            cid: att.cid,
            related: att.related
          }))
        }
      });
    }

    const headersOnly = mode !== 'full';
    const imapMessages = await migaduImapSmtp.listMessages(email, password, folder, limit, undefined, headersOnly);
    
    // Convert to WebmailMessage format
    const messages = imapMessages.map(msg => ({
      id: msg.id,
      uid: msg.uid,
      accountEmail: email,
      fromName: msg.from.name || msg.from.address.split('@')[0],
      fromEmail: msg.from.address,
      toEmail: msg.to[0]?.address || '',
      subject: msg.subject || '(Sem assunto)',
      body: msg.body,
      textPreview: msg.textPreview,
      date: msg.date.toISOString(),
      isRead: msg.isRead,
      starred: msg.starred,
      folder: folder.toLowerCase(),
      bodyLoaded: !headersOnly || Boolean(msg.body),
      avatarColor: 'bg-primary-600',
      attachments: msg.attachments?.map(att => ({
        url: att.url || '',
        name: att.filename,
        size: att.size,
        type: att.contentType,
        cid: att.cid,
        related: att.related
      }))
    }));

    // Detetar automaticamente respostas de leads B2B quando info@wehosthere.com lê a INBOX
    if (folder.toUpperCase() === 'INBOX' && email.toLowerCase() === 'info@wehosthere.com') {
      syncLeadRepliesFromInboxMessages(
        messages.map((m) => ({
          fromEmail: m.fromEmail,
          subject: m.subject,
          date: m.date,
          textPreview: m.textPreview,
        }))
      ).catch((err) => console.warn('[Webmail Messages] Lead reply sync warning:', err));
    }

    return NextResponse.json(
      { success: true, messages },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate' } }
    );
  } catch (error) {
    console.error('[Webmail Messages] Error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch messages' },
      { status: 500 }
    );
  }
}
