import net from 'net';
import type { DomainContactInfo, RdapWhoisResult } from './types';
import { extractRegistrableDomain, isBlockedHostnameString, assertSafePublicUrl } from './validators';

interface IanaBootstrapCache {
  services: Array<[string[], string[]]>;
  expiresAt: number;
}

let ianaDnsBootstrapCache: IanaBootstrapCache | null = null;

const KNOWN_RDAP_FALLBACKS: Record<string, string> = {
  com: 'https://rdap.verisign.com/com/v1',
  net: 'https://rdap.verisign.com/net/v1',
  org: 'https://rdap.publicinterestregistry.org/rdap',
  info: 'https://rdap.identitydigital.services/rdap',
  io: 'https://rdap.identitydigital.services/rdap',
  co: 'https://rdap.identitydigital.services/rdap',
  ai: 'https://rdap.identitydigital.services/rdap',
  dev: 'https://pubapi.registry.google/rdap',
  app: 'https://pubapi.registry.google/rdap',
};

const KNOWN_WHOIS_SERVERS: Record<string, string> = {
  mz: 'whois.nic.mz',
  'co.mz': 'whois.nic.mz',
  'org.mz': 'whois.nic.mz',
  'edu.mz': 'whois.nic.mz',
  com: 'whois.verisign-grs.com',
  net: 'whois.verisign-grs.com',
  org: 'whois.pir.org',
  pt: 'whois.dns.pt',
  ao: 'whois.nic.ao',
  za: 'whois.registry.net.za',
  'co.za': 'whois.registry.net.za',
  io: 'whois.nic.io',
  ai: 'whois.nic.ai',
  uk: 'whois.nic.uk',
  'co.uk': 'whois.nic.uk',
  br: 'whois.registro.br',
};

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<{ status: number; data: any }> {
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
      redirect: 'follow',
      cache: 'no-store',
    });
    if (!res.ok) {
      return { status: res.status, data: null };
    }
    const data = await res.json();
    return { status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function resolveAuthoritativeRdapBaseUrl(
  domain: string,
  bootstrapUrl: string,
  timeoutMs: number
): Promise<string | null> {
  const parts = domain.toLowerCase().split('.');
  const tld = parts[parts.length - 1];

  try {
    if (!ianaDnsBootstrapCache || Date.now() > ianaDnsBootstrapCache.expiresAt) {
      const { status, data } = await fetchJsonWithTimeout(bootstrapUrl, Math.min(timeoutMs, 6000));
      if (status === 200 && Array.isArray(data?.services)) {
        ianaDnsBootstrapCache = {
          services: data.services,
          expiresAt: Date.now() + 24 * 60 * 60 * 1000,
        };
      }
    }

    if (ianaDnsBootstrapCache) {
      for (const [tlds, urls] of ianaDnsBootstrapCache.services) {
        if (Array.isArray(tlds) && tlds.includes(tld) && Array.isArray(urls) && urls.length > 0) {
          const httpsUrl = urls.find((u) => u.startsWith('https://')) || urls[0];
          return httpsUrl.replace(/\/+$/, '');
        }
      }
    }
  } catch {
    // Fall back to known RDAP endpoints below
  }

  return KNOWN_RDAP_FALLBACKS[tld] || null;
}

function parseVCardContact(entity: any): DomainContactInfo | null {
  const roles: string[] = Array.isArray(entity?.roles) ? entity.roles : [];
  if (roles.length === 0) return null;

  let name: string | null = null;
  let organization: string | null = null;
  let email: string | null = null;
  let phone: string | null = null;
  let country: string | null = null;

  const vcard = Array.isArray(entity?.vcardArray) && Array.isArray(entity.vcardArray[1]) ? entity.vcardArray[1] : [];
  for (const prop of vcard) {
    if (!Array.isArray(prop) || prop.length < 4) continue;
    const key = String(prop[0]).toLowerCase();
    const val = prop[3];
    if (key === 'fn' && typeof val === 'string') name = val.trim() || null;
    if (key === 'org' && typeof val === 'string') organization = val.trim() || null;
    if (key === 'email' && typeof val === 'string') email = val.trim() || null;
    if (key === 'tel' && typeof val === 'string') phone = val.trim() || null;
    if (key === 'adr' && Array.isArray(val)) {
      const last = val[val.length - 1];
      if (typeof last === 'string' && last.trim()) country = last.trim();
    }
  }

  const remarksText = JSON.stringify(entity?.remarks || []).toLowerCase();
  const redacted =
    remarksText.includes('redacted') ||
    remarksText.includes('privacy') ||
    (!name && !email && !phone && roles.some((r) => ['registrant', 'administrative', 'technical'].includes(r)));

  return {
    role: roles.join(', '),
    name,
    organization,
    email,
    phone,
    country,
    redacted,
  };
}

export function parseRdapDomainPayload(
  data: any,
  domain: string,
  rdapServerBase: string,
  queryUrl: string
): RdapWhoisResult {
  const events: Array<{ eventAction?: string; eventDate?: string }> = Array.isArray(data?.events) ? data.events : [];
  const findEventDate = (actions: string[]) => {
    const match = events.find((ev) => ev?.eventAction && actions.includes(ev.eventAction.toLowerCase()));
    return match?.eventDate || null;
  };

  const createdAt = findEventDate(['registration', 'registered']);
  const updatedAt = findEventDate(['last changed', 'last update of rdap database', 'reregistration']);
  const expiresAt = findEventDate(['expiration', 'soft expiration']);

  const entities: any[] = Array.isArray(data?.entities) ? data.entities : [];
  const registrarEntity = entities.find(
    (e) => Array.isArray(e?.roles) && e.roles.includes('registrar')
  );
  const registrarContact = registrarEntity ? parseVCardContact(registrarEntity) : null;
  const registrarName = registrarContact?.name || registrarContact?.organization || null;

  let registrarUrl: string | null = null;
  if (Array.isArray(registrarEntity?.links)) {
    const link = registrarEntity.links.find((l: any) => l?.href);
    registrarUrl = link?.href || null;
  }

  const contacts: DomainContactInfo[] = [];
  for (const entity of entities) {
    const parsed = parseVCardContact(entity);
    if (parsed) {
      contacts.push(parsed);
    }
    if (Array.isArray(entity?.entities)) {
      for (const nested of entity.entities) {
        const nestedParsed = parseVCardContact(nested);
        if (nestedParsed) contacts.push(nestedParsed);
      }
    }
  }

  const nameservers: string[] = Array.isArray(data?.nameservers)
    ? data.nameservers
        .map((ns: any) => String(ns?.ldhName || ns?.unicodeName || '').toLowerCase().trim())
        .filter(Boolean)
    : [];

  const statuses: string[] = Array.isArray(data?.status) ? data.status.map((s: any) => String(s)) : [];

  const allText = JSON.stringify({ notices: data?.notices, remarks: data?.remarks, entities }).toLowerCase();
  const hasPrivacyKeyword =
    allText.includes('redacted') ||
    allText.includes('privacy') ||
    allText.includes('whois guard') ||
    allText.includes('withheld') ||
    allText.includes('gdpr');

  let sourceUrl: string | null = queryUrl;
  if (Array.isArray(data?.links)) {
    const selfLink = data.links.find((l: any) => l?.rel === 'self' && l?.href);
    if (selfLink?.href) sourceUrl = String(selfLink.href);
  }

  const notes: string[] = [];
  if (Array.isArray(data?.notices)) {
    for (const notice of data.notices.slice(0, 3)) {
      if (notice?.title) notes.push(String(notice.title));
    }
  }

  return {
    domain: String(data?.ldhName || domain).toLowerCase(),
    queryType: 'rdap',
    registered: true,
    registrar: registrarName,
    registrarUrl,
    domainId: data?.handle ? String(data.handle) : null,
    createdAt,
    updatedAt,
    expiresAt,
    statuses,
    nameservers,
    contacts,
    privacyProtected: hasPrivacyKeyword ? true : contacts.some((c) => !c.redacted && (c.email || c.name)) ? false : null,
    privacyNotice: hasPrivacyKeyword
      ? 'Dados pessoais ocultados por privacidade WHOIS ou conformidade GDPR/RDAP.'
      : null,
    rdapServer: rdapServerBase,
    whoisServer: null,
    sourceUrl,
    fallbackUsed: false,
    notes,
    checkedAt: new Date().toISOString(),
  };
}

function queryWhoisSocket(host: string, query: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    if (isBlockedHostnameString(host)) {
      reject(new Error('Servidor WHOIS inválido.'));
      return;
    }

    const chunks: Buffer[] = [];
    const socket = net.createConnection({ host, port: 43 });
    let finished = false;

    const finish = (err?: Error) => {
      if (finished) return;
      finished = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(Buffer.concat(chunks).toString('utf8'));
    };

    socket.setTimeout(timeoutMs);
    socket.on('connect', () => {
      socket.write(`${query}\r\n`);
    });
    socket.on('data', (chunk) => {
      chunks.push(chunk);
      if (chunks.reduce((acc, c) => acc + c.length, 0) > 128 * 1024) {
        finish();
      }
    });
    socket.on('timeout', () => finish(new Error(`Timeout ao consultar servidor WHOIS (${host}).`)));
    socket.on('error', (err) => finish(err));
    socket.on('end', () => finish());
  });
}

