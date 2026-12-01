export type DomainToolTab =
  | 'health'
  | 'whois'
  | 'dns'
  | 'propagation'
  | 'dnssec'
  | 'ip'
  | 'reverse-dns'
  | 'nameservers'
  | 'website'
  | 'ssl'
  | 'email'
  | 'blacklist'
  | 'seo'
  | 'network'
  | 'ai'
  | 'monitoring'
  | 'developer';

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

export interface SslChainCert {
  subject: string | null;
  issuer: string | null;
  validFrom: string | null;
  validTo: string | null;
  serialNumber: string | null;
  selfSigned: boolean;
}

export interface TlsVersionSupport {
  version: 'TLSv1.3' | 'TLSv1.2' | 'TLSv1.1' | 'TLSv1';
  supported: boolean;
  deprecated: boolean;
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
  chainValid?: boolean;
  chain?: SslChainCert[];
  supportedTlsVersions?: TlsVersionSupport[];
  checkedAt: string;
}

export interface DnsPropagationResolverResult {
  resolverName: string;
  resolverIp: string;
  region: string;
  values: string[];
  ttl: number | null;
  latencyMs: number;
  status: 'resolved' | 'empty' | 'error';
  error?: string;
}

export interface DnsPropagationResult {
  domain: string;
  recordType: Exclude<DnsRecordType, 'ALL'>;
  consistent: boolean;
  propagationPercentage: number;
  majorityValues: string[];
  resolvers: DnsPropagationResolverResult[];
  checkedAt: string;
}

export interface ReverseDnsResult {
  ip: string;
  version: 4 | 6;
  arpaName: string;
  hostnames: string[];
  provider: string;
  checkedAt: string;
}

export interface DnssecResult {
  domain: string;
  enabled: boolean;
  validated: boolean;
  adFlagCloudflare: boolean;
  adFlagGoogle: boolean;
  dsRecords: string[];
  dnskeyCount: number;
  statusMessage: string;
  checkedAt: string;
}

export interface CertificateTransparencyEntry {
  id: number | null;
  issuerName: string | null;
  commonName: string | null;
  nameValues: string[];
  notBefore: string | null;
  notAfter: string | null;
  serialNumber: string | null;
}

export interface CertificateTransparencyResult {
  domain: string;
  totalFound: number;
  entries: CertificateTransparencyEntry[];
  source: string;
  checkedAt: string;
}

export interface EmailDiagnosticsResult {
  domain: string;
  dkimSelectorTested: string[];
  deliverabilityScore: number;
  mx: {
    configured: boolean;
    records: Array<{ exchange: string; priority: number; ips: string[]; ptrs: string[] }>;
  };
  spf: {
    present: boolean;
    valid: boolean;
    raw: string | null;
    mechanisms: string[];
    allQualifier: string | null;
    lookupCountEstimate: number;
    warnings: string[];
  };
  dkim: {
    found: boolean;
    records: Array<{ selector: string; host: string; raw: string; validKey: boolean }>;
    warnings: string[];
  };
  dmarc: {
    present: boolean;
    valid: boolean;
    raw: string | null;
    policy: string | null;
    subdomainPolicy: string | null;
    pct: number | null;
    rua: string[];
    ruf: string[];
    warnings: string[];
  };
  smtp: {
    testedHost: string | null;
    testedPort: number | null;
    reachable: boolean;
    banner: string | null;
    supportsStartTls: boolean | null;
    note: string;
  };
  checkedAt: string;
}

export interface BlacklistProviderHit {
  provider: string;
  zone: string;
  listed: boolean;
  returnCode: string | null;
  status: 'clean' | 'listed' | 'error';
}

export interface BlacklistCheckResult {
  target: string;
  resolvedIp: string | null;
  listedCount: number;
  cleanCount: number;
  providers: BlacklistProviderHit[];
  checkedAt: string;
}

export interface SecurityHeaderAssessment {
  header: string;
  present: boolean;
  value: string | null;
  severity: 'good' | 'warning' | 'missing';
  recommendation: string;
}

