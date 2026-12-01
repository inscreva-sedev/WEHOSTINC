export type DomainToolTab = 'whois' | 'dns' | 'ip' | 'nameservers' | 'website' | 'ssl';

export type DnsRecordType = 'A' | 'AAAA' | 'MX' | 'CNAME' | 'TXT' | 'NS' | 'SOA' | 'CAA' | 'SRV' | 'ALL';

export interface DomainContactInfo {
  role: string;
  name?: string | null;
  organization?: string | null;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  redacted?: boolean;
}

export interface RdapWhoisResult {
  domain: string;
  queryType: 'rdap' | 'whois';
  registered: boolean | null;
  registrar: string | null;
  registrarUrl: string | null;
  domainId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  expiresAt: string | null;
  statuses: string[];
  nameservers: string[];
  contacts: DomainContactInfo[];
  privacyProtected: boolean | null;
  privacyNotice: string | null;
  rdapServer: string | null;
  whoisServer: string | null;
  sourceUrl: string | null;
  fallbackUsed: boolean;
  notes: string[];
  rawExcerpt?: string | null;
  checkedAt: string;
}

export interface DnsRecordRow {
  host: string;
  type: Exclude<DnsRecordType, 'ALL'>;
  value: string;
  ttl: number | null;
  priority?: number | null;
}

export interface DnsLookupResult {
  domain: string;
  recordType: DnsRecordType;
  records: DnsRecordRow[];
  provider: string;
  resolverErrors: { type: string; reason: string }[];
  checkedAt: string;
}

export interface IpLookupResult {
  ip: string;
  version: 4 | 6;
  isPublic: boolean;
  country: string | null;
  countryCode: string | null;
  region: string | null;
  city: string | null;
  organization: string | null;
  isp: string | null;
  asn: string | null;
  networkName: string | null;
  networkCidr: string | null;
  handle: string | null;
  rir: string | null;
  rdapServer: string | null;
  sourceUrl: string | null;
  registrationDates: {
    registered: string | null;
    updated: string | null;
  };
  abuseEmails: string[];
  provider: string;
  checkedAt: string;
}

export interface NameserverHostEntry {
  nameserver: string;
  ipv4: string[];
  ipv6: string[];
  responsive: boolean | null;
  resolutionStatus: 'reachable' | 'unresponsive' | 'blocked_private' | 'unknown';
  responseTimeMs: number | null;
}

export interface NameserverLookupResult {
  domain: string;
  nameservers: NameserverHostEntry[];
  relatedRecords: {
    a: string[];
    aaaa: string[];
    mx: { exchange: string; priority: number }[];
    soa: string | null;
  };
  provider: string;
  checkedAt: string;
}

export interface WebsiteRedirectHop {
  url: string;
  statusCode: number;
  location: string | null;
}

export interface WebsiteCheckResult {
  inputUrl: string;
  finalUrl: string;
  reachable: boolean;
  statusCode: number | null;
  statusText: string | null;
  responseTimeMs: number | null;
  redirectCount: number;
  redirects: WebsiteRedirectHop[];
  resolvedIp: string | null;
  serverHeader: string | null;
  contentType: string | null;
  checkedAt: string;
  error?: string | null;
}

export interface SslCheckResult {
  hostname: string;
  port: number;
  resolvedIp: string | null;
  valid: boolean;
  validReason: string;
  issuer: string | null;
  issuerOrg: string | null;
  subject: string | null;
  validFrom: string | null;
  validTo: string | null;
  daysRemaining: number | null;
  expired: boolean | null;
  protectedDomains: string[];
  serialNumber: string | null;
  fingerprint256: string | null;
  protocol: string | null;
  checkedAt: string;
}

export interface DomainAvailabilityCheckResult {
  domain: string;
  sld: string;
  extension: string;
  isAvailable: boolean;
  priceMzn: number;
  verificationSource: 'registrar-api' | 'dns-check';
  provider: string;
  authoritativeNote: string;
  checkoutUrl: string;
  checkedAt: string;
}