function extractWhoisField(raw: string, labels: string[]): string | null {
  for (const label of labels) {
    const regex = new RegExp(`^\\s*${label}\\s*:\\s*(.+)$`, 'gim');
    const match = regex.exec(raw);
    if (match && match[1]) {
      const val = match[1].trim();
      if (val && !val.toLowerCase().includes('please query')) return val;
    }
  }
  return null;
}

function extractWhoisList(raw: string, labels: string[]): string[] {
  const results = new Set<string>();
  for (const label of labels) {
    const regex = new RegExp(`^\\s*${label}\\s*:\\s*(.+)$`, 'gim');
    let match: RegExpExecArray | null;
    while ((match = regex.exec(raw)) !== null) {
      if (match[1]) {
        const cleaned = match[1].trim().split(/\s+/)[0].replace(/\.+$/, '');
        if (cleaned) results.add(cleaned);
      }
    }
  }
  return Array.from(results);
}

export function parseWhoisTextPayload(raw: string, domain: string, whoisServer: string): RdapWhoisResult {
  const lower = raw.toLowerCase();
  const notFound =
    lower.includes('no match for') ||
    lower.includes('not found') ||
    lower.includes('no entries found') ||
    lower.includes('domain not found') ||
    lower.includes('available for registration') ||
    lower.includes('no object found');

  const registrar = extractWhoisField(raw, ['Registrar', 'Sponsoring Registrar', 'Registrar Name']);
  const domainId = extractWhoisField(raw, ['Registry Domain ID', 'Domain ID', 'ID']);
  const createdAt = extractWhoisField(raw, ['Creation Date', 'Created On', 'Created', 'Registered On', 'Registration Time']);
  const updatedAt = extractWhoisField(raw, ['Updated Date', 'Last Updated On', 'Last Modified', 'Modified']);
  const expiresAt = extractWhoisField(raw, ['Registry Expiry Date', 'Registrar Registration Expiration Date', 'Expiration Date', 'Expires On', 'Expiry Date']);
  const nameservers = extractWhoisList(raw, ['Name Server', 'Nserver', 'Nameserver']).map((n) => n.toLowerCase());
  const statuses = extractWhoisList(raw, ['Domain Status', 'Status']);

  const registrantEmail = extractWhoisField(raw, ['Registrant Email', 'Admin Email', 'Tech Email']);
  const registrantOrg = extractWhoisField(raw, ['Registrant Organization', 'Registrant Name']);

  const privacyProtected =
    lower.includes('redacted for privacy') ||
    lower.includes('whoisguard') ||
    lower.includes('privacy protect') ||
    lower.includes('contact privacy') ||
    lower.includes('data protected');

  const contacts: DomainContactInfo[] = [];
  if (registrantOrg || registrantEmail || privacyProtected) {
    contacts.push({
      role: 'registrant',
      organization: registrantOrg,
      email: registrantEmail,
      redacted: privacyProtected && !registrantEmail,
    });
  }

  return {
    domain,
    queryType: 'whois',
    registered: notFound ? false : Boolean(registrar || nameservers.length > 0 || createdAt || !notFound),
    registrar,
    registrarUrl: extractWhoisField(raw, ['Registrar URL']),
    domainId,
    createdAt,
    updatedAt,
    expiresAt,
    statuses,
    nameservers,
    contacts,
    privacyProtected: privacyProtected ? true : contacts.length > 0 ? false : null,
    privacyNotice: privacyProtected
      ? 'Dados protegidos por privacidade WHOIS ou política de redacção do registrar.'
      : null,
    rdapServer: null,
    whoisServer,
    sourceUrl: `https://www.iana.org/whois?q=${encodeURIComponent(domain)}`,
    fallbackUsed: true,
    notes: notFound
      ? ['O servidor WHOIS não encontrou registo ativo para este domínio.']
      : ['Consulta efetuada via protocolo WHOIS (RFC 3912) como mecanismo de fallback.'],
    rawExcerpt: raw.slice(0, 2200),
    checkedAt: new Date().toISOString(),
  };
}

