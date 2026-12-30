import dns from 'dns/promises';
import UnregisteredLoginInviteModel from '@/lib/models/UnregisteredLoginInvite';
import SecurityLogModel from '@/lib/models/SecurityLog';
import AdminNotificationModel from '@/lib/models/AdminNotification';
import BlockedLoginTargetModel from '@/lib/models/BlockedLoginTarget';
import {
  sendUnregisteredLoginInviteEmail,
  sendAdminSuspiciousLoginAlertEmail,
} from '@/lib/sendgrid';
import { normalizeCountryCode } from '@/lib/geoDetect';

const INVITE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias entre convites para o mesmo e-mail
const ADMIN_ALERT_COOLDOWN_MS = 60 * 60 * 1000; // 1 hora entre notificações repetidas do mesmo e-mail suspeito
const BLOCK_DURATION_MS = 24 * 60 * 60 * 1000; // 24 horas de bloqueio automático para IP + e-mail suspeito
const MEMORY_BLOCK_CACHE = new Map<string, { expiresAtMs: number; reason: string }>();
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const IGNORED_INTERNAL_DOMAINS = new Set([
  'guest.local',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'localhost',
]);

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.info',
  'tempmail.com',
  'temp-mail.org',
  '10minutemail.com',
  'yopmail.com',
  'throwawaymail.com',
  'trashmail.com',
  'getnada.com',
  'sharklasers.com',
  'dispostable.com',
  'fakeinbox.com',
  'maildrop.cc',
  'mohmal.com',
  'burnermail.io',
  'mailnesia.com',
  'mytemp.email',
  'mintemail.com',
  'spamgourmet.com',
  'tempail.com',
  'emailondeck.com',
]);

const BOT_USER_AGENT_REGEX =
  /bot|crawl|spider|curl|wget|python-requests|python-urllib|axios|node-fetch|go-http-client|headless|puppeteer|playwright|selenium|scrapy|postman|insomnia|httpclient|libwww|zgrab|masscan|sqlmap/i;

const SUSPICIOUS_LOCAL_PREFIXES = new Set([
  'admin',
  'administrator',
  'root',
  'webmaster',
  'postmaster',
  'hostmaster',
  'noreply',
  'no-reply',
  'scanner',
  'probe',
  'fuzz',
  'sqlmap',
  'testuser',
  'test123',
]);

async function hasValidMxRecord(domain: string): Promise<'valid' | 'invalid' | 'unknown'> {
  try {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('DNS_TIMEOUT')), 1500)
    );
    const records = await Promise.race([dns.resolveMx(domain), timeoutPromise]);
    if (Array.isArray(records) && records.length > 0) {
      return 'valid';
    }
    return 'invalid';
  } catch (err: any) {
    const code = err?.code || err?.message || '';
    if (code === 'ENOTFOUND' || code === 'ENODATA' || code === 'EREFUSED') {
      return 'invalid';
    }
    // Timeout ou falha temporária de rede: não penalizar como inválido
    return 'unknown';
  }
}