export interface SeoAndWebsiteAuditResult {
  domain: string;
  finalUrl: string;
  httpStatusCode: number | null;
  responseTimeMs: number | null;
  httpsSupported: boolean;
  httpRedirectsToHttps: boolean | null;
  securityHeadersScore: number;
  hsts: {
    enabled: boolean;
    maxAge: number | null;
    includeSubDomains: boolean;
    preload: boolean;
    raw: string | null;
  };
  securityHeaders: SecurityHeaderAssessment[];
  robotsTxt: {
    found: boolean;
    url: string;
    statusCode: number | null;
    sitemaps: string[];
    disallowCount: number;
    preview: string | null;
  };
  sitemapXml: {
    found: boolean;
    url: string | null;
    statusCode: number | null;
    urlCount: number;
    sitemapIndexCount: number;
  };
  seo: {
    score: number;
    title: string | null;
    titleLength: number;
    metaDescription: string | null;
    metaDescriptionLength: number;
    canonicalUrl: string | null;
    faviconUrl: string | null;
    h1Count: number;
    h1Preview: string | null;
    metaRobots: string | null;
    openGraphTags: Record<string, string>;
    twitterTags: Record<string, string>;
    technologies: string[];
    linksSampled: number;
    brokenLinks: Array<{ url: string; statusCode: number | null; reason: string }>;
    issues: Array<{ severity: 'high' | 'medium' | 'low'; message: string }>;
  };
  checkedAt: string;
}

export interface NetworkDiagnosticsResult {
  target: string;
  resolvedIp: string;
  ipVersion: 4 | 6;
  ping: {
    port: number;
    samplesMs: number[];
    minMs: number | null;
    avgMs: number | null;
    maxMs: number | null;
    jitterMs: number | null;
    packetLossPercent: number;
  };
  ports: Array<{
    port: number;
    service: string;
    open: boolean;
    latencyMs: number | null;
  }>;
  trace: {
    method: 'bgp-looking-glass' | 'asn-hop-summary';
    asn: string | null;
    isp: string | null;
    country: string | null;
    hops: Array<{ hop: number; node: string; rttMs: number | null; location?: string | null }>;
    note: string;
  };
  reputation: {
    isPublic: boolean;
    riskLevel: 'low' | 'medium' | 'high';
    listedOnBlacklists: number;
    reverseDns: string[];
    notes: string[];
  };
  checkedAt: string;
}

export interface DomainHealthCheckItem {
  id: string;
  category: 'DNS' | 'SSL/TLS' | 'Email' | 'Website & HTTP' | 'Security' | 'DNSSEC';
  label: string;
  status: 'pass' | 'warning' | 'fail';
  weight: number;
  earnedPoints: number;
  summary: string;
}

export interface DomainHealthIssue {
  severity: 'critical' | 'high' | 'medium' | 'low';
  category: string;
  title: string;
  description: string;
  recommendation: string;
}

export interface DomainHealthDashboardResult {
  domain: string;
  score: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
  checks: DomainHealthCheckItem[];
  issues: DomainHealthIssue[];
  recommendations: string[];
  snapshot: {
    dnsRecordCount: number;
    nameservers: string[];
    sslValid: boolean | null;
    sslDaysRemaining: number | null;
    emailScore: number;
    httpStatus: number | null;
    httpResponseMs: number | null;
    securityHeadersScore: number;
    dnssecEnabled: boolean;
    domainExpiresAt: string | null;
  };
  checkedAt: string;
}

export interface AiDomainAnalysisResult {
  domain: string;
  provider: string;
  summaryPlainLanguage: string;
  probableCauses: string[];
  prioritizedFixes: Array<{
    severity: 'critical' | 'high' | 'medium' | 'low';
    title: string;
    action: string;
  }>;
  suggestedDnsRecords: Array<{
    host: string;
    type: string;
    value: string;
    purpose: string;
  }>;
  disclaimer: string;
  generatedAt: string;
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
