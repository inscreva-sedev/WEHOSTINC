import crypto from 'crypto';
import { lookupDnsRecords } from './dnsLookup';
import { inspectSslCertificate } from './sslChecker';
import { checkWebsiteAccessibility } from './websiteChecker';
import { dispatchMessage, addAdminNotification } from '@/lib/notifications';
import { sendPushToAdmins, sendPushToUser } from '@/lib/pushService';
import type { IDomainMonitor, IDomainMonitorHistoryEntry } from '@/models/DomainMonitor';

function sortedEqual(a: string[] = [], b: string[] = []): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

async function sendSlackDomainAlert(text: string): Promise<void> {
  const webhookUrl = (process.env.SLACK_WEBHOOK_URL || '').trim();
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(6000),
    });
  } catch (err) {
    console.warn('[DomainMonitor] Erro ao enviar alerta para Slack:', err);
  }
}

export async function runDomainMonitorCheck(monitor: IDomainMonitor): Promise<IDomainMonitorHistoryEntry> {
  const [dnsRes, wwwDnsRes, dmarcDnsRes, sslRes, webRes] = await Promise.all([
    lookupDnsRecords(monitor.domain, 'ALL', { timeoutMs: 6000 }).catch(() => null),
    lookupDnsRecords(`www.${monitor.domain}`, 'ALL', { timeoutMs: 5000 }).catch(() => null),
    lookupDnsRecords(`_dmarc.${monitor.domain}`, 'TXT', { timeoutMs: 5000 }).catch(() => null),
    inspectSslCertificate(monitor.domain, { timeoutMs: 6000, includeTlsMatrix: false }).catch(() => null),
    checkWebsiteAccessibility(`https://${monitor.domain}`, { timeoutMs: 7000 }).catch(() => null),
  ]);

  const aRecords = (dnsRes?.records.filter((r) => r.type === 'A').map((r) => r.value) || []).sort();
  const mxRecords = (
    dnsRes?.records.filter((r) => r.type === 'MX').map((r) => `${r.priority ?? 0}:${r.value}`) || []
  ).sort();
  const nsRecords = (dnsRes?.records.filter((r) => r.type === 'NS').map((r) => r.value) || []).sort();
  const txtRecords = (dnsRes?.records.filter((r) => r.type === 'TXT').map((r) => r.value) || []).sort();
  // Se existir CNAME em www (ex.: Vercel), ignorar os IPs A dinâmicos do destino para evitar falsos positivos
  const wwwCnames = wwwDnsRes?.records.filter((r) => r.type === 'CNAME').map((r) => `CNAME:${r.value}`) || [];
  const wwwAs = wwwDnsRes?.records.filter((r) => r.type === 'A').map((r) => `A:${r.value}`) || [];
  const wwwRecords = (wwwCnames.length > 0 ? wwwCnames : wwwAs).sort();
  const dmarcRecords = (dmarcDnsRes?.records.filter((r) => r.type === 'TXT').map((r) => r.value) || []).sort();

  const prev = monitor.lastDnsSnapshot || { a: [], mx: [], ns: [] };
  const snapshotPayload = JSON.stringify({
    a: aRecords,
    mx: mxRecords,
    ns: nsRecords,
    txt: txtRecords,
    www: wwwRecords,
    dmarc: dmarcRecords,
  });
  const dnsHash = crypto.createHash('sha256').update(snapshotPayload).digest('hex').slice(0, 16);

  // Detetar exatamente quais categorias DNS mudaram (evita falsos positivos se uma consulta opcional falhou)
  const changedFields: string[] = [];
  if (monitor.lastDnsHash && dnsRes) {
    if (!sortedEqual(prev.a || [], aRecords)) changedFields.push('A');
    if (!sortedEqual(prev.mx || [], mxRecords)) changedFields.push('MX');
    if (!sortedEqual(prev.ns || [], nsRecords)) changedFields.push('NS');
    if (!sortedEqual(prev.txt || [], txtRecords)) changedFields.push('TXT');
  }
  if (monitor.lastDnsHash && wwwDnsRes && Array.isArray(prev.www)) {
    if (!sortedEqual(prev.www, wwwRecords)) changedFields.push('www');
  }
  if (monitor.lastDnsHash && dmarcDnsRes && Array.isArray(prev.dmarc)) {
    if (!sortedEqual(prev.dmarc, dmarcRecords)) changedFields.push('_dmarc');
  }
  const dnsChanged = changedFields.length > 0;

  const httpReachable = Boolean(webRes?.reachable);
  const sslDaysRemaining = sslRes?.daysRemaining ?? null;
  const sslValid = sslRes ? sslRes.valid : null;

  const alertsTriggered: string[] = [];
  if (monitor.alertOnHttpDown && !httpReachable) {
    alertsTriggered.push(
      `Website inacessível (${webRes?.statusCode ? `HTTP ${webRes.statusCode}` : webRes?.error || 'Sem resposta'}).`
    );
  }
  if (
    sslDaysRemaining !== null &&
    sslDaysRemaining <= (monitor.alertOnSslExpiringDays || 14)
  ) {
    alertsTriggered.push(
      sslDaysRemaining <= 0
        ? 'Certificado SSL/TLS expirado!'
        : `Certificado SSL/TLS expira em ${sslDaysRemaining} dia(s).`
    );
  } else if (sslValid === false) {
    alertsTriggered.push(`Certificado SSL inválido: ${sslRes?.validReason || 'Erro TLS'}.`);
  }
  if (monitor.alertOnDnsChange && dnsChanged) {
    alertsTriggered.push(`Alteração detetada nos registos DNS (${changedFields.join(', ')}).`);
  }

  let status: IDomainMonitor['lastStatus'] = 'healthy';
  if (!httpReachable || sslValid === false || (sslDaysRemaining !== null && sslDaysRemaining <= 0)) {
    status = 'critical';
  } else if (alertsTriggered.length > 0) {
    status = 'warning';
  }

  const entry: IDomainMonitorHistoryEntry = {
    checkedAt: new Date(),
    httpReachable,
    httpStatus: webRes?.statusCode ?? null,
    httpResponseMs: webRes?.responseTimeMs ?? null,
    sslValid,
    sslDaysRemaining,
    dnsHash,
    dnsChanged,
    alertsTriggered,
  };

  monitor.lastCheckedAt = entry.checkedAt;
  monitor.lastStatus = status;
  monitor.lastHttpStatus = entry.httpStatus;
  monitor.lastSslDaysRemaining = sslDaysRemaining;
  if (dnsRes) {
    monitor.lastDnsSnapshot = {
      a: aRecords,
      mx: mxRecords,
      ns: nsRecords,
      txt: txtRecords,
      www: wwwDnsRes ? wwwRecords : (prev.www || []),
      dmarc: dmarcDnsRes ? dmarcRecords : (prev.dmarc || []),
    };
    monitor.lastDnsHash = dnsHash;
  }
  monitor.history.unshift(entry);
  if (monitor.history.length > 40) {
    monitor.history = monitor.history.slice(0, 40);
  }

  // Send alerts when cooldown expired
  const cooldownMs = (monitor.cooldownMinutes || 120) * 60 * 1000;
  const canSendAlert =
    alertsTriggered.length > 0 &&
    (!monitor.lastAlertSentAt || Date.now() - monitor.lastAlertSentAt.getTime() >= cooldownMs);

  if (canSendAlert) {
    monitor.lastAlertSentAt = new Date();
    const recipient = monitor.alertEmail || monitor.ownerEmail;
    const summaryText = alertsTriggered.join('\n- ');
    const alertTitle = `Monitor Domínio (${status.toUpperCase()}): ${monitor.domain}`;
    const alertUrl = '/tools?tool=monitoring';

    try {
      await dispatchMessage({
        recipientEmail: recipient,
        recipientName: recipient.split('@')[0],
        subject: `[Alerta Domain Monitoring] ${monitor.domain} - ${status.toUpperCase()}`,
        body: `Olá,\n\nA monitorização contínua da WEHOSTHERE detetou os seguintes eventos no domínio ${monitor.domain}:\n\n- ${summaryText}\n\nData da verificação: ${entry.checkedAt.toLocaleString('pt-MZ')}\nAcompanhe os detalhes em: https://www.wehosthere.com${alertUrl}`,
        isAutomatic: true,
        eventType: 'domain_monitor_alert',
      });
    } catch (emailErr) {
      console.warn('[DomainMonitor] Erro ao enviar alerta por e-mail:', emailErr);
    }

    try {
      await addAdminNotification({
        title: alertTitle,
        message: alertsTriggered[0],
        type: 'system',
        link: alertUrl,
        userEmail: monitor.ownerEmail,
      });
    } catch { }

    try {
      await sendPushToAdmins({
        title: alertTitle,
        message: alertsTriggered[0],
        url: alertUrl,
        tag: `domain-monitor-${monitor.domain}`,
      });
    } catch { }

    if (monitor.ownerEmail) {
      try {
        await sendPushToUser(monitor.ownerEmail, {
          title: alertTitle,
          message: alertsTriggered[0],
          url: alertUrl,
          tag: `domain-monitor-${monitor.domain}`,
        });
      } catch { }
    }

    await sendSlackDomainAlert(
      `*[${status.toUpperCase()}] Domain Monitor - ${monitor.domain}*\n- ${summaryText}\nhttps://www.wehosthere.com${alertUrl}`
    );
  }

  await monitor.save();
  return entry;
}
