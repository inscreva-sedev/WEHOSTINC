import dns from 'dns/promises';
import net from 'net';
import type {
  BlacklistCheckResult,
  BlacklistProviderHit,
  CertificateTransparencyEntry,
  CertificateTransparencyResult,
  NetworkDiagnosticsResult,
} from './types';
import {
  assertSafePublicHostname,
  assertSafePublicUrl,
  isBlockedIp,
  normalizeAndValidateDomain,
  normalizeAndValidateIp,
} from './validators';
import { lookupReverseDns } from './dnsExtended';
import { lookupIpAddress } from './ipLookup';

const DNSBL_ZONES: Array<{ provider: string; zone: string }> = [
  { provider: 'Spamhaus ZEN', zone: 'zen.spamhaus.org' },
  { provider: 'Barracuda Central', zone: 'b.barracudacentral.org' },
  { provider: 'SpamCop', zone: 'bl.spamcop.net' },
  { provider: 'SORBS DNSBL', zone: 'dnsbl.sorbs.net' },
];

const ALLOWED_DIAGNOSTIC_PORTS = new Map<number, string>([
  [21, 'FTP'],
  [22, 'SSH'],
  [25, 'SMTP'],
  [53, 'DNS'],
  [80, 'HTTP'],
  [110, 'POP3'],
  [143, 'IMAP'],
  [443, 'HTTPS'],
  [465, 'SMTPS'],
  [587, 'SMTP Submission'],
  [993, 'IMAPS'],
  [995, 'POP3S'],
  [3306, 'MySQL'],
  [5432, 'PostgreSQL'],
  [8080, 'HTTP Alt'],
  [8443, 'HTTPS Alt'],
]);

async function resolveSafeTargetIp(rawTarget: string): Promise<{ ip: string; version: 4 | 6; hostname: string }> {
  const clean = rawTarget.trim();
  if (net.isIP(clean.replace(/^\[|\]$/g, ''))) {
    const validated = normalizeAndValidateIp(clean);
    if (!validated.isPublic) {
      throw new Error('Endereços IP privados ou reservados são bloqueados por segurança.');
    }
    return { ip: validated.ip, version: validated.version, hostname: validated.ip };
  }

  const domain = normalizeAndValidateDomain(clean);
  await assertSafePublicHostname(domain);
  const recs = await dns.lookup(domain, { all: true });
  const pub = recs.find((r) => r?.address && !isBlockedIp(r.address));
  if (!pub) {
    throw new Error('Não foi possível resolver um IP público seguro para este destino.');
  }
  return {
    ip: pub.address,
    version: net.isIPv6(pub.address) ? 6 : 4,
    hostname: domain,
  };
}

export async function checkDnsBlacklists(
  rawTarget: string,
  timeoutMs = 5000
): Promise<BlacklistCheckResult> {
  let targetIp: string | null = null;
  let targetLabel = rawTarget.trim().toLowerCase();

  try {
    const resolved = await resolveSafeTargetIp(rawTarget);
    targetIp = resolved.ip;
    targetLabel = resolved.hostname;
  } catch (err: any) {
    throw new Error(err?.message || 'Destino inválido para verificação de Blacklist.');
  }

  if (!targetIp || net.isIPv4(targetIp) === false) {
    return {
      target: targetLabel,
      resolvedIp: targetIp,
      listedCount: 0,
      cleanCount: 0,
      providers: DNSBL_ZONES.map((z) => ({
        provider: z.provider,
        zone: z.zone,
        listed: false,
        returnCode: null,
        status: 'error',
      })),
      checkedAt: new Date().toISOString(),
    };
  }

  const reversedOctets = targetIp.split('.').reverse().join('.');
  const resolver = new dns.Resolver();
  resolver.setServers(['1.1.1.1', '8.8.8.8']);

  const providers: BlacklistProviderHit[] = await Promise.all(
    DNSBL_ZONES.map(async (item): Promise<BlacklistProviderHit> => {
      const lookupHost = `${reversedOctets}.${item.zone}`;
      try {
        const res = await Promise.race([
          resolver.resolve4(lookupHost),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Timeout')), timeoutMs)),
        ]);
        const code = res[0] || '127.0.0.2';
        return {
          provider: item.provider,
          zone: item.zone,
          listed: true,
          returnCode: code,
          status: 'listed',
        };
      } catch (err: any) {
        if (err?.code === 'ENOTFOUND' || err?.code === 'ENODATA') {
          return {
            provider: item.provider,
            zone: item.zone,
            listed: false,
            returnCode: null,
            status: 'clean',
          };
        }
        return {
          provider: item.provider,
          zone: item.zone,
          listed: false,
          returnCode: null,
          status: 'error',
        };
      }
    })
  );

  return {
    target: targetLabel,
    resolvedIp: targetIp,
    listedCount: providers.filter((p) => p.listed).length,
    cleanCount: providers.filter((p) => p.status === 'clean').length,
    providers,
    checkedAt: new Date().toISOString(),
  };
}