export async function lookupWhoisSocketFallback(domain: string, timeoutMs: number): Promise<RdapWhoisResult> {
  const parts = domain.split('.');
  const twoPartSuffix = parts.length >= 2 ? parts.slice(-2).join('.') : domain;
  const tld = parts[parts.length - 1];

  let server = KNOWN_WHOIS_SERVERS[twoPartSuffix] || KNOWN_WHOIS_SERVERS[tld] || '';

  if (!server) {
    try {
      const ianaRaw = await queryWhoisSocket('whois.iana.org', tld, Math.min(timeoutMs, 5000));
      const refer = extractWhoisField(ianaRaw, ['refer', 'whois']);
      if (refer) server = refer.split(/\s+/)[0].toLowerCase();
    } catch {
      // ignore referral failure
    }
  }

  if (!server) {
    throw new Error(`Servidor WHOIS autoritativo indisponível para a extensão .${tld}.`);
  }

  let raw = await queryWhoisSocket(server, domain, timeoutMs);

  // Follow thin registry registrar WHOIS referral if present (e.g., .com -> registrar WHOIS)
  const registrarWhois = extractWhoisField(raw, ['Registrar WHOIS Server', 'Whois Server']);
  if (
    registrarWhois &&
    registrarWhois.toLowerCase() !== server &&
    !isBlockedHostnameString(registrarWhois)
  ) {
    try {
      const detailedRaw = await queryWhoisSocket(registrarWhois.toLowerCase(), domain, Math.min(timeoutMs, 5000));
      if (detailedRaw && detailedRaw.length > 80) {
        raw = detailedRaw;
        server = registrarWhois.toLowerCase();
      }
    } catch {
      // Keep registry WHOIS response when registrar WHOIS times out
    }
  }

  return parseWhoisTextPayload(raw, domain, server);
}