export async function detectBotOrSuspiciousAttempt(params: {
  email: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<{ suspicious: boolean; reason?: string }> {
  const cleanEmail = (params.email || '').trim().toLowerCase();
  const [localPart = '', domain = ''] = cleanEmail.split('@');
  const ua = (params.userAgent || '').trim();
  const ip = (params.ipAddress || '').trim();

  // 1. User-Agent ausente ou claramente automatizado
  if (!ua || BOT_USER_AGENT_REGEX.test(ua)) {
    return {
      suspicious: true,
      reason: !ua
        ? 'Requisição sem User-Agent (provável script/bot)'
        : 'User-Agent automatizado ou ferramenta de bot detetada',
    };
  }

  // 2. Domínio temporário / descartável
  if (DISPOSABLE_DOMAINS.has(domain)) {
    return {
      suspicious: true,
      reason: `Domínio de e-mail temporário/descartável (${domain})`,
    };
  }

  // 3. Padrão suspeito no prefixo ou comprimento anómalo
  if (SUSPICIOUS_LOCAL_PREFIXES.has(localPart)) {
    return {
      suspicious: true,
      reason: `Prefixo típico de varredura automatizada (${localPart}@...)`,
    };
  }
  const digitCount = (localPart.match(/\d/g) || []).length;
  if (localPart.length > 32 && !localPart.includes('.') && digitCount >= 8) {
    return {
      suspicious: true,
      reason: 'Padrão aleatório de caracteres típico de bot',
    };
  }

  // 4. Comportamento de rajada / credential stuffing nos últimos 10 minutos
  try {
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();

    if (ip && ip !== 'unknown') {
      const recentByIp = await SecurityLogModel.find({
        ipAddress: ip,
        createdAt: { $gte: tenMinAgo },
      })
        .select('email')
        .limit(20)
        .lean();

      const distinctEmails = new Set(recentByIp.map((r: any) => String(r.email || '').toLowerCase()));
      distinctEmails.add(cleanEmail);

      if (distinctEmails.size >= 2) {
        return {
          suspicious: true,
          reason: `IP ${ip} tentou ${distinctEmails.size} e-mails distintos em 10 minutos (possível bot)`,
        };
      }
      if (recentByIp.length >= 2) {
        return {
          suspicious: true,
          reason: `Múltiplas tentativas falhadas (${recentByIp.length + 1}) a partir do IP ${ip}`,
        };
      }
    }

    const recentByEmail = await SecurityLogModel.countDocuments({
      email: cleanEmail,
      createdAt: { $gte: fiveMinAgo },
    });
    if (recentByEmail >= 1) {
      return {
        suspicious: true,
        reason: `2+ tentativas rápidas (${recentByEmail + 1}) para e-mail não registado`,
      };
    }
  } catch {
    // Se falhar a consulta de histórico, continua para verificação MX
  }

  // 5. Verificação de registo MX no DNS do domínio
  const mxStatus = await hasValidMxRecord(domain);
  if (mxStatus === 'invalid') {
    return {
      suspicious: true,
      reason: `Domínio "${domain}" inexistente ou sem servidor de e-mail (MX)`,
    };
  }

  return { suspicious: false };
}

export async function blockLoginTarget(params: {
  email?: string;
  ipAddress?: string;
  reason: string;
  durationMs?: number;
}): Promise<void> {
  const durationMs = params.durationMs ?? BLOCK_DURATION_MS;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAtMs = now + durationMs;
  const expiresAt = new Date(expiresAtMs).toISOString();

  const targets: Array<{ target: string; kind: 'email' | 'ip' }> = [];
  const cleanEmail = (params.email || '').trim().toLowerCase();
  if (cleanEmail && EMAIL_REGEX.test(cleanEmail)) {
    targets.push({ target: cleanEmail, kind: 'email' });
  }
  const cleanIp = (params.ipAddress || '').trim().toLowerCase();
  if (cleanIp && cleanIp !== 'unknown' && cleanIp !== '127.0.0.1' && cleanIp !== '::1') {
    targets.push({ target: cleanIp, kind: 'ip' });
  }

  for (const item of targets) {
    MEMORY_BLOCK_CACHE.set(item.target, { expiresAtMs, reason: params.reason });
    try {
      await BlockedLoginTargetModel.findOneAndUpdate(
        { target: item.target },
        {
          target: item.target,
          kind: item.kind,
          reason: params.reason,
          blockedAt: nowIso,
          expiresAt,
        },
        { upsert: true }
      );
    } catch {
      // Cache em memória já garante bloqueio imediato
    }
  }
}

export async function isLoginTargetBlocked(
  email?: string,
  ipAddress?: string
): Promise<{ blocked: boolean; reason?: string }> {
  const now = Date.now();
  const candidates: string[] = [];
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanIp = (ipAddress || '').trim().toLowerCase();

  if (cleanEmail) candidates.push(cleanEmail);
  if (cleanIp && cleanIp !== 'unknown') candidates.push(cleanIp);
  if (candidates.length === 0) return { blocked: false };

  for (const c of candidates) {
    const cached = MEMORY_BLOCK_CACHE.get(c);
    if (cached && cached.expiresAtMs > now) {
      return { blocked: true, reason: cached.reason };
    }
  }

  try {
    const nowIso = new Date(now).toISOString();
    const doc = await BlockedLoginTargetModel.findOne({
      target: { $in: candidates },
      expiresAt: { $gt: nowIso },
    }).lean();

    if (doc) {
      MEMORY_BLOCK_CACHE.set(doc.target, {
        expiresAtMs: new Date(doc.expiresAt).getTime(),
        reason: doc.reason,
      });
      return { blocked: true, reason: doc.reason };
    }
  } catch {
    // Fallback silencioso
  }

  return { blocked: false };
}

/**
 * Captura tentativas de login de e-mails sem conta registada:
 * - Se for identificado como bot/suspeito: NÃO envia convite, regista na auditoria e notifica o admin.
 * - Se parecer um utilizador real: envia convite para criar conta (cooldown de 7 dias).
 */
export async function captureAndInviteUnregisteredLogin(params: {
  email: string;
  country?: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<{ captured: boolean; emailSent: boolean; suspicious?: boolean; reason?: string }> {
  const cleanEmail = (params.email || '').trim().toLowerCase();
  if (!cleanEmail || cleanEmail.length > 254 || !EMAIL_REGEX.test(cleanEmail)) {
    return { captured: false, emailSent: false };
  }

  const domain = cleanEmail.split('@')[1] || '';
  if (!domain || IGNORED_INTERNAL_DOMAINS.has(domain)) {
    return { captured: false, emailSent: false };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const country = normalizeCountryCode(params.country);
  const ipAddress = (params.ipAddress || '').trim();

  try {
    const existing = await UnregisteredLoginInviteModel.findOne({ email: cleanEmail }).lean();
    const botCheck = await detectBotOrSuspiciousAttempt({
      email: cleanEmail,
      ipAddress,
      userAgent: params.userAgent,
    });

    if (botCheck.suspicious) {
      const reason = botCheck.reason || 'Comportamento suspeito detetado';
      const lastAlertMs = existing?.lastAlertedAt ? new Date(existing.lastAlertedAt).getTime() : NaN;
      const shouldAlertAdmin =
        Number.isNaN(lastAlertMs) || now.getTime() - lastAlertMs >= ADMIN_ALERT_COOLDOWN_MS;

      await UnregisteredLoginInviteModel.findOneAndUpdate(
        { email: cleanEmail },
        {
          $inc: { attempts: 1 },
          $set: {
            email: cleanEmail,
            status: 'suspicious_bot',
            suspiciousReason: reason,
            lastAttemptAt: nowIso,
            ...(shouldAlertAdmin ? { lastAlertedAt: nowIso } : {}),
            ...(country !== 'XX' ? { country } : {}),
            ...(ipAddress ? { ipAddress } : {}),
          },
        },
        { upsert: true }
      );

      if (shouldAlertAdmin) {
        await Promise.allSettled([
          blockLoginTarget({
            email: cleanEmail,
            ipAddress,
            reason,
          }),
          SecurityLogModel.create({
            id: `${Date.now()}_bot_${Math.random().toString(36).slice(2, 7)}`,
            email: cleanEmail,
            type: 'suspicious_bot',
            message: `Bot/e-mail suspeito bloqueado (IP + E-mail): ${reason}. Convite não enviado.`,
            ipAddress,
            country: country !== 'XX' ? country : '',
            createdAt: nowIso,
          }),
          AdminNotificationModel.create({
            title: '🤖 Bot / E-mail suspeito bloqueado no login',
            message: `Tentativa com e-mail não registado (${cleanEmail}${country !== 'XX' ? ` • ${country}` : ''}) identificada como suspeita: ${reason}. E-mail e IP bloqueados por 24h e nenhum convite foi enviado.`,
            type: 'system',
            link: '/admin#sec-auditoria',
            userEmail: cleanEmail,
            metadata: {
              email: cleanEmail,
              ipAddress,
              country,
              reason,
              blocked: true,
            },
          }),
          sendAdminSuspiciousLoginAlertEmail({
            email: cleanEmail,
            ipAddress,
            country,
            reason,
          }),
        ]);
      } else {
        await blockLoginTarget({ email: cleanEmail, ipAddress, reason });
      }

      console.warn('[UnregisteredLoginInvite] Suspeito/Bot ignorado:', cleanEmail, '-', reason);
      return { captured: true, emailSent: false, suspicious: true, reason };
    }

    // Utilizador aparentemente legítimo -> verificar cooldown de 7 dias
    const lastInvitedMs = existing?.lastInvitedAt ? new Date(existing.lastInvitedAt).getTime() : NaN;
    const withinCooldown = !Number.isNaN(lastInvitedMs) && now.getTime() - lastInvitedMs < INVITE_COOLDOWN_MS;

    if (withinCooldown) {
      await UnregisteredLoginInviteModel.updateOne(
        { email: cleanEmail },
        {
          $inc: { attempts: 1 },
          $set: {
            lastAttemptAt: nowIso,
            ...(country !== 'XX' ? { country } : {}),
            ...(ipAddress ? { ipAddress } : {}),
          },
        }
      );
      return { captured: true, emailSent: false, suspicious: false };
    }

    await UnregisteredLoginInviteModel.findOneAndUpdate(
      { email: cleanEmail },
      {
        $inc: { attempts: 1 },
        $set: {
          email: cleanEmail,
          status: 'invited',
          suspiciousReason: '',
          lastAttemptAt: nowIso,
          lastInvitedAt: nowIso,
          ...(country !== 'XX' ? { country } : {}),
          ...(ipAddress ? { ipAddress } : {}),
        },
      },
      { upsert: true }
    );

    const res = await sendUnregisteredLoginInviteEmail(cleanEmail);
    if (!res?.success) {
      console.warn('[UnregisteredLoginInvite] Falha ao enviar convite para:', cleanEmail, res?.error);
      return { captured: true, emailSent: false, suspicious: false };
    }

    console.log('[UnregisteredLoginInvite] Convite de registo enviado para:', cleanEmail);
    return { captured: true, emailSent: true, suspicious: false };
  } catch (err) {
    console.error('[UnregisteredLoginInvite] Erro ao processar convite:', err);
    return { captured: false, emailSent: false };
  }
}
