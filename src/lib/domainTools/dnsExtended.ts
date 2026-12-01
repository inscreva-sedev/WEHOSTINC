import { Resolver } from 'dns/promises';
import type {
  DnsPropagationResolverResult,
  DnsPropagationResult,
  DnsRecordType,
  DnssecResult,
  ReverseDnsResult,
} from './types';
import {
  normalizeAndValidateDomain,
  normalizeAndValidateIp,
  normalizeDnsRecordType,
  assertSafePublicUrl,
} from './validators';

interface PublicDnsResolverSpec {
  name: string;
  ip: string;
  region: string;
  dohUrl?: string;
}

const PROPAGATION_RESOLVERS: PublicDnsResolverSpec[] = [
  {
    name: 'Cloudflare',
    ip: '1.1.1.1',
    region: 'Global Anycast (Cloudflare)',
    dohUrl: 'https://cloudflare-dns.com/dns-query',
  },
  {
    name: 'Google Public DNS',
    ip: '8.8.8.8',
    region: 'Global Anycast (Google)',
    dohUrl: 'https://dns.google/resolve',
  },
  {
    name: 'Quad9 Security',
    ip: '9.9.9.9',
    region: 'Europa / EUA (Quad9)',
    dohUrl: 'https://dns.quad9.net:5053/dns-query',
  },
  {
    name: 'OpenDNS (Cisco)',
    ip: '208.67.222.222',
    region: 'América do Norte / Global',
    dohUrl: 'https://doh.opendns.com/dns-query',
  },
  {
    name: 'AdGuard DNS',
    ip: '94.140.14.14',
    region: 'Europa / Chipre',
    dohUrl: 'https://dns.adguard-dns.com/resolve',
  },
];

