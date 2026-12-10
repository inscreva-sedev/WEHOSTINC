import crypto from 'crypto';
import { lookupDnsRecords } from './dnsLookup';
import { inspectSslCertificate } from './sslChecker';
import { checkWebsiteAccessibility } from './websiteChecker';
import { dispatchMessage, addAdminNotification } from '@/lib/notifications';
import type { IDomainMonitor, IDomainMonitorHistoryEntry } from '@/models/DomainMonitor';

export async function runDomainMonitorCheck(monitor: IDomainMonitor): Promise<IDomainMonitorHistoryEntry> {
  const [dnsRes, sslRes, webRes] = await Promise.all([
    lookupDnsRecords(monitor.domain, 'ALL', { timeoutMs: 6000 }).catch(() => null),
    inspectSslCertificate(monitor.domain, { timeoutMs: 6000, includeTlsMatrix: false }).catch(() => null),
    checkWebsiteAccessibility(`https://${monitor.domain}`, { timeoutMs: 7000 }).catch(() => null),
  ]);

  const aRecords = (dnsRes?.records.filter((r) => r.type === 'A').map((r) => r.value) || []).sort();
  const mxRecords = (
    dnsRes?.records.filter((r) => r.type === 'MX').map((r) => `${r.priority ?? 0}:${r.value}`) || []
  ).sort();
  const nsRecords = (dnsRes?.records.filter((r) => r.type === 'NS').map((r) => r.value) || []).sort();

  const snapshotPayload = JSON.stringify({ a: aRecords, mx: mxRecords, ns: nsRecords });
  const dnsHash = crypto.createHash('sha256').update(snapshotPayload).digest('hex').slice(0, 16);
  const dnsChanged = Boolean(monitor.lastDnsHash && dnsRes && monitor.lastDnsHash !== dnsHash);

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
    alertsTriggered.push('Alteração detetada nos registos DNS (A / MX / NS).');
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
    monitor.lastDnsSnapshot = { a: aRecords, mx: mxRecords, ns: nsRecords };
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
    const summaryText = alertsTriggered.join('\n• ');

    try {
      await dispatchMessage({
        recipientEmail: recipient,
        recipientName: recipient.split('@')[0],
        subject: `[Alerta Domain Monitoring] ${monitor.domain} - ${status.toUpperCase()}`,
        body: `Olá,\n\nA monitorização contínua da WEHOSTHERE detetou os seguintes eventos no domínio ${monitor.domain}:\n\n• ${summaryText}\n\nData da verificação: ${entry.checkedAt.toLocaleString('pt-MZ')}\nAcompanhe os detalhes em: https://www.wehosthere.com/tools`,
        isAutomatic: true,
        eventType: 'domain_monitor_alert',
      });
    } catch (emailErr) {
      console.warn('[DomainMonitor] Erro ao enviar alerta por e-mail:', emailErr);
    }

    try {
      await addAdminNotification({
        title: `🛰️ Monitor Domínio (${status.toUpperCase()}): ${monitor.domain}`,
        message: alertsTriggered[0],
        type: 'system',
        link: '/tools?tool=monitoring',
        userEmail: monitor.ownerEmail,
      });
    } catch { }
  }

  await monitor.save();
  return entry;
}