export async function lookupDomainRdapOrWhois(
  rawDomain: string,
  options: {
    preferWhois?: boolean;
    ianaBootstrapUrl?: string;
    rdapFallbackBaseUrl?: string;
    enableWhoisFallback?: boolean;
    timeoutMs?: number;
  } = {}
): Promise<RdapWhoisResult> {
  const domain = extractRegistrableDomain(rawDomain);
  const timeoutMs = options.timeoutMs ?? 8000;
  const bootstrapUrl = options.ianaBootstrapUrl || 'https://data.iana.org/rdap/dns.json';
  const fallbackBaseUrl = (options.rdapFallbackBaseUrl || 'https://rdap.org').replace(/\/+$/, '');
  const enableWhoisFallback = options.enableWhoisFallback ?? true;

  if (!options.preferWhois) {
    const authBase = await resolveAuthoritativeRdapBaseUrl(domain, bootstrapUrl, timeoutMs);
    const candidates = Array.from(
      new Set([authBase, fallbackBaseUrl].filter((v): v is string => Boolean(v)))
    );

    for (const baseUrl of candidates) {
      const queryUrl = `${baseUrl}/domain/${encodeURIComponent(domain)}`;
      try {
        const { status, data } = await fetchJsonWithTimeout(queryUrl, timeoutMs);
        if (status === 200 && data && (data.ldhName || data.handle || data.objectClassName === 'domain')) {
          return parseRdapDomainPayload(data, domain, baseUrl, queryUrl);
        }
        if (status === 404) {
          return {
            domain,
            queryType: 'rdap',
            registered: false,
            registrar: null,
            registrarUrl: null,
            domainId: null,
            createdAt: null,
            updatedAt: null,
            expiresAt: null,
            statuses: [],
            nameservers: [],
            contacts: [],
            privacyProtected: null,
            privacyNotice: null,
            rdapServer: baseUrl,
            whoisServer: null,
            sourceUrl: queryUrl,
            fallbackUsed: baseUrl === fallbackBaseUrl && baseUrl !== authBase,
            notes: [
              'Registo não encontrado no servidor RDAP autoritativo. Confirme a disponibilidade comercial antes de registar.',
            ],
            checkedAt: new Date().toISOString(),
          };
        }
      } catch {
        // Try next RDAP server or WHOIS fallback
      }
    }
  }

  if (enableWhoisFallback) {
    try {
      return await lookupWhoisSocketFallback(domain, timeoutMs);
    } catch (whoisErr: any) {
      if (options.preferWhois) {
        // Last chance via RDAP when explicit WHOIS query is blocked or times out
        const fallbackUrl = `${fallbackBaseUrl}/domain/${encodeURIComponent(domain)}`;
        const { status, data } = await fetchJsonWithTimeout(fallbackUrl, timeoutMs).catch(() => ({ status: 0, data: null }));
        if (status === 200 && data) {
          const rdapRes = parseRdapDomainPayload(data, domain, fallbackBaseUrl, fallbackUrl);
          rdapRes.fallbackUsed = true;
          rdapRes.notes.push('WHOIS indisponível; resposta obtida via RDAP.');
          return rdapRes;
        }
      }
      throw new Error(whoisErr?.message || `Não foi possível obter dados RDAP ou WHOIS para ${domain}.`);
    }
  }

  throw new Error(`RDAP indisponível para ${domain} e o fallback WHOIS está desativado.`);
}
