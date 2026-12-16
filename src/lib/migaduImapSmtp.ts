// Migadu IMAP/SMTP Service
// Handles real IMAP/SMTP connections to Migadu servers and external custom email providers with clean email MIME parsing

import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { simpleParser } from 'mailparser';

export interface ExternalServerConfig {
  imapHost: string;
  imapPort: number;
  imapSecure?: 'ssl' | 'starttls' | 'none';
  smtpHost: string;
  smtpPort: number;
  smtpSecure?: 'ssl' | 'starttls' | 'none';
}

export interface IMAPMessage {
  id: string;
  uid: number;
  from: { name: string; address: string };
  to: { name: string; address: string }[];
  subject: string;
  date: Date;
  body: string;
  textPreview?: string;
  isRead: boolean;
  starred: boolean;
  priority?: 'high' | 'normal' | 'low';
  folder: string;
  attachments?: Array<{
    filename: string;
    size: number;
    contentType: string;
    url?: string;
    cid?: string;
    related?: boolean;
  }>;
}

export interface SMTPSendOptions {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text?: string;
  html?: string;
  priority?: 'high' | 'normal' | 'low';
  attachments?: Array<{
    filename: string;
    content: Buffer;
    contentType?: string;
  }>;
  inReplyTo?: string;
  references?: string[];
}

export interface IncomingAgentMessage {
  uid: number;
  messageId: string;
  references: string[];
  from: { name: string; address: string };
  replyTo?: string;
  to: string[];
  subject: string;
  date: Date;
  text: string;
  html: string;
  headers: {
    autoSubmitted?: string;
    precedence?: string;
    listUnsubscribe?: string;
    xAutoResponseSuppress?: string;
  };
}

export class MigaduImapSmtpService {
  private imapHost: string;
  private imapPort: number;
  private smtpHost: string;
  private smtpPort: number;

  constructor() {
    this.imapHost = process.env.MIGADU_IMAP_HOST || 'imap.migadu.com';
    this.imapPort = parseInt(process.env.MIGADU_IMAP_PORT || '993', 10);
    this.smtpHost = process.env.MIGADU_SMTP_HOST || 'smtp.migadu.com';
    this.smtpPort = parseInt(process.env.MIGADU_SMTP_PORT || '465', 10);
  }

  /**
   * Resolve server configuration for a given email address.
   * If explicit customConfig is passed, returns it immediately.
   * Otherwise checks MongoDB ExternalEmailAccount collection.
   * Falls back to default Migadu configuration.
   */
  async resolveServerConfig(email: string, explicitConfig?: ExternalServerConfig): Promise<ExternalServerConfig> {
    if (explicitConfig && explicitConfig.imapHost && explicitConfig.smtpHost) {
      return explicitConfig;
    }

    try {
      const { connectDB } = await import('@/lib/mongodb');
      await connectDB();
      const { ExternalEmailAccount } = await import('@/models/ExternalEmailAccount');
      const ext = await ExternalEmailAccount.findOne({
        email: email.toLowerCase().trim(),
        isActive: true,
      });

      if (ext) {
        return {
          imapHost: ext.imapHost,
          imapPort: ext.imapPort,
          imapSecure: ext.imapSecure,
          smtpHost: ext.smtpHost,
          smtpPort: ext.smtpPort,
          smtpSecure: ext.smtpSecure,
        };
      }
    } catch {
      // Ignore DB resolution errors and fall back to default Migadu config
    }

    return {
      imapHost: this.imapHost,
      imapPort: this.imapPort,
      imapSecure: 'ssl',
      smtpHost: this.smtpHost,
      smtpPort: this.smtpPort,
      smtpSecure: 'ssl',
    };
  }

  /**
   * Create an ImapFlow client configured for the specific server
   */
  private createImapClient(email: string, password: string, config: ExternalServerConfig): ImapFlow {
    const isSecure = config.imapSecure ? config.imapSecure === 'ssl' : config.imapPort === 993;
    return new ImapFlow({
      host: config.imapHost,
      port: config.imapPort,
      secure: isSecure,
      auth: {
        user: email,
        pass: password,
      },
      logger: false,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      tls: {
        rejectUnauthorized: false,
      },
    });
  }

