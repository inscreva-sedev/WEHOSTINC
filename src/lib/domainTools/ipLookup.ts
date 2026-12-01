import type { IpLookupResult } from './types';
import { normalizeAndValidateIp, assertSafePublicUrl } from './validators';

async function fetchJsonSafe(url: string, timeoutMs: number): Promise<any | null> {
  try {
    await assertSafePublicUrl(url, ['https:', 'http:']);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/rdap+json, application/json',
          'User-Agent': 'WEHOSTHERE-DomainTools/1.0',
        },
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!res.ok) return null;
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

function extractRdapOrgName(entities: any[]): { org: string | null; abuseEmails: string[] } {
  let org: string | null = null;
  const abuseEmails = new Set<string>();

  const walk = (list: any[]) => {
    for (const ent of list) {
      const roles: string[] = Array.isArray(ent?.roles) ? ent.roles : [];
      const vcard = Array.isArray(ent?.vcardArray) && Array.isArray(ent.vcardArray[1]) ? ent.vcardArray[1] : [];
      let fn: string | null = null;
      let email: string | null = null;

      for (const prop of vcard) {
        if (!Array.isArray(prop) || prop.length < 4) continue;
        const k = String(prop[0]).toLowerCase();
        if ((k === 'fn' || k === 'org') && typeof prop[3] === 'string' && !fn) fn = prop[3].trim();
        if (k === 'email' && typeof prop[3] === 'string') email = prop[3].trim();
      }

      if (!org && fn && roles.some((r) => ['registrant', 'administrative', 'noc'].includes(r))) {
        org = fn;
      } else if (!org && fn) {
        org = fn;
      }

      if (email && roles.includes('abuse')) {
        abuseEmails.add(email);
      }

      if (Array.isArray(ent?.entities)) {
        walk(ent.entities);
      }
    }
  };

  if (Array.isArray(entities)) walk(entities);
  return { org, abuseEmails: Array.from(abuseEmails) };
}

export async function lookupIpAddress(
  rawIp: string,
  options: {
    primaryProvider?: 'iana-rdap' | 'ipapi' | 'ipwhois';
    timeoutMs?: number;
  } = {}
): Promise<IpLookupResult> {
  const { ip, version, isPublic } = normalizeAndValidateIp(rawIp);
  const timeoutMs = options.timeoutMs ?? 7000;

  if (!isPublic) {
    return {
      ip,
      version,
      isPublic: false,
      country: null,
      countryCode: null,
      region: null,
      city: null,
      organization: 'Rede Privada / Reservada (RFC 1918 / Loopback / Link-Local)',
      isp: null,
      asn: null,
      networkName: 'Private / Reserved Range',
      networkCidr: null,
      handle: null,
      rir: 'IANA Reserved',
      rdapServer: null,
      sourceUrl: null,
      registrationDates: { registered: null, updated: null },
      abuseEmails: [],
      provider: 'IANA Validation',
      checkedAt: new Date().toISOString(),
    };
  }

  const rdapUrl = `https://rdap.org/ip/${encodeURIComponent(ip)}`;
  const primaryProvider = options.primaryProvider || 'iana-rdap';

  const fetchIpApi = async () => {
    const d = await fetchJsonSafe(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, Math.min(timeoutMs, 5000));
    return d && !d.error ? d : null;
  };

  const fetchIpWhois = async () => {
    const w = await fetchJsonSafe(`https://ipwho.is/${encodeURIComponent(ip)}`, Math.min(timeoutMs, 5000));
    if (!w || w.success === false) return null;
    return {
      country_name: w.country,
      country_code: w.country_code,
      region: w.region,
      city: w.city,
      org: w.connection?.org || w.connection?.isp,
      isp: w.connection?.isp,
      asn: w.connection?.asn ? `AS${w.connection.asn}` : null,
      network: w.connection?.domain || null,
    };
  };

  const [rdapData, primaryGeo] = await Promise.all([
    fetchJsonSafe(rdapUrl, timeoutMs),
    primaryProvider === 'ipwhois' ? fetchIpWhois() : fetchIpApi(),
  ]);

  let geoData = primaryGeo;
  if (!geoData) {
    geoData = primaryProvider === 'ipwhois' ? await fetchIpApi() : await fetchIpWhois();
  }

  if (!rdapData && !geoData) {
    throw new Error(`Serviços públicos de consulta IP indisponíveis no momento para ${ip}.`);
  }

  const { org: rdapOrg, abuseEmails } = extractRdapOrgName(rdapData?.entities || []);
  const cidrEntry = Array.isArray(rdapData?.cidr0_cidrs) ? rdapData.cidr0_cidrs[0] : null;
  const networkCidr =
    cidrEntry?.v4prefix && cidrEntry?.length !== undefined
      ? `${cidrEntry.v4prefix}/${cidrEntry.length}`
      : cidrEntry?.v6prefix && cidrEntry?.length !== undefined
        ? `${cidrEntry.v6prefix}/${cidrEntry.length}`
        : rdapData?.startAddress && rdapData?.endAddress
          ? `${rdapData.startAddress} - ${rdapData.endAddress}`
          : geoData?.network || null;

  const events: Array<{ eventAction?: string; eventDate?: string }> = Array.isArray(rdapData?.events)
    ? rdapData.events
    : [];
  const registered = events.find((e) => e?.eventAction === 'registration')?.eventDate || null;
  const updated = events.find((e) => e?.eventAction === 'last changed')?.eventDate || null;

  const port43 = rdapData?.port43 ? String(rdapData.port43) : null;
  const selfLink = Array.isArray(rdapData?.links)
    ? rdapData.links.find((l: any) => l?.rel === 'self' && l?.href)?.href || rdapUrl
    : rdapUrl;

  let rir: string | null = null;
  if (port43?.includes('arin')) rir = 'ARIN';
  else if (port43?.includes('ripe')) rir = 'RIPE NCC';
  else if (port43?.includes('afrinic')) rir = 'AFRINIC';
  else if (port43?.includes('apnic')) rir = 'APNIC';
  else if (port43?.includes('lacnic')) rir = 'LACNIC';

  return {
    ip,
    version,
    isPublic: true,
    country: geoData?.country_name || rdapData?.country || null,
    countryCode: geoData?.country_code || rdapData?.country || null,
    region: geoData?.region || null,
    city: geoData?.city || null,
    organization: rdapOrg || geoData?.org || null,
    isp: geoData?.isp || geoData?.org || rdapOrg || null,
    asn: geoData?.asn || null,
    networkName: rdapData?.name ? String(rdapData.name) : null,
    networkCidr,
    handle: rdapData?.handle ? String(rdapData.handle) : null,
    rir,
    rdapServer: selfLink ? new URL(selfLink).origin : null,
    sourceUrl: selfLink,
    registrationDates: { registered, updated },
    abuseEmails,
    provider: rdapData && geoData ? 'RDAP + IP Geo/ASN' : rdapData ? 'RDAP' : 'IP Geo/ASN',
    checkedAt: new Date().toISOString(),
  };
}
