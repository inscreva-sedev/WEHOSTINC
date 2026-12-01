import { Resolver } from 'dns/promises';
import type { NameserverHostEntry, NameserverLookupResult } from './types';
import { normalizeAndValidateDomain, isBlockedIp } from './validators';
import { lookupDnsRecords } from './dnsLookup';

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timeout')), timeoutMs);
    promise.then(
      (res) => {
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function probeNameserverHealth(nsIp: string, domain: string, timeoutMs: number): Promise<{ responsive: boolean; durationMs: number }> {
  const start = Date.now();
  try {
    const nsResolver = new Resolver();
    nsResolver.setServers([nsIp]);
    const records = await withTimeout(nsResolver.resolveSoa(domain).catch(() => nsResolver.resolveNs(domain)), timeoutMs);
    return {
      responsive: Boolean(records),
      durationMs: Date.now() - start,
    };
  } catch {
    return {
      responsive: false,
      durationMs: Date.now() - start,
    };
  }
}

export async function lookupNameservers(
  rawDomain: string,
  options: { timeoutMs?: number } = {}
): Promise<NameserverLookupResult> {
  const domain = normalizeAndValidateDomain(rawDomain);
  const timeoutMs = options.timeoutMs ?? 6000;

  const relatedDns = await lookupDnsRecords(domain, 'ALL', { timeoutMs });
  const nsHosts = Array.from(
    new Set(
      relatedDns.records
        .filter((r) => r.type === 'NS')
        .map((r) => r.value.replace(/\.$/, '').toLowerCase().trim())
        .filter(Boolean)
    )
  );

  const resolver = new Resolver();
  resolver.setServers(['1.1.1.1', '8.8.8.8']);

  const nameserverEntries: NameserverHostEntry[] = await Promise.all(
    nsHosts.map(async (nsHost): Promise<NameserverHostEntry> => {
      const [ipv4, ipv6] = await Promise.all([
        withTimeout(resolver.resolve4(nsHost), Math.min(timeoutMs, 3500)).catch(() => [] as string[]),
        withTimeout(resolver.resolve6(nsHost), Math.min(timeoutMs, 3500)).catch(() => [] as string[]),
      ]);

      const allIps = [...ipv4, ...ipv6];
      if (allIps.some((ip) => isBlockedIp(ip))) {
        return {
          nameserver: nsHost,
          ipv4,
          ipv6,
          responsive: null,
          resolutionStatus: 'blocked_private',
          responseTimeMs: null,
        };
      }

      if (ipv4.length > 0) {
        const probe = await probeNameserverHealth(ipv4[0], domain, Math.min(timeoutMs, 3000));
        return {
          nameserver: nsHost,
          ipv4,
          ipv6,
          responsive: probe.responsive,
          resolutionStatus: probe.responsive ? 'reachable' : 'unresponsive',
          responseTimeMs: probe.durationMs,
        };
      }

      return {
        nameserver: nsHost,
        ipv4,
        ipv6,
        responsive: null,
        resolutionStatus: allIps.length > 0 ? 'reachable' : 'unknown',
        responseTimeMs: null,
      };
    })
  );

  const relatedA = relatedDns.records.filter((r) => r.type === 'A').map((r) => r.value);
  const relatedAaaa = relatedDns.records.filter((r) => r.type === 'AAAA').map((r) => r.value);
  const relatedMx = relatedDns.records
    .filter((r) => r.type === 'MX')
    .map((r) => ({ exchange: r.value, priority: r.priority ?? 0 }));
  const relatedSoa = relatedDns.records.find((r) => r.type === 'SOA')?.value || null;

  return {
    domain,
    nameservers: nameserverEntries,
    relatedRecords: {
      a: relatedA,
      aaaa: relatedAaaa,
      mx: relatedMx,
      soa: relatedSoa,
    },
    provider: relatedDns.provider,
    checkedAt: new Date().toISOString(),
  };
}