export async function lookupCertificateTransparency(
  rawDomain: string,
  timeoutMs = 8000
): Promise<CertificateTransparencyResult> {
  const domain = normalizeAndValidateDomain(rawDomain);
  const url = `https://crt.sh/?q=${encodeURIComponent(domain)}&output=json`;
  await assertSafePublicUrl(url, ['https:']);

  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'WEHOSTHERE-DomainTools/1.0' },
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`Servidor Certificate Transparency (crt.sh) respondeu HTTP ${res.status}.`);
  }

  const rawList = (await res.json()) as any[];
  if (!Array.isArray(rawList)) {
    return {
      domain,
      totalFound: 0,
      entries: [],
      source: 'crt.sh Certificate Transparency Logs',
      checkedAt: new Date().toISOString(),
    };
  }

  const deduped = new Map<string, CertificateTransparencyEntry>();
  for (const row of rawList) {
    const serial = row?.serial_number ? String(row.serial_number) : String(row?.id || Math.random());
    if (deduped.has(serial)) continue;
    const names = String(row?.name_value || '')
      .split(/\r?\n/)
      .map((n) => n.trim())
      .filter(Boolean);
    deduped.set(serial, {
      id: typeof row?.id === 'number' ? row.id : null,
      issuerName: row?.issuer_name ? String(row.issuer_name) : null,
      commonName: row?.common_name ? String(row.common_name) : null,
      nameValues: Array.from(new Set(names)).slice(0, 12),
      notBefore: row?.not_before ? String(row.not_before) : null,
      notAfter: row?.not_after ? String(row.not_after) : null,
      serialNumber: row?.serial_number ? String(row.serial_number) : null,
    });
    if (deduped.size >= 20) break;
  }

  return {
    domain,
    totalFound: rawList.length,
    entries: Array.from(deduped.values()),
    source: 'crt.sh Certificate Transparency Logs',
    checkedAt: new Date().toISOString(),
  };
}

function measureTcpConnect(ip: string, port: number, timeoutMs: number): Promise<{ open: boolean; latencyMs: number | null }> {
  return new Promise((resolve) => {
    const start = Date.now();
    let settled = false;
    const socket = net.createConnection({ host: ip, port });

    const finish = (open: boolean) => {
      if (settled) return;
      settled = true;
      const elapsed = Date.now() - start;
      try {
        socket.destroy();
      } catch {}
      resolve({ open, latencyMs: open ? elapsed : null });
    };

    socket.setTimeout(timeoutMs);
    socket.on('connect', () => finish(true));
    socket.on('timeout', () => finish(false));
    socket.on('error', () => finish(false));
  });
}