async function queryDohJson(url: string, timeoutMs: number): Promise<any> {
  await assertSafePublicUrl(url, ['https:']);
  const res = await fetch(url, {
    headers: { Accept: 'application/dns-json' },
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function querySingleResolver(
  spec: PublicDnsResolverSpec,
  domain: string,
  recordType: Exclude<DnsRecordType, 'ALL'>,
  timeoutMs: number
): Promise<DnsPropagationResolverResult> {
  const startedAt = Date.now();

  // Try direct UDP/TCP resolver first on its explicit IP
  try {
    const resolver = new Resolver();
    resolver.setServers([spec.ip]);

    let values: string[] = [];
    let ttl: number | null = null;

    switch (recordType) {
      case 'A': {
        const recs = await resolver.resolve4(domain, { ttl: true });
        values = recs.map((r) => r.address);
        ttl = recs[0]?.ttl ?? null;
        break;
      }
      case 'AAAA': {
        const recs = await resolver.resolve6(domain, { ttl: true });
        values = recs.map((r) => r.address);
        ttl = recs[0]?.ttl ?? null;
        break;
      }
      case 'MX': {
        const recs = await resolver.resolveMx(domain);
        values = recs.map((r) => `${r.priority} ${r.exchange.replace(/\.$/, '').toLowerCase()}`);
        break;
      }
      case 'CNAME': {
        values = (await resolver.resolveCname(domain)).map((v) => v.replace(/\.$/, '').toLowerCase());
        break;
      }
      case 'TXT': {
        values = (await resolver.resolveTxt(domain)).map((parts) => parts.join(''));
        break;
      }
      case 'NS': {
        values = (await resolver.resolveNs(domain)).map((v) => v.replace(/\.$/, '').toLowerCase());
        break;
      }
      case 'SOA': {
        const r = await resolver.resolveSoa(domain);
        values = [`${r.nsname} (serial ${r.serial})`];
        ttl = r.minttl ?? null;
        break;
      }
      case 'CAA': {
        const recs = await resolver.resolveCaa(domain);
        values = recs.map((r: any) => JSON.stringify(r));
        break;
      }
      case 'SRV': {
        const recs = await resolver.resolveSrv(domain);
        values = recs.map((r) => `${r.priority} ${r.weight} ${r.port} ${r.name}`);
        break;
      }
    }

    const sorted = values.sort();
    return {
      resolverName: spec.name,
      resolverIp: spec.ip,
      region: spec.region,
      values: sorted,
      ttl,
      latencyMs: Date.now() - startedAt,
      status: sorted.length > 0 ? 'resolved' : 'empty',
    };
  } catch (err: any) {
    if (err?.code === 'ENODATA' || err?.code === 'ENOTFOUND') {
      return {
        resolverName: spec.name,
        resolverIp: spec.ip,
        region: spec.region,
        values: [],
        ttl: null,
        latencyMs: Date.now() - startedAt,
        status: 'empty',
      };
    }

    // Fallback to DoH for resolvers whose UDP 53 may be throttled in serverless environments
    if (spec.dohUrl) {
      try {
        const json = await queryDohJson(
          `${spec.dohUrl}?name=${encodeURIComponent(domain)}&type=${encodeURIComponent(recordType)}`,
          Math.min(timeoutMs, 4500)
        );
        const answers = Array.isArray(json?.Answer) ? json.Answer : [];
        const values = answers
          .map((a: any) => String(a?.data || '').replace(/^"|"$/g, '').trim())
          .filter(Boolean)
          .sort();
        const ttl = typeof answers[0]?.TTL === 'number' ? answers[0].TTL : null;
        return {
          resolverName: `${spec.name} (DoH)`,
          resolverIp: spec.ip,
          region: spec.region,
          values,
          ttl,
          latencyMs: Date.now() - startedAt,
          status: values.length > 0 ? 'resolved' : 'empty',
        };
      } catch (dohErr: any) {
        return {
          resolverName: spec.name,
          resolverIp: spec.ip,
          region: spec.region,
          values: [],
          ttl: null,
          latencyMs: Date.now() - startedAt,
          status: 'error',
          error: dohErr?.message || err?.message || 'Erro de resolução',
        };
      }
    }

    return {
      resolverName: spec.name,
      resolverIp: spec.ip,
      region: spec.region,
      values: [],
      ttl: null,
      latencyMs: Date.now() - startedAt,
      status: 'error',
      error: err?.message || 'Erro de resolução',
    };
  }
}

export async function checkDnsPropagation(
  rawDomain: string,
  rawType: string = 'A',
  options: { timeoutMs?: number } = {}
): Promise<DnsPropagationResult> {
  const domain = normalizeAndValidateDomain(rawDomain);
  const requested = normalizeDnsRecordType(rawType === 'ALL' ? 'A' : rawType);
  const recordType = (requested === 'ALL' ? 'A' : requested) as Exclude<DnsRecordType, 'ALL'>;
  const timeoutMs = options.timeoutMs ?? 6000;

  const resolvers = await Promise.all(
    PROPAGATION_RESOLVERS.map((spec) => querySingleResolver(spec, domain, recordType, timeoutMs))
  );

  const signatureCounts = new Map<string, { values: string[]; count: number }>();
  for (const r of resolvers) {
    if (r.status === 'resolved') {
      const sig = r.values.join('|');
      const prev = signatureCounts.get(sig);
      signatureCounts.set(sig, { values: r.values, count: (prev?.count || 0) + 1 });
    }
  }

  let majorityValues: string[] = [];
  let maxVotes = 0;
  signatureCounts.forEach((entry) => {
    if (entry.count > maxVotes) {
      maxVotes = entry.count;
      majorityValues = entry.values;
    }
  });

  const nonErrorCount = resolvers.filter((r) => r.status !== 'error').length;
  const consistent = signatureCounts.size <= 1 && maxVotes > 0;
  const propagationPercentage =
    nonErrorCount > 0 ? Math.round((maxVotes / nonErrorCount) * 100) : 0;

  return {
    domain,
    recordType,
    consistent,
    propagationPercentage,
    majorityValues,
    resolvers,
    checkedAt: new Date().toISOString(),
  };
}

export function buildReverseArpaName(ip: string, version: 4 | 6): string {
  if (version === 4) {
    return `${ip.split('.').reverse().join('.')}.in-addr.arpa`;
  }
  const expandIpv6 = (addr: string): string => {
    const [left, right] = addr.split('::');
    const leftGroups = left ? left.split(':').filter(Boolean) : [];
    const rightGroups = right !== undefined ? right.split(':').filter(Boolean) : [];
    const missing = 8 - (leftGroups.length + rightGroups.length);
    const full = [
      ...leftGroups,
      ...(missing > 0 ? Array(missing).fill('0') : []),
      ...rightGroups,
    ];
    return full.map((g) => g.padStart(4, '0')).join('');
  };
  return `${expandIpv6(ip).split('').reverse().join('.')}.ip6.arpa`;
}

export async function lookupReverseDns(rawIp: string, timeoutMs = 5000): Promise<ReverseDnsResult> {
  const { ip, version } = normalizeAndValidateIp(rawIp);
  const arpaName = buildReverseArpaName(ip, version);
  const resolver = new Resolver();
  resolver.setServers(['1.1.1.1', '8.8.8.8']);

  try {
    const ptrs = await Promise.race([
      resolver.reverse(ip),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Timeout PTR')), timeoutMs)),
    ]);
    return {
      ip,
      version,
      arpaName,
      hostnames: ptrs.map((h) => h.replace(/\.$/, '').toLowerCase()),
      provider: 'Node DNS Reverse (PTR)',
      checkedAt: new Date().toISOString(),
    };
  } catch (err: any) {
    if (err?.code === 'ENOTFOUND' || err?.code === 'ENODATA') {
      return {
        ip,
        version,
        arpaName,
        hostnames: [],
        provider: 'Node DNS Reverse (PTR)',
        checkedAt: new Date().toISOString(),
      };
    }

    try {
      const json = await queryDohJson(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(arpaName)}&type=PTR`,
        timeoutMs
      );
      const hostnames = Array.isArray(json?.Answer)
        ? json.Answer.map((a: any) => String(a?.data || '').replace(/\.$/, '').toLowerCase()).filter(Boolean)
        : [];
      return {
        ip,
        version,
        arpaName,
        hostnames,
        provider: 'Cloudflare DoH PTR',
        checkedAt: new Date().toISOString(),
      };
    } catch {
      return {
        ip,
        version,
        arpaName,
        hostnames: [],
        provider: 'Node DNS Reverse (PTR)',
        checkedAt: new Date().toISOString(),
      };
    }
  }
}

export async function checkDnssec(rawDomain: string, timeoutMs = 6000): Promise<DnssecResult> {
  const domain = normalizeAndValidateDomain(rawDomain);

  const [cfA, ggA, cfDs, cfDnskey] = await Promise.allSettled([
    queryDohJson(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=A&do=1`, timeoutMs),
    queryDohJson(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=A&do=1`, timeoutMs),
    queryDohJson(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=DS&do=1`, timeoutMs),
    queryDohJson(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=DNSKEY&do=1`, timeoutMs),
  ]);

  const cfAData = cfA.status === 'fulfilled' ? cfA.value : null;
  const ggAData = ggA.status === 'fulfilled' ? ggA.value : null;
  const dsData = cfDs.status === 'fulfilled' ? cfDs.value : null;
  const keyData = cfDnskey.status === 'fulfilled' ? cfDnskey.value : null;

  const adFlagCloudflare = Boolean(cfAData?.AD);
  const adFlagGoogle = Boolean(ggAData?.AD);

  const dsRecords: string[] = Array.isArray(dsData?.Answer)
    ? dsData.Answer.filter((a: any) => Number(a?.type) === 43).map((a: any) => String(a.data))
    : [];

  const dnskeyCount: number = Array.isArray(keyData?.Answer)
    ? keyData.Answer.filter((a: any) => Number(a?.type) === 48).length
    : 0;

  const enabled = dsRecords.length > 0 || dnskeyCount > 0 || adFlagCloudflare || adFlagGoogle;
  const validated = adFlagCloudflare || adFlagGoogle;

  let statusMessage = 'DNSSEC não configurado neste domínio.';
  if (validated && dsRecords.length > 0) {
    statusMessage = 'DNSSEC ativo e assinado com validação criptográfica (flag AD confirmada).';
  } else if (enabled && !validated) {
    statusMessage = 'Registos DNSSEC parciais detetados, mas a cadeia de confiança não validou totalmente.';
  } else if (validated) {
    statusMessage = 'Validação DNSSEC confirmada pelos resolvedores.';
  }

  return {
    domain,
    enabled,
    validated,
    adFlagCloudflare,
    adFlagGoogle,
    dsRecords,
    dnskeyCount,
    statusMessage,
    checkedAt: new Date().toISOString(),
  };
}
