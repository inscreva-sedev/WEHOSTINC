import { Resolver } from 'dns/promises';
import type { DnsLookupResult, DnsRecordRow, DnsRecordType } from './types';
import { normalizeAndValidateDomain, normalizeDnsRecordType, assertSafePublicUrl } from './validators';

const ALL_RECORD_TYPES: Array<Exclude<DnsRecordType, 'ALL'>> = [
  'A',
  'AAAA',
  'MX',
  'CNAME',
  'TXT',
  'NS',
  'SOA',
  'CAA',
  'SRV',
];

const DOH_TYPE_NUMBERS: Record<number, Exclude<DnsRecordType, 'ALL'>> = {
  1: 'A',
  2: 'NS',
  5: 'CNAME',
  6: 'SOA',
  15: 'MX',
  16: 'TXT',
  28: 'AAAA',
  33: 'SRV',
  257: 'CAA',
};

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout DNS (${label})`)), timeoutMs);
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

async function resolveViaNodeDns(
  resolver: Resolver,
  domain: string,
  type: Exclude<DnsRecordType, 'ALL'>,
  timeoutMs: number
): Promise<DnsRecordRow[]> {
  switch (type) {
    case 'A': {
      const records = await withTimeout(resolver.resolve4(domain, { ttl: true }), timeoutMs, 'A');
      return records.map((r) => ({ host: domain, type: 'A', value: r.address, ttl: r.ttl ?? null }));
    }
    case 'AAAA': {
      const records = await withTimeout(resolver.resolve6(domain, { ttl: true }), timeoutMs, 'AAAA');
      return records.map((r) => ({ host: domain, type: 'AAAA', value: r.address, ttl: r.ttl ?? null }));
    }
    case 'MX': {
      const records = await withTimeout(resolver.resolveMx(domain), timeoutMs, 'MX');
      return records.map((r) => ({
        host: domain,
        type: 'MX',
        value: r.exchange,
        ttl: null,
        priority: r.priority,
      }));
    }
    case 'CNAME': {
      const records = await withTimeout(resolver.resolveCname(domain), timeoutMs, 'CNAME');
      return records.map((r) => ({ host: domain, type: 'CNAME', value: r, ttl: null }));
    }
    case 'TXT': {
      const records = await withTimeout(resolver.resolveTxt(domain), timeoutMs, 'TXT');
      return records.map((chunks) => ({
        host: domain,
        type: 'TXT',
        value: Array.isArray(chunks) ? chunks.join('') : String(chunks),
        ttl: null,
      }));
    }
    case 'NS': {
      const records = await withTimeout(resolver.resolveNs(domain), timeoutMs, 'NS');
      return records.map((r) => ({ host: domain, type: 'NS', value: r, ttl: null }));
    }
    case 'SOA': {
      const r = await withTimeout(resolver.resolveSoa(domain), timeoutMs, 'SOA');
      return [
        {
          host: domain,
          type: 'SOA',
          value: `${r.nsname} ${r.hostmaster} (serial ${r.serial}, refresh ${r.refresh}s, retry ${r.retry}s, expire ${r.expire}s, minTTL ${r.minttl}s)`,
          ttl: r.minttl ?? null,
        },
      ];
    }
    case 'CAA': {
      const records = await withTimeout(resolver.resolveCaa(domain), timeoutMs, 'CAA');
      return records.map((r: any) => ({
        host: domain,
        type: 'CAA',
        value: `${r.critical ?? 0} ${r.issue ? `issue "${r.issue}"` : r.issuewild ? `issuewild "${r.issuewild}"` : r.iodef ? `iodef "${r.iodef}"` : JSON.stringify(r)}`,
        ttl: null,
      }));
    }
    case 'SRV': {
      const records = await withTimeout(resolver.resolveSrv(domain), timeoutMs, 'SRV');
      return records.map((r) => ({
        host: domain,
        type: 'SRV',
        value: `${r.name}:${r.port} (weight ${r.weight})`,
        ttl: null,
        priority: r.priority,
      }));
    }
  }
}

async function resolveViaDoh(
  dohBaseUrl: string,
  domain: string,
  type: Exclude<DnsRecordType, 'ALL'>,
  timeoutMs: number
): Promise<DnsRecordRow[]> {
  await assertSafePublicUrl(dohBaseUrl, ['https:']);
  const url = `${dohBaseUrl}?name=${encodeURIComponent(domain)}&type=${encodeURIComponent(type)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/dns-json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = await res.json();
    if (!Array.isArray(json?.Answer)) return [];

    return json.Answer.map((ans: any) => {
      const rawData = String(ans?.data || '').trim();
      const resolvedType = DOH_TYPE_NUMBERS[Number(ans?.type)] || type;
      let value = rawData.replace(/^"|"$/g, '');
      let priority: number | null = null;

      if (resolvedType === 'MX') {
        const parts = rawData.split(/\s+/);
        if (parts.length >= 2 && /^\d+$/.test(parts[0])) {
          priority = Number(parts[0]);
          value = parts.slice(1).join(' ');
        }
      }

      return {
        host: String(ans?.name || domain).replace(/\.$/, '').toLowerCase(),
        type: resolvedType,
        value,
        ttl: typeof ans?.TTL === 'number' ? ans.TTL : null,
        ...(priority !== null ? { priority } : {}),
      } satisfies DnsRecordRow;
    }).filter((r: DnsRecordRow) => r.type === type);
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupDnsRecords(
  rawDomain: string,
  rawType?: string | null,
  options: {
    dnsResolvers?: string[];
    dohPrimaryUrl?: string;
    dohSecondaryUrl?: string;
    timeoutMs?: number;
  } = {}
): Promise<DnsLookupResult> {
  const domain = normalizeAndValidateDomain(rawDomain);
  const recordType = normalizeDnsRecordType(rawType);
  const timeoutMs = options.timeoutMs ?? 6000;

  const resolver = new Resolver();
  try {
    resolver.setServers(
      options.dnsResolvers && options.dnsResolvers.length > 0 ? options.dnsResolvers : ['1.1.1.1', '8.8.8.8']
    );
  } catch {
    resolver.setServers(['1.1.1.1', '8.8.8.8']);
  }

  const targetTypes = recordType === 'ALL' ? ALL_RECORD_TYPES : [recordType];
  const rows: DnsRecordRow[] = [];
  const resolverErrors: { type: string; reason: string }[] = [];
  const dohCandidates = [
    options.dohPrimaryUrl || 'https://cloudflare-dns.com/dns-query',
    options.dohSecondaryUrl || 'https://dns.google/resolve',
  ];

  let usedDohFallback = false;

  await Promise.all(
    targetTypes.map(async (type) => {
      try {
        const nodeRecords = await resolveViaNodeDns(resolver, domain, type, timeoutMs);
        rows.push(...nodeRecords);
      } catch (nodeErr: any) {
        const code = nodeErr?.code || '';
        // ENODATA / ENOTFOUND means authoritatively absent for that record type — try DoH only on transient errors
        if (code === 'ENODATA' || code === 'ENOTFOUND') {
          return;
        }
        for (const dohUrl of dohCandidates) {
          try {
            const dohRecords = await resolveViaDoh(dohUrl, domain, type, Math.min(timeoutMs, 4500));
            usedDohFallback = true;
            rows.push(...dohRecords);
            return;
          } catch {
            // Try next DoH endpoint
          }
        }
        resolverErrors.push({ type, reason: nodeErr?.message || 'Erro na resolução DNS' });
      }
    })
  );

  // Also enrich TTL via DoH when Node dns records omitted TTL (e.g. MX/NS/TXT) for single specific lookups
  if (recordType !== 'ALL' && rows.some((r) => r.ttl === null)) {
    try {
      const dohRows = await resolveViaDoh(dohCandidates[0], domain, recordType, Math.min(timeoutMs, 3000));
      if (dohRows.length > 0) {
        const ttlMap = new Map(dohRows.map((d) => [d.value.replace(/\.$/, '').toLowerCase(), d.ttl]));
        for (const row of rows) {
          const matchedTtl = ttlMap.get(row.value.replace(/\.$/, '').toLowerCase());
          if (row.ttl === null && matchedTtl !== undefined && matchedTtl !== null) {
            row.ttl = matchedTtl;
          }
        }
      }
    } catch {
      // Optional TTL enrichment; non-blocking
    }
  }

  return {
    domain,
    recordType,
    records: rows,
    provider: usedDohFallback ? 'Node DNS + DNS-over-HTTPS' : 'Node DNS (1.1.1.1 / 8.8.8.8)',
    resolverErrors,
    checkedAt: new Date().toISOString(),
  };
}