  /**
   * Create a nodemailer transporter configured for the specific server
   */
  private createSmtpTransporter(email: string, password: string, config: ExternalServerConfig) {
    const isSecure = config.smtpSecure ? config.smtpSecure === 'ssl' : config.smtpPort === 465;
    return nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: isSecure,
      auth: {
        user: email,
        pass: password,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      tls: {
        rejectUnauthorized: false,
      },
    });
  }

  /**
   * Test both IMAP and SMTP connections for an external email account
   */
  async testExternalConnection(params: {
    email: string;
    password: string;
    imapHost: string;
    imapPort: number;
    imapSecure?: 'ssl' | 'starttls' | 'none';
    smtpHost: string;
    smtpPort: number;
    smtpSecure?: 'ssl' | 'starttls' | 'none';
  }): Promise<{ success: boolean; imapOk: boolean; smtpOk: boolean; error?: string }> {
    let imapOk = false;
    let smtpOk = false;
    let errorMessage = '';

    // 1. Test IMAP
    try {
      const imapClient = this.createImapClient(params.email, params.password, {
        imapHost: params.imapHost,
        imapPort: params.imapPort,
        imapSecure: params.imapSecure || 'ssl',
        smtpHost: params.smtpHost,
        smtpPort: params.smtpPort,
        smtpSecure: params.smtpSecure || 'ssl',
      });
      await imapClient.connect();
      await imapClient.logout();
      imapOk = true;
    } catch (imapErr: any) {
      console.error('[External IMAP Test Failed]:', imapErr);
      const msg = imapErr?.message || String(imapErr);
      errorMessage = `Falha no IMAP (${params.imapHost}:${params.imapPort}): ${msg}`;
    }

    // 2. Test SMTP
    try {
      const transporter = this.createSmtpTransporter(params.email, params.password, {
        imapHost: params.imapHost,
        imapPort: params.imapPort,
        imapSecure: params.imapSecure || 'ssl',
        smtpHost: params.smtpHost,
        smtpPort: params.smtpPort,
        smtpSecure: params.smtpSecure || 'ssl',
      });
      await transporter.verify();
      smtpOk = true;
    } catch (smtpErr: any) {
      console.error('[External SMTP Test Failed]:', smtpErr);
      const msg = smtpErr?.message || String(smtpErr);
      if (errorMessage) {
        errorMessage += ` | Falha no SMTP (${params.smtpHost}:${params.smtpPort}): ${msg}`;
      } else {
        errorMessage = `Falha no SMTP (${params.smtpHost}:${params.smtpPort}): ${msg}`;
      }
    }

    return {
      success: imapOk && smtpOk,
      imapOk,
      smtpOk,
      error: imapOk && smtpOk ? undefined : errorMessage,
    };
  }

  /**
   * Authenticate a mailbox via IMAP
   */
  async authenticateIMAP(email: string, password: string, customConfig?: ExternalServerConfig): Promise<boolean> {
    try {
      const config = await this.resolveServerConfig(email, customConfig);
      const client = this.createImapClient(email, password, config);

      try {
        await client.connect();
        await client.logout();
        return true;
      } catch (error) {
        console.error('[IMAP Auth] Authentication failed for:', email, error);
        return false;
      }
    } catch (error) {
      console.error('[IMAP Auth] Error for:', email, error);
      return false;
    }
  }

  /**
   * Resolve exact mailbox path on IMAP server (checking specialUse, standard names, and listing)
   */
  private async resolveMailboxPath(client: ImapFlow, folder: string): Promise<string> {
    const target = folder.toUpperCase();
    try {
      const list = await client.list();
      if (list && list.length > 0) {
        for (const mb of list) {
          const spec = (mb.specialUse || '').toUpperCase();
          const name = (mb.name || '').toUpperCase();
          const path = (mb.path || '').toUpperCase();

          if (target === 'SENT' || target === 'ENVIADOS') {
            if (spec === '\\SENT' || name === 'SENT' || name === 'SENT MESSAGES' || name === 'SENT ITEMS' || path.endsWith('.SENT') || path.endsWith('/SENT') || path === 'SENT') {
              return mb.path;
            }
          } else if (target === 'TRASH' || target === 'LIXEIRA') {
            if (spec === '\\TRASH' || name === 'TRASH' || name === 'DELETED MESSAGES' || name === 'DELETED ITEMS' || path.endsWith('.TRASH') || path.endsWith('/TRASH') || path === 'TRASH') {
              return mb.path;
            }
          } else if (target === 'DRAFTS' || target === 'RASCUNHOS') {
            if (spec === '\\DRAFTS' || name === 'DRAFTS' || path.endsWith('.DRAFTS') || path.endsWith('/DRAFTS') || path === 'DRAFTS') {
              return mb.path;
            }
          } else if (target === 'JUNK' || target === 'SPAM') {
            if (spec === '\\JUNK' || name === 'JUNK' || name === 'SPAM' || path.endsWith('.JUNK') || path.endsWith('.SPAM')) {
              return mb.path;
            }
          } else if (target === 'INBOX' || target === 'ENTRADA') {
            if (spec === '\\INBOX' || name === 'INBOX' || path === 'INBOX') {
              return mb.path;
            }
          }
        }
      }
    } catch (e) {
      console.warn('[IMAP] list mailboxes error:', e);
    }

    if (target === 'SENT' || target === 'ENVIADOS') return 'Sent';
    if (target === 'TRASH' || target === 'LIXEIRA') return 'Trash';
    if (target === 'DRAFTS' || target === 'RASCUNHOS') return 'Drafts';
    if (target === 'JUNK' || target === 'SPAM') return 'Junk';
    return 'INBOX';
  }

  /**
   * Open mailbox with smart folder name resolution
   */
  private async openMailboxSmart(client: ImapFlow, folder: string) {
    const target = folder.toUpperCase();
    const resolvedPath = await this.resolveMailboxPath(client, folder);

    try {
      const mb = await client.mailboxOpen(resolvedPath);
      if (mb) return mb;
    } catch {
      // If non-inbox mailbox cannot be opened, try creating it first
      if (target !== 'INBOX') {
        try {
          await client.mailboxCreate(resolvedPath);
          return await client.mailboxOpen(resolvedPath);
        } catch {}
      }
    }

    // Try candidate folder paths
    let candidates: string[] = [];
    if (target === 'SENT' || target === 'ENVIADOS') {
      candidates = ['Sent', 'INBOX.Sent', 'Sent Messages', 'Sent Items', 'INBOX/Sent'];
    } else if (target === 'TRASH' || target === 'LIXEIRA') {
      candidates = ['Trash', 'INBOX.Trash', 'Deleted Messages', 'Deleted Items', 'INBOX/Trash'];
    } else if (target === 'DRAFTS' || target === 'RASCUNHOS') {
      candidates = ['Drafts', 'INBOX.Drafts', 'INBOX/Drafts'];
    } else if (target === 'JUNK' || target === 'SPAM') {
      candidates = ['Junk', 'Spam', 'INBOX.Junk'];
    } else {
      candidates = ['INBOX'];
    }

    for (const f of candidates) {
      try {
        const mb = await client.mailboxOpen(f);
        if (mb) return mb;
      } catch {}
    }

    if (target === 'INBOX' || target === 'ENTRADA') {
      return await client.mailboxOpen('INBOX');
    }

    return null;
  }

  private extractAttachmentHintsFromBodyStructure(
    node: any,
    email: string,
    folder: string,
    uid: number
  ): Array<{ filename: string; size: number; contentType: string; url?: string; related?: boolean }> {
    const results: Array<{ filename: string; size: number; contentType: string; url?: string; related?: boolean }> = [];
    if (!node) return results;
    if (Array.isArray(node.childNodes)) {
      for (const child of node.childNodes) {
        results.push(...this.extractAttachmentHintsFromBodyStructure(child, email, folder, uid));
      }
      return results;
    }
    const disposition = (node.disposition || '').toLowerCase();
    const filename = node.dispositionParameters?.filename || node.parameters?.name || '';
    const isAttachment = disposition === 'attachment' || (!!filename && disposition !== 'inline');
    if (isAttachment) {
      const partIdx = results.length;
      const safeName = filename || 'anexo';
      results.push({
        filename: safeName,
        size: Number(node.size) || 0,
        contentType: node.type || 'application/octet-stream',
        related: false,
        url: `/api/webmail/attachment?email=${encodeURIComponent(email)}&folder=${encodeURIComponent(folder)}&uid=${uid}&part=${partIdx}&filename=${encodeURIComponent(safeName)}`,
      });
    }
    return results;
  }

  /**
   * List messages from a folder (INBOX, Sent, etc.)
   */
  async listMessages(
    email: string,
    password: string,
    folder: string = 'INBOX',
    limit: number = 100,
    customConfig?: ExternalServerConfig,
    headersOnly: boolean = false
  ): Promise<IMAPMessage[]> {
    const config = await this.resolveServerConfig(email, customConfig);
    const client = this.createImapClient(email, password, config);

    try {
      await client.connect();
      const mailbox = await this.openMailboxSmart(client, folder);

      if (!mailbox || mailbox.exists === 0) {
        await client.logout();
        return [];
      }

      const messages: IMAPMessage[] = [];
      let count = 0;

      // Fetch all messages in the folder (or up to limit)
      const range = mailbox.exists > limit ? `${mailbox.exists - limit + 1}:*` : '1:*';

      const fetchOptions = headersOnly ? { envelope: true, flags: true, uid: true, bodyStructure: true } : { envelope: true, source: true, flags: true, uid: true };
      for await (const msg of client.fetch(range, fetchOptions)) {
        let cleanBody = '';
        let cleanText = '';
        let parsedAttachments: Array<{
          filename: string;
          size: number;
          contentType: string;
          url?: string;
          cid?: string;
          related?: boolean;
        }> = [];

        let cleanSubject = '';
        let cleanFromName = '';
        let cleanFromEmail = '';

        if (headersOnly) {
          parsedAttachments = this.extractAttachmentHintsFromBodyStructure(msg.bodyStructure, email, folder, msg.uid);
        } else if (msg.source) {
          try {
            const parsed = await simpleParser(msg.source);
            cleanBody = (parsed.html as string) || parsed.textAsHtml || parsed.text || '';
            cleanText = (parsed.text || '').replace(/\s+/g, ' ').trim();
            cleanSubject = parsed.subject || '';
            cleanFromName = parsed.from?.value?.[0]?.name || '';
            cleanFromEmail = parsed.from?.value?.[0]?.address || '';

            if (parsed.attachments && parsed.attachments.length > 0) {
              for (let attIdx = 0; attIdx < parsed.attachments.length; attIdx++) {
                const att = parsed.attachments[attIdx];
                const rawCid = (att.cid || (att.contentId ? att.contentId.replace(/^<|>$/g, '') : '')).trim();
                const isImage = (att.contentType || '').startsWith('image/');
                const isInline = !!att.related || (cleanBody && rawCid ? cleanBody.includes(rawCid) : false);
                const b64 = att.content ? att.content.toString('base64') : '';
                const dataUrl = (isImage && b64) ? `data:${att.contentType || 'image/png'};base64,${b64}` : '';
                const downloadUrl = `/api/webmail/attachment?email=${encodeURIComponent(email)}&folder=${encodeURIComponent(folder)}&uid=${msg.uid}&part=${attIdx}&filename=${encodeURIComponent(att.filename || 'anexo')}`;

                // Resolver e embutir imediatamente assinaturas e imagens inline (cid:) no corpo HTML
                if (dataUrl && cleanBody) {
                  if (rawCid) {
                    const escCid = rawCid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    cleanBody = cleanBody.replace(new RegExp(`(["'\\s])cid:${escCid}(["'\\s>])`, 'gi'), `$1${dataUrl}$2`);
                    cleanBody = cleanBody.replace(new RegExp(`(["'\\s])cid:<${escCid}>(["'\\s>])`, 'gi'), `$1${dataUrl}$2`);
                    const cidBase = rawCid.split('@')[0];
                    if (cidBase && cidBase !== rawCid) {
                      const escBase = cidBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                      cleanBody = cleanBody.replace(new RegExp(`(["'\\s])cid:${escBase}(["'\\s>])`, 'gi'), `$1${dataUrl}$2`);
                    }
                  }
                  if (att.filename) {
                    const escFn = att.filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    cleanBody = cleanBody.replace(new RegExp(`(["'\\s])cid:${escFn}(["'\\s>])`, 'gi'), `$1${dataUrl}$2`);
                  }
                }

                parsedAttachments.push({
                  filename: att.filename || 'anexo',
                  size: att.size || (att.content ? att.content.length : 0),
                  contentType: att.contentType || 'application/octet-stream',
                  cid: rawCid || undefined,
                  related: isInline,
                  url: dataUrl && (isInline || (att.size || 0) <= 2 * 1024 * 1024) ? dataUrl : downloadUrl,
                });
              }
            }
          } catch (parseError) {
            console.warn('[IMAP] Error parsing MIME with simpleParser:', parseError);
            cleanBody = msg.source.toString();
            cleanText = cleanBody.replace(/<[^>]+>/g, ' ').slice(0, 150);
          }
        }

        // Final safety check: if cleanBody still contains raw headers, extract the body section
        if (cleanBody.includes('Delivered-To:') || cleanBody.includes('Received:') || cleanBody.includes('Content-Type: multipart/')) {
          const parts = cleanBody.split(/\r?\n\r?\n/);
          if (parts.length > 1) {
            const contentParts = parts.filter(
              (p) =>
                !/^(Delivered-To|Received|X-|ARC-|DKIM|Authentication|From|To|Subject|Message-ID|MIME-Version|Content-Type):/i.test(
                  p.trim()
                )
            );
            if (contentParts.length > 0) {
              cleanBody = contentParts.join('\n\n').replace(/--[a-zA-Z0-9_-]+(--)?/g, '').trim();
              cleanText = cleanBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            }
          }
        }

        const envelope = msg.envelope;
        const fromName = cleanFromName || envelope?.from?.[0]?.name || envelope?.from?.[0]?.address?.split('@')[0] || '';
        const fromAddress = cleanFromEmail || envelope?.from?.[0]?.address || '';
        const subject = cleanSubject || envelope?.subject || '(Sem assunto)';

        messages.push({
          id: msg.uid.toString(),
          uid: msg.uid,
          from: {
            name: fromName,
            address: fromAddress,
          },
          to:
            envelope?.to?.map((t) => ({
              name: t.name || t.address || '',
              address: t.address || '',
            })) || [],
          subject: subject,
          date: envelope?.date || new Date(),
          body: headersOnly ? '' : (cleanBody || '(Mensagem vazia)'),
          textPreview: cleanText,
          isRead: msg.flags?.has('\\Seen') || false,
          starred: msg.flags?.has('\\Flagged') || false,
          folder: folder.toLowerCase(),
          attachments: parsedAttachments,
        });

        count++;
        if (count >= limit) break;
      }

      await client.logout();

      // Sort newest first
      messages.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      return messages;
    } catch (error) {
      console.error('[IMAP] Failed to list messages for:', email, error);
      try {
        await client.logout();
      } catch {}
      throw error;
    }
  }

  /**
   * Get a specific message by UID
   */
  async getAttachmentBuffer(
    email: string,
    password: string,
    uid: number,
    folder: string = 'INBOX',
    partIndex: number = 0,
    filenameHint?: string,
    customConfig?: ExternalServerConfig
  ): Promise<{ buffer: Buffer; filename: string; contentType: string } | null> {
    const config = await this.resolveServerConfig(email, customConfig);
    const client = this.createImapClient(email, password, config);

    try {
      await client.connect();
      await this.openMailboxSmart(client, folder);

      for await (const msg of client.fetch(uid.toString(), { source: true, uid: true }, { uid: true })) {
        if (msg.source) {
          const parsed = await simpleParser(msg.source);
          const atts = parsed.attachments || [];
          let target: (typeof atts)[number] | undefined = atts[partIndex];
          if (!target && filenameHint) {
            const lowerHint = filenameHint.toLowerCase();
            target = atts.find((a) => (a.filename || '').toLowerCase() === lowerHint);
          }
          if (target && target.content) {
            await client.logout();
            return {
              buffer: Buffer.isBuffer(target.content) ? target.content : Buffer.from(target.content),
              filename: target.filename || filenameHint || 'anexo',
              contentType: target.contentType || 'application/octet-stream',
            };
          }
        }
      }

      await client.logout();
      return null;
    } catch (error) {
      console.error('[IMAP] Failed to get attachment buffer:', error);
      try {
        await client.logout();
      } catch {}
      return null;
    }
  }

  async getMessage(
    email: string,
    password: string,
    uid: number,
    folder: string = 'INBOX',
    customConfig?: ExternalServerConfig
  ): Promise<IMAPMessage | null> {
    const config = await this.resolveServerConfig(email, customConfig);
    const client = this.createImapClient(email, password, config);

    try {
      await client.connect();
      await this.openMailboxSmart(client, folder);

      let message: IMAPMessage | null = null;
      for await (const msg of client.fetch(uid.toString(), { envelope: true, source: true, flags: true, uid: true }, { uid: true })) {
        let cleanBody = '';
        let cleanText = '';
        const parsedAttachments: Array<{
          filename: string;
          size: number;
          contentType: string;
          url?: string;
          cid?: string;
          related?: boolean;
        }> = [];

        let cleanSubject = '';
        let cleanFromName = '';
        let cleanFromEmail = '';

        if (msg.source) {
          try {
            const parsed = await simpleParser(msg.source);
            cleanBody = (parsed.html as string) || parsed.textAsHtml || parsed.text || '';
            cleanText = (parsed.text || '').replace(/\s+/g, ' ').trim();
            cleanSubject = parsed.subject || '';
            cleanFromName = parsed.from?.value?.[0]?.name || '';
            cleanFromEmail = parsed.from?.value?.[0]?.address || '';

            if (parsed.attachments && parsed.attachments.length > 0) {
              for (let attIdx = 0; attIdx < parsed.attachments.length; attIdx++) {
                const att = parsed.attachments[attIdx];
                const rawCid = (att.cid || (att.contentId ? att.contentId.replace(/^<|>$/g, '') : '')).trim();
                const isImage = (att.contentType || '').startsWith('image/');
                const isInline = !!att.related || (cleanBody && rawCid ? cleanBody.includes(rawCid) : false);
                const b64 = att.content ? att.content.toString('base64') : '';
                const dataUrl = (isImage && b64) ? `data:${att.contentType || 'image/png'};base64,${b64}` : '';
                const downloadUrl = `/api/webmail/attachment?email=${encodeURIComponent(email)}&folder=${encodeURIComponent(folder)}&uid=${msg.uid}&part=${attIdx}&filename=${encodeURIComponent(att.filename || 'anexo')}`;

                // Resolver e embutir imediatamente assinaturas e imagens inline (cid:) no corpo HTML
                if (dataUrl && cleanBody) {
                  if (rawCid) {
                    const escCid = rawCid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    cleanBody = cleanBody.replace(new RegExp(`(["'\\s])cid:${escCid}(["'\\s>])`, 'gi'), `$1${dataUrl}$2`);
                    cleanBody = cleanBody.replace(new RegExp(`(["'\\s])cid:<${escCid}>(["'\\s>])`, 'gi'), `$1${dataUrl}$2`);
                    const cidBase = rawCid.split('@')[0];
                    if (cidBase && cidBase !== rawCid) {
                      const escBase = cidBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                      cleanBody = cleanBody.replace(new RegExp(`(["'\\s])cid:${escBase}(["'\\s>])`, 'gi'), `$1${dataUrl}$2`);
                    }
                  }
                  if (att.filename) {
                    const escFn = att.filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    cleanBody = cleanBody.replace(new RegExp(`(["'\\s])cid:${escFn}(["'\\s>])`, 'gi'), `$1${dataUrl}$2`);
                  }
                }

                parsedAttachments.push({
                  filename: att.filename || 'anexo',
                  size: att.size || (att.content ? att.content.length : 0),
                  contentType: att.contentType || 'application/octet-stream',
                  cid: rawCid || undefined,
                  related: isInline,
                  url: dataUrl && (isInline || (att.size || 0) <= 2 * 1024 * 1024) ? dataUrl : downloadUrl,
                });
              }
            }
          } catch {
            cleanBody = msg.source.toString();
            cleanText = cleanBody.replace(/<[^>]+>/g, ' ').slice(0, 150);
          }
        }

        if (cleanBody.includes('Delivered-To:') || cleanBody.includes('Received:') || cleanBody.includes('Content-Type: multipart/')) {
          const parts = cleanBody.split(/\r?\n\r?\n/);
          if (parts.length > 1) {
            const contentParts = parts.filter(
              (p) =>
                !/^(Delivered-To|Received|X-|ARC-|DKIM|Authentication|From|To|Subject|Message-ID|MIME-Version|Content-Type):/i.test(
                  p.trim()
                )
            );
            if (contentParts.length > 0) {
              cleanBody = contentParts.join('\n\n').replace(/--[a-zA-Z0-9_-]+(--)?/g, '').trim();
              cleanText = cleanBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            }
          }
        }

        const envelope = msg.envelope;
        const fromName = cleanFromName || envelope?.from?.[0]?.name || envelope?.from?.[0]?.address?.split('@')[0] || '';
        const fromAddress = cleanFromEmail || envelope?.from?.[0]?.address || '';
        const subject = cleanSubject || envelope?.subject || '(Sem assunto)';

        message = {
          id: msg.uid.toString(),
          uid: msg.uid,
          from: {
            name: fromName,
            address: fromAddress,
          },
          to:
            envelope?.to?.map((t) => ({
              name: t.name || t.address || '',
              address: t.address || '',
            })) || [],
          subject: subject,
          date: envelope?.date || new Date(),
          body: cleanBody || '(Mensagem vazia)',
          textPreview: cleanText,
          isRead: msg.flags?.has('\\Seen') || false,
          starred: msg.flags?.has('\\Flagged') || false,
          folder: folder.toLowerCase(),
          attachments: parsedAttachments,
        };
      }

      await client.logout();
      return message;
    } catch (error) {
      console.error('[IMAP] Failed to get message for:', email, error);
      try {
        await client.logout();
      } catch {}
      return null;
    }
  }

  /**
   * Mark a message as read/unread
   */
  async markAsRead(
    email: string,
    password: string,
    uid: number,
    isRead: boolean,
    folder: string = 'INBOX',
    customConfig?: ExternalServerConfig
  ): Promise<void> {
    const config = await this.resolveServerConfig(email, customConfig);
    const client = this.createImapClient(email, password, config);

    try {
      await client.connect();
      await this.openMailboxSmart(client, folder);

      const target = await client.fetchOne(uid.toString(), { flags: true }, { uid: true });
      if (target) {
        const flags = new Set(target.flags);
        if (isRead) {
          flags.add('\\Seen');
        } else {
          flags.delete('\\Seen');
        }
        await client.messageFlagsSet(uid.toString(), Array.from(flags), { uid: true });
      }

      await client.logout();
    } catch (error) {
      console.error('[IMAP] Failed to mark as read for:', email, error);
      try {
        await client.logout();
      } catch {}
      throw error;
    }
  }

  /**
   * Toggle star / flagged
   */
  async toggleStar(
    email: string,
    password: string,
    uid: number,
    starred: boolean,
    folder: string = 'INBOX',
    customConfig?: ExternalServerConfig
  ): Promise<void> {
    const config = await this.resolveServerConfig(email, customConfig);
    const client = this.createImapClient(email, password, config);

    try {
      await client.connect();
      await this.openMailboxSmart(client, folder);

      const target = await client.fetchOne(uid.toString(), { flags: true }, { uid: true });
      if (target) {
        const flags = new Set(target.flags);
        if (starred) {
          flags.add('\\Flagged');
        } else {
          flags.delete('\\Flagged');
        }
        await client.messageFlagsSet(uid.toString(), Array.from(flags), { uid: true });
      }

      await client.logout();
    } catch (error) {
      console.error('[IMAP] Failed to toggle star for:', email, error);
      try {
        await client.logout();
      } catch {}
      throw error;
    }
  }

  /**
   * Move a message to another folder
   */
  async moveMessage(
    email: string,
    password: string,
    uid: number,
    fromFolder: string,
    toFolder: string,
    customConfig?: ExternalServerConfig
  ): Promise<void> {
    const config = await this.resolveServerConfig(email, customConfig);
    const client = this.createImapClient(email, password, config);

    try {
      await client.connect();
      await this.openMailboxSmart(client, fromFolder);
      const destPath = await this.resolveMailboxPath(client, toFolder);
      await client.messageMove(uid.toString(), destPath, { uid: true });
      await client.logout();
    } catch (error) {
      console.error('[IMAP] Failed to move message for:', email, error);
      try {
        await client.logout();
      } catch {}
      throw error;
    }
  }

  /**
   * Delete a message
   */
  async deleteMessage(
    email: string,
    password: string,
    uid: number,
    folder: string = 'INBOX',
    customConfig?: ExternalServerConfig
  ): Promise<void> {
    const config = await this.resolveServerConfig(email, customConfig);
    const client = this.createImapClient(email, password, config);

    try {
      await client.connect();
      await this.openMailboxSmart(client, folder);
      await client.messageDelete(uid.toString(), { uid: true });
      await client.logout();
    } catch (error) {
      console.error('[IMAP] Failed to delete message for:', email, error);
      try {
        await client.logout();
      } catch {}
      throw error;
    }
  }

  async deleteAllMessages(
    email: string,
    password: string,
    folder: string = 'INBOX',
    customConfig?: ExternalServerConfig
  ): Promise<number> {
    const config = await this.resolveServerConfig(email, customConfig);
    const client = this.createImapClient(email, password, config);

    try {
      await client.connect();
      const mailbox = await this.openMailboxSmart(client, folder);
      if (!mailbox || mailbox.exists === 0) {
        await client.logout();
        return 0;
      }
      const total = mailbox.exists;
      await client.messageDelete('1:*');
      await client.logout();
      return total;
    } catch (error) {
      console.error('[IMAP] Failed to delete all messages for:', email, error);
      try {
        await client.logout();
      } catch {}
      throw error;
    }
  }

  /**
   * Send an email via SMTP and save a copy to the IMAP Sent folder
   */
  async sendEmail(options: SMTPSendOptions, password: string, customConfig?: ExternalServerConfig): Promise<void> {
    const config = await this.resolveServerConfig(options.from, customConfig);
    const transporter = this.createSmtpTransporter(options.from, password, config);

    const customHeaders: Record<string, string> = {};
    if (options.priority === 'high') {
      customHeaders['X-Priority'] = '1 (Highest)';
      customHeaders['X-MSMail-Priority'] = 'High';
      customHeaders['Importance'] = 'High';
    } else if (options.priority === 'low') {
      customHeaders['X-Priority'] = '5 (Lowest)';
      customHeaders['X-MSMail-Priority'] = 'Low';
      customHeaders['Importance'] = 'Low';
    }

    const mailPayload = {
      from: options.from,
      to: options.to.join(', '),
      cc: options.cc && options.cc.length > 0 ? options.cc.join(', ') : undefined,
      bcc: options.bcc && options.bcc.length > 0 ? options.bcc.join(', ') : undefined,
      subject: options.subject,
      text: options.text,
      html: options.html,
      attachments: options.attachments,
      priority: (options.priority === 'high' ? 'high' : options.priority === 'low' ? 'low' : 'normal') as 'high' | 'low' | 'normal',
      inReplyTo: options.inReplyTo,
      references: options.references,
      headers: customHeaders,
    };

    try {
      await transporter.sendMail(mailPayload);
    } catch (smtpErr: any) {
      const msg = String(smtpErr?.message || smtpErr?.code || '');
      const isTimeoutOrConnErr = /timeout|ETIMEDOUT|ECONNREFUSED|ESOCKET|ENOTFOUND|ECONNRESET/i.test(msg);
      // Fallback automático para STARTTLS porta 587 se a porta 465 (SSL) falhar por bloqueio de rede
      if (isTimeoutOrConnErr && config.smtpPort === 465) {
        console.warn(`[SMTP] Porta 465 falhou (${msg}); tentando fallback STARTTLS na porta 587 para ${config.smtpHost}...`);
        const fallbackTransporter = this.createSmtpTransporter(options.from, password, {
          ...config,
          smtpPort: 587,
          smtpSecure: 'starttls',
        });
        await fallbackTransporter.sendMail(mailPayload);
      } else {
        throw smtpErr;
      }
    }

    // Save a copy to Sent folder on IMAP
    await this.appendSentMessage(options, password, config);
  }

  /**
   * Append a sent message copy to IMAP Sent folder (usable even when sent via HTTPS API like Resend)
   */
  async appendSentMessage(
    options: SMTPSendOptions,
    password: string,
    customConfig?: ExternalServerConfig
  ): Promise<void> {
    const config = await this.resolveServerConfig(options.from, customConfig);
    try {
      const client = this.createImapClient(options.from, password, config);
      await client.connect();
      const sentFolder = await this.resolveMailboxPath(client, 'Sent');

      const mailGen = nodemailer.createTransport({ streamTransport: true, newline: 'windows' });
      const rawMessage = await new Promise<Buffer>((resolve, reject) => {
        mailGen.sendMail(
          {
            from: options.from,
            to: options.to.join(', '),
            cc: options.cc && options.cc.length > 0 ? options.cc.join(', ') : undefined,
            bcc: options.bcc && options.bcc.length > 0 ? options.bcc.join(', ') : undefined,
            subject: options.subject,
            text: options.text,
            html: options.html,
            inReplyTo: options.inReplyTo,
            references: options.references,
            attachments: options.attachments,
          },
          (err, info) => {
            if (err) return reject(err);
            const chunks: Buffer[] = [];
            const stream = (info as any).message;
            if (stream && typeof stream.on === 'function') {
              stream.on('data', (chunk: Buffer) => chunks.push(chunk));
              stream.on('end', () => resolve(Buffer.concat(chunks)));
              stream.on('error', reject);
            } else {
              resolve(Buffer.from(''));
            }
          }
        );
      });

      if (rawMessage && rawMessage.length > 0) {
        try {
          await client.append(sentFolder, rawMessage, ['\\Seen']);
        } catch {
          try {
            await client.mailboxCreate(sentFolder);
            await client.append(sentFolder, rawMessage, ['\\Seen']);
          } catch {
            try {
              await client.append('INBOX.Sent', rawMessage, ['\\Seen']);
            } catch {}
          }
        }
      }

      await client.logout();
    } catch (appendErr) {
      console.warn('[IMAP] Could not append sent message to IMAP Sent folder:', appendErr);
    }
  }

  async saveDraftMessage(
    options: {
      from: string;
      to?: string[];
      cc?: string[];
      bcc?: string[];
      subject: string;
      text?: string;
      html?: string;
    },
    password: string,
    previousUid?: number,
    customConfig?: ExternalServerConfig
  ): Promise<number | null> {
    const config = await this.resolveServerConfig(options.from, customConfig);
    const client = this.createImapClient(options.from, password, config);

    try {
      await client.connect();
      const draftsFolder = await this.resolveMailboxPath(client, 'Drafts');
      await this.openMailboxSmart(client, draftsFolder);

      if (previousUid && Number.isFinite(previousUid) && previousUid > 0) {
        try {
          await client.messageDelete(String(previousUid), { uid: true });
        } catch {}
      }

      const mailGen = nodemailer.createTransport({ streamTransport: true, newline: 'windows' });
      const rawMessage = await new Promise<Buffer>((resolve, reject) => {
        mailGen.sendMail(
          {
            from: options.from,
            to: options.to && options.to.length > 0 ? options.to.join(', ') : undefined,
            cc: options.cc && options.cc.length > 0 ? options.cc.join(', ') : undefined,
            bcc: options.bcc && options.bcc.length > 0 ? options.bcc.join(', ') : undefined,
            subject: options.subject || '(Sem assunto)',
            text: options.text,
            html: options.html,
          },
          (err, info) => {
            if (err) return reject(err);
            const chunks: Buffer[] = [];
            const stream = (info as any).message;
            if (stream && typeof stream.on === 'function') {
              stream.on('data', (chunk: Buffer) => chunks.push(chunk));
              stream.on('end', () => resolve(Buffer.concat(chunks)));
              stream.on('error', reject);
            } else {
              resolve(Buffer.from(''));
            }
          }
        );
      });

      let newUid: number | null = null;
      if (rawMessage && rawMessage.length > 0) {
        const appendRes: any = await client.append(draftsFolder, rawMessage, ['\\Draft', '\\Seen']);
        if (appendRes && typeof appendRes.uid === 'number') {
          newUid = appendRes.uid;
        }
      }

      await client.logout();
      return newUid;
    } catch (err) {
      console.warn('[IMAP] Could not save draft to IMAP Drafts folder:', err);
      try {
        await client.logout();
      } catch {}
      return null;
    }
  }

  /**
   * Fetch recent unread messages in INBOX for autonomous AI agent inspection (does NOT mark as read)
   */
  async listRecentUnreadForAgent(
    email: string,
    password: string,
    maxAgeHours: number = 24,
    limit: number = 20,
    customConfig?: ExternalServerConfig
  ): Promise<IncomingAgentMessage[]> {
    const config = await this.resolveServerConfig(email, customConfig);
    const client = this.createImapClient(email, password, config);
    const results: IncomingAgentMessage[] = [];

    try {
      await client.connect();
      const mailbox = await this.openMailboxSmart(client, 'INBOX');
      if (!mailbox || mailbox.exists === 0) {
        await client.logout();
        return [];
      }

      const sinceDate = new Date(Date.now() - Math.max(1, maxAgeHours) * 3600 * 1000);
      const searchResult = await client.search({ seen: false, since: sinceDate }, { uid: true });
      const uids = Array.isArray(searchResult) ? searchResult : [];
      if (uids.length === 0) {
        await client.logout();
        return [];
      }

      const targetUids = uids.slice(-Math.max(1, limit));
      const uidRange = targetUids.join(',');

      for await (const msg of client.fetch(uidRange, { envelope: true, source: true, flags: true, uid: true }, { uid: true })) {
        if (!msg.source) continue;
        try {
          const parsed = await simpleParser(msg.source);
          const getHeader = (name: string): string | undefined => {
            const val = parsed.headers?.get(name.toLowerCase());
            if (!val) return undefined;
            if (typeof val === 'string') return val;
            if (typeof val === 'object' && 'text' in val && typeof (val as any).text === 'string') return (val as any).text;
            if (typeof val === 'object' && 'value' in val) return String((val as any).value);
            return String(val);
          };

          const rawFrom = parsed.from?.value?.[0];
          const fromAddress = (rawFrom?.address || msg.envelope?.from?.[0]?.address || '').trim().toLowerCase();
          const fromName = (rawFrom?.name || msg.envelope?.from?.[0]?.name || '').trim();
          const messageId = (parsed.messageId || msg.envelope?.messageId || `uid:${msg.uid}`).trim();
          const refsRaw = parsed.references;
          const references = Array.isArray(refsRaw) ? refsRaw.map(String) : refsRaw ? [String(refsRaw)] : [];
          const replyTo = parsed.replyTo?.value?.[0]?.address?.trim().toLowerCase();
          const toList = (msg.envelope?.to || []).map((t) => (t.address || '').toLowerCase()).filter(Boolean);

          results.push({
            uid: msg.uid,
            messageId,
            references,
            from: { name: fromName, address: fromAddress },
            replyTo,
            to: toList,
            subject: parsed.subject || msg.envelope?.subject || '(Sem assunto)',
            date: parsed.date || msg.envelope?.date || new Date(),
            text: (parsed.text || '').trim(),
            html: typeof parsed.html === 'string' ? parsed.html : (parsed.textAsHtml || ''),
            headers: {
              autoSubmitted: getHeader('auto-submitted'),
              precedence: getHeader('precedence'),
              listUnsubscribe: getHeader('list-unsubscribe'),
              xAutoResponseSuppress: getHeader('x-auto-response-suppress'),
            },
          });
        } catch (parseErr) {
          console.warn('[IMAP Agent] Failed parsing unread UID', msg.uid, parseErr);
        }
      }

      await client.logout();
      return results;
    } catch (err) {
      try { await client.logout(); } catch {}
      throw err;
    }
  }
}

// Singleton instance
export const migaduImapSmtp = new MigaduImapSmtpService();