export async function runNetworkDiagnostics(
  rawTarget: string,
  requestedPorts?: number[],
  timeoutMs = 5000
): Promise<NetworkDiagnosticsResult> {
  const { ip, version, hostname } = await resolveSafeTargetIp(rawTarget);

  // Strict port allowlist enforcement (prevents arbitrary port scanning)
  const defaultPorts = [80, 443, 25, 587, 53, 22];
  const filteredPorts = Array.from(
    new Set(
      (requestedPorts && requestedPorts.length > 0 ? requestedPorts : defaultPorts).filter((p) =>
        ALLOWED_DIAGNOSTIC_PORTS.has(Number(p))
      )
    )
  ).slice(0, 8);

  // 3 TCP RTT latency samples on port 443 (fallback to 80 if 443 unreachable)
  let pingPort = 443;
  const firstProbe = await measureTcpConnect(ip, 443, Math.min(timeoutMs, 2500));
  const samplesMs: number[] = [];

  if (firstProbe.open && firstProbe.latencyMs !== null) {
    samplesMs.push(firstProbe.latencyMs);
    const second = await measureTcpConnect(ip, 443, Math.min(timeoutMs, 2500));
    const third = await measureTcpConnect(ip, 443, Math.min(timeoutMs, 2500));
    if (second.open && second.latencyMs !== null) samplesMs.push(second.latencyMs);
    if (third.open && third.latencyMs !== null) samplesMs.push(third.latencyMs);
  } else {
    pingPort = 80;
    for (let i = 0; i < 3; i++) {
      const p = await measureTcpConnect(ip, 80, Math.min(timeoutMs, 2500));
      if (p.open && p.latencyMs !== null) samplesMs.push(p.latencyMs);
    }
  }

  const minMs = samplesMs.length > 0 ? Math.min(...samplesMs) : null;
  const maxMs = samplesMs.length > 0 ? Math.max(...samplesMs) : null;
  const avgMs =
    samplesMs.length > 0 ? Math.round(samplesMs.reduce((a, b) => a + b, 0) / samplesMs.length) : null;
  const jitterMs = minMs !== null && maxMs !== null ? maxMs - minMs : null;
  const packetLossPercent = Math.round(((3 - samplesMs.length) / 3) * 100);

  const [portResults, ptrRes, ipMeta, blRes] = await Promise.all([
    Promise.all(
      filteredPorts.map(async (port) => {
        const probe = await measureTcpConnect(ip, port, Math.min(timeoutMs, 2200));
        return {
          port,
          service: ALLOWED_DIAGNOSTIC_PORTS.get(port) || 'Service',
          open: probe.open,
          latencyMs: probe.latencyMs,
        };
      })
    ),
    lookupReverseDns(ip, 3000),
    lookupIpAddress(ip, { timeoutMs: 4500 }).catch(() => null),
    checkDnsBlacklists(ip, 3000).catch(() => null),
  ]);

  // Safe route/ASN trace summary (no arbitrary ICMP/shell execution in serverless)
  const traceHops: NetworkDiagnosticsResult['trace']['hops'] = [
    { hop: 1, node: 'wehosthere-edge (Vercel / Cloud Gateway)', rttMs: 1, location: 'Edge Origin' },
    {
      hop: 2,
      node: ipMeta?.asn ? `${ipMeta.asn} (${ipMeta.isp || ipMeta.organization || 'Transit'})` : 'Public Internet Transit',
      rttMs: avgMs !== null ? Math.max(1, Math.round(avgMs * 0.6)) : null,
      location: ipMeta?.country || null,
    },
    {
      hop: 3,
      node: ptrRes.hostnames[0] ? `${ptrRes.hostnames[0]} (${ip})` : `${hostname} (${ip})`,
      rttMs: avgMs,
      location: [ipMeta?.city, ipMeta?.country].filter(Boolean).join(', ') || null,
    },
  ];

  const listedCount = blRes?.listedCount ?? 0;
  const riskLevel = listedCount >= 2 ? 'high' : listedCount === 1 ? 'medium' : 'low';
  const repNotes: string[] = [];
  if (listedCount > 0) repNotes.push(`Listado em ${listedCount} lista(s) DNSBL.`);
  else repNotes.push('Nenhuma listagem encontrada nas blacklists DNSBL consultadas.');
  if (ptrRes.hostnames.length === 0) repNotes.push('Sem registo Reverse DNS (PTR) configurado para o IP.');

  return {
    target: hostname,
    resolvedIp: ip,
    ipVersion: version,
    ping: {
      port: pingPort,
      samplesMs,
      minMs,
      avgMs,
      maxMs,
      jitterMs,
      packetLossPercent,
    },
    ports: portResults,
    trace: {
      method: 'asn-hop-summary',
      asn: ipMeta?.asn || null,
      isp: ipMeta?.isp || null,
      country: ipMeta?.country || null,
      hops: traceHops,
      note: 'Traçado seguro baseado em rota ASN/RDAP e sonda TCP RTT (ICMP bruto desativado por segurança em ambiente serverless).',
    },
    reputation: {
      isPublic: true,
      riskLevel,
      listedOnBlacklists: listedCount,
      reverseDns: ptrRes.hostnames,
      notes: repNotes,
    },
    checkedAt: new Date().toISOString(),
  };
}
