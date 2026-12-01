import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeAndValidateDomain,
  normalizeAndValidateIp,
  validatePublicWebsiteUrl,
  normalizeDnsRecordType,
  extractRegistrableDomain,
} from '../src/lib/domainTools/validators';
import {
  parseRdapDomainPayload,
  parseWhoisTextPayload,
} from '../src/lib/domainTools/rdapWhois';
import { computeCertificateValidity } from '../src/lib/domainTools/sslChecker';
import { generateDomainToolPdfBytes } from '../src/lib/domainTools/pdfReport';
import { parseSpfRecord, parseDmarcRecord } from '../src/lib/domainTools/emailDiagnostics';
import { buildReverseArpaName } from '../src/lib/domainTools/dnsExtended';
import { analyzeSecurityHeaders, detectTechnologies } from '../src/lib/domainTools/websiteSeoTools';
import { calculateDomainHealthScore } from '../src/lib/domainTools/domainHealth';
import { formatPlainAiText, parseAiResponseBlocks } from '../src/lib/domainTools/aiTextFormatter';
import {
  base64DecodeUtf8,
  base64EncodeUtf8,
  computeMd5Hex,
  computeSha256Hex,
  decodeJwtToken,
  formatJsonText,
  testRegexPattern,
} from '../src/lib/domainTools/devTools';

test('1. normalizeAndValidateDomain limpa URL/porta e rejeita IPs e domínios internos', () => {
  assert.equal(normalizeAndValidateDomain('HTTPS://WWW.WeHostHere.com:443/path?x=1'), 'www.wehosthere.com');
  assert.equal(extractRegistrableDomain('https://www.wehosthere.com/tools'), 'wehosthere.com');
  assert.equal(normalizeAndValidateDomain('empresa.co.mz'), 'empresa.co.mz');

  assert.throws(() => normalizeAndValidateDomain('127.0.0.1'));
  assert.throws(() => normalizeAndValidateDomain('localhost'));
  assert.throws(() => normalizeAndValidateDomain('internal.local'));
  assert.throws(() => normalizeAndValidateDomain('http://'));
  assert.throws(() => normalizeAndValidateDomain('invalido'));
});

test('2. normalizeAndValidateIp valida IPv4/IPv6 e distingue público vs privado/SSRF', () => {
  const pub4 = normalizeAndValidateIp('1.1.1.1');
  assert.equal(pub4.version, 4);
  assert.equal(pub4.isPublic, true);

  const pub6 = normalizeAndValidateIp('[2606:4700:4700::1111]');
  assert.equal(pub6.version, 6);
  assert.equal(pub6.isPublic, true);

  const priv = normalizeAndValidateIp('192.168.1.10');
  assert.equal(priv.version, 4);
  assert.equal(priv.isPublic, false);

  const metadata = normalizeAndValidateIp('169.254.169.254');
  assert.equal(metadata.isPublic, false);

  assert.throws(() => normalizeAndValidateIp('999.999.1.1'));
});

test('3. validatePublicWebsiteUrl bloqueia localhost, metadata cloud e IPs privados (SSRF)', async () => {
  await assert.rejects(() => validatePublicWebsiteUrl('http://127.0.0.1:3000/admin'));
  await assert.rejects(() => validatePublicWebsiteUrl('http://169.254.169.254/latest/meta-data/'));
  await assert.rejects(() => validatePublicWebsiteUrl('http://localhost:8080'));
  await assert.rejects(() => validatePublicWebsiteUrl('ftp://example.com'));
  await assert.rejects(() => validatePublicWebsiteUrl('https://user:pass@example.com'));
});

test('4. normalizeDnsRecordType aceita tipos suportados e rejeita inválidos', () => {
  assert.equal(normalizeDnsRecordType('mx'), 'MX');
  assert.equal(normalizeDnsRecordType('caa'), 'CAA');
  assert.equal(normalizeDnsRecordType(undefined), 'ALL');
  assert.throws(() => normalizeDnsRecordType('AXFR'));
});

test('5. parseRdapDomainPayload extrai registrar, datas, status, NS, handle e privacidade', () => {
  const sampleRdap = {
    ldhName: 'WEHOSTHERE.COM',
    handle: '26412345_DOMAIN_COM-VRSN',
    status: ['client transfer prohibited'],
    nameservers: [{ ldhName: 'NS1.WEHOSTHERE.COM' }, { ldhName: 'NS2.WEHOSTHERE.COM' }],
    events: [
      { eventAction: 'registration', eventDate: '2024-01-10T00:00:00Z' },
      { eventAction: 'last changed', eventDate: '2025-11-01T12:00:00Z' },
      { eventAction: 'expiration', eventDate: '2027-01-10T00:00:00Z' },
    ],
    entities: [
      {
        roles: ['registrar'],
        vcardArray: ['vcard', [['fn', {}, 'text', 'Namecheap, Inc.']]],
        links: [{ href: 'https://www.namecheap.com' }],
      },
      {
        roles: ['registrant'],
        remarks: [{ description: ['Redacted for privacy'] }],
        vcardArray: ['vcard', [['adr', {}, 'text', ['', '', '', '', '', '', 'MZ']]]],
      },
    ],
    links: [{ rel: 'self', href: 'https://rdap.verisign.com/com/v1/domain/WEHOSTHERE.COM' }],
  };

  const parsed = parseRdapDomainPayload(
    sampleRdap,
    'wehosthere.com',
    'https://rdap.verisign.com/com/v1',
    'https://rdap.verisign.com/com/v1/domain/wehosthere.com'
  );

  assert.equal(parsed.domain, 'wehosthere.com');
  assert.equal(parsed.registrar, 'Namecheap, Inc.');
  assert.equal(parsed.domainId, '26412345_DOMAIN_COM-VRSN');
  assert.equal(parsed.createdAt, '2024-01-10T00:00:00Z');
  assert.equal(parsed.expiresAt, '2027-01-10T00:00:00Z');
  assert.deepEqual(parsed.nameservers, ['ns1.wehosthere.com', 'ns2.wehosthere.com']);
  assert.equal(parsed.privacyProtected, true);
  assert.equal(parsed.sourceUrl, 'https://rdap.verisign.com/com/v1/domain/WEHOSTHERE.COM');
});

test('6. parseWhoisTextPayload extrai campos e deteta domínio livre', () => {
  const registeredRaw = `
Domain Name: EXAMPLE.CO.MZ
Registry Domain ID: D12345-MZ
Registrar: CIUEM MZ
Creation Date: 2022-05-01T00:00:00Z
Updated Date: 2025-05-01T00:00:00Z
Registry Expiry Date: 2027-05-01T00:00:00Z
Domain Status: ok
Name Server: ns1.example.co.mz
Name Server: ns2.example.co.mz
  `;
  const regParsed = parseWhoisTextPayload(registeredRaw, 'example.co.mz', 'whois.nic.mz');
  assert.equal(regParsed.registered, true);
  assert.equal(regParsed.registrar, 'CIUEM MZ');
  assert.equal(regParsed.whoisServer, 'whois.nic.mz');
  assert.deepEqual(regParsed.nameservers, ['ns1.example.co.mz', 'ns2.example.co.mz']);

  const freeParsed = parseWhoisTextPayload('No match for domain "free123.co.mz".', 'free123.co.mz', 'whois.nic.mz');
  assert.equal(freeParsed.registered, false);
});

test('7. computeCertificateValidity calcula dias restantes e expiração corretamente', () => {
  const nowMs = Date.UTC(2026, 10, 30, 12, 0, 0);
  const validCert = computeCertificateValidity({
    authorized: true,
    validFrom: new Date(nowMs - 10 * 86_400_000).toISOString(),
    validTo: new Date(nowMs + 45 * 86_400_000).toISOString(),
    nowMs,
  });
  assert.equal(validCert.valid, true);
  assert.equal(validCert.expired, false);
  assert.equal(validCert.daysRemaining, 45);

  const expiredCert = computeCertificateValidity({
    authorized: true,
    validFrom: new Date(nowMs - 100 * 86_400_000).toISOString(),
    validTo: new Date(nowMs - 2 * 86_400_000).toISOString(),
    nowMs,
  });
  assert.equal(expiredCert.valid, false);
  assert.equal(expiredCert.expired, true);
  assert.ok((expiredCert.daysRemaining ?? 0) < 0);
});

test('8. generateDomainToolPdfBytes gera PDF válido com logótipo, paginação e caracteres seguros', async () => {
  const logoPath = path.resolve(process.cwd(), 'public', 'Logo de Nuvem WeHosThere em Gradiente.png');
  const logoBytes = fs.existsSync(logoPath) ? fs.readFileSync(logoPath) : null;

  const { bytes, filename } = await generateDomainToolPdfBytes(
    {
      tool: 'dns',
      data: {
        domain: 'wehosthere.com',
        recordType: 'ALL',
        provider: 'Node DNS (1.1.1.1 / 8.8.8.8)',
        resolverErrors: [],
        checkedAt: '2026-12-01T15:00:00.000Z',
        records: Array.from({ length: 30 }, (_, idx) => ({
          host: 'wehosthere.com',
          type: idx % 2 === 0 ? 'A' : 'TXT',
          value:
            idx % 2 === 0
              ? `104.21.${idx}.10`
              : `v=spf1 include:_spf.wehosthere.com include:spf.Protection-${idx} — 🔐 test-long-token-${'a'.repeat(40)} ~all`,
          ttl: 300,
          priority: idx % 2 === 0 ? null : 10,
        })),
      },
    },
    { cached: false, durationMs: 84 },
    logoBytes
  );

  assert.equal(filename, 'wehosthere-dns-wehosthere.com.pdf');
  const header = Buffer.from(bytes.slice(0, 5)).toString('ascii');
  assert.equal(header, '%PDF-');
  assert.ok(bytes.length > 5000);
});

test('9. parseSpfRecord e parseDmarcRecord validam regras corretas e falhas de segurança', () => {
  const dangerousSpf = parseSpfRecord('v=spf1 include:_spf.google.com +all');
  assert.equal(dangerousSpf.present, true);
  assert.equal(dangerousSpf.valid, false);
  assert.ok(dangerousSpf.warnings.some((w) => w.includes('+all')));

  const cleanSpf = parseSpfRecord('v=spf1 include:spf.migadu.com ~all');
  assert.equal(cleanSpf.valid, true);
  assert.equal(cleanSpf.lookupCountEstimate, 1);

  const dmarc = parseDmarcRecord('v=DMARC1; p=quarantine; pct=100; rua=mailto:dmarc@wehosthere.com');
  assert.equal(dmarc.present, true);
  assert.equal(dmarc.valid, true);
  assert.equal(dmarc.policy, 'quarantine');
});

test('10. buildReverseArpaName constrói zonas in-addr.arpa e ip6.arpa', () => {
  assert.equal(buildReverseArpaName('8.8.8.8', 4), '8.8.8.8.in-addr.arpa');
  assert.equal(buildReverseArpaName('1.2.3.4', 4), '4.3.2.1.in-addr.arpa');
  assert.equal(
    buildReverseArpaName('2001:4860:4860::8888', 6),
    '8.8.8.8.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.6.8.4.0.6.8.4.1.0.0.2.ip6.arpa'
  );
});

test('11. analyzeSecurityHeaders & detectTechnologies calculam headers HSTS/CSP e stack', () => {
  const hdrs = new Headers({
    'strict-transport-security': 'max-age=31536000; includeSubDomains; preload',
    'content-security-policy': "default-src 'self'",
    'x-frame-options': 'SAMEORIGIN',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=()',
    server: 'cloudflare',
  });
  const sec = analyzeSecurityHeaders(hdrs);
  assert.equal(sec.score, 100);
  assert.equal(sec.hsts.enabled, true);
  assert.equal(sec.hsts.preload, true);

  const techs = detectTechnologies('<script src="/_next/static/chunk.js"></script>', hdrs);
  assert.ok(techs.includes('Cloudflare'));
  assert.ok(techs.includes('Next.js'));
});

test('12. calculateDomainHealthScore calcula score transparente e gera PDF Health Dashboard', async () => {
  const healthy = calculateDomainHealthScore({
    domain: 'wehosthere.com',
    dns: {
      domain: 'wehosthere.com',
      recordType: 'ALL',
      provider: 'test',
      resolverErrors: [],
      checkedAt: '2026-12-01T15:00:00.000Z',
      records: [
        { host: 'wehosthere.com', type: 'A', value: '1.1.1.1', ttl: 300 },
        { host: 'wehosthere.com', type: 'NS', value: 'ns1.example.com', ttl: 300 },
        { host: 'wehosthere.com', type: 'NS', value: 'ns2.example.com', ttl: 300 },
      ],
    },
    ssl: {
      hostname: 'wehosthere.com',
      port: 443,
      resolvedIp: '1.1.1.1',
      valid: true,
      validReason: 'OK',
      issuer: 'Let’s Encrypt',
      issuerOrg: "Let's Encrypt",
      subject: 'wehosthere.com',
      validFrom: '2026-11-01T00:00:00.000Z',
      validTo: '2027-02-01T00:00:00.000Z',
      daysRemaining: 62,
      expired: false,
      protectedDomains: ['wehosthere.com'],
      serialNumber: '1234',
      fingerprint256: 'AA:BB',
      protocol: 'TLSv1.3',
      checkedAt: '2026-12-01T15:00:00.000Z',
    },
    email: {
      domain: 'wehosthere.com',
      dkimSelectorTested: ['default'],
      deliverabilityScore: 100,
      mx: { configured: true, records: [{ exchange: 'mx.wehosthere.com', priority: 10, ips: ['1.1.1.1'], ptrs: ['mx.wehosthere.com'] }] },
      spf: { present: true, valid: true, raw: 'v=spf1 ~all', mechanisms: ['~all'], allQualifier: '~all', lookupCountEstimate: 0, warnings: [] },
      dkim: { found: true, records: [{ selector: 'default', host: 'default._domainkey.wehosthere.com', raw: 'v=DKIM1; p=ABC', validKey: true }], warnings: [] },
      dmarc: { present: true, valid: true, raw: 'v=DMARC1; p=reject', policy: 'reject', subdomainPolicy: null, pct: 100, rua: [], ruf: [], warnings: [] },
      smtp: { testedHost: 'mx.wehosthere.com', testedPort: 25, reachable: true, banner: '220 mx', supportsStartTls: true, note: 'OK' },
      checkedAt: '2026-12-01T15:00:00.000Z',
    },
    seoWeb: {
      domain: 'wehosthere.com',
      finalUrl: 'https://www.wehosthere.com',
      httpStatusCode: 200,
      responseTimeMs: 120,
      httpsSupported: true,
      httpRedirectsToHttps: true,
      securityHeadersScore: 100,
      hsts: { enabled: true, maxAge: 31536000, includeSubDomains: true, preload: true, raw: 'max-age=31536000' },
      securityHeaders: [],
      robotsTxt: { found: true, url: 'https://www.wehosthere.com/robots.txt', statusCode: 200, sitemaps: [], disallowCount: 0, preview: null },
      sitemapXml: { found: true, url: 'https://www.wehosthere.com/sitemap.xml', statusCode: 200, urlCount: 10, sitemapIndexCount: 0 },
      seo: { score: 100, title: 'WEHOSTHERE', titleLength: 10, metaDescription: null, metaDescriptionLength: 0, canonicalUrl: null, faviconUrl: null, h1Count: 1, h1Preview: 'Hi', metaRobots: null, openGraphTags: {}, twitterTags: {}, technologies: [], linksSampled: 0, brokenLinks: [], issues: [] },
      checkedAt: '2026-12-01T15:00:00.000Z',
    },
    dnssec: {
      domain: 'wehosthere.com',
      enabled: true,
      validated: true,
      adFlagCloudflare: true,
      adFlagGoogle: true,
      dsRecords: ['123 13 2 ABC'],
      dnskeyCount: 2,
      statusMessage: 'OK',
      checkedAt: '2026-12-01T15:00:00.000Z',
    },
    whois: null,
  });

  assert.equal(healthy.score, 100);
  assert.equal(healthy.grade, 'A+');

  const pdfOut = await generateDomainToolPdfBytes({ tool: 'health', data: healthy }, { cached: false, durationMs: 210 });
  assert.equal(Buffer.from(pdfOut.bytes.slice(0, 5)).toString('ascii'), '%PDF-');
  assert.equal(pdfOut.filename, 'wehosthere-health-wehosthere.com.pdf');
});

test('13. Developer Tools (MD5 RFC1321, SHA-256, Base64 UTF-8, JSON, JWT e Regex) funcionam corretamente', async () => {
  assert.equal(computeMd5Hex('abc'), '900150983cd24fb0d6963f7d28e17f72');
  const sha = await computeSha256Hex('abc');
  assert.equal(sha, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

  const b64 = base64EncodeUtf8('Moçambique 🚀');
  assert.equal(base64DecodeUtf8(b64), 'Moçambique 🚀');

  const jsonOk = formatJsonText('{"a":1}');
  assert.equal(jsonOk.valid, true);
  assert.ok(jsonOk.formatted.includes('\n'));

  const fakeJwt = `${base64EncodeUtf8('{"alg":"HS256","typ":"JWT"}')}.${base64EncodeUtf8('{"sub":"u1","exp":4102444800}')}.sig`;
  const jwtParsed = decodeJwtToken(fakeJwt);
  assert.equal(jwtParsed.payload.sub, 'u1');
  assert.equal(jwtParsed.expired, false);

  const rx = testRegexPattern('[a-z]+\\.(com|co\\.mz)', 'gi', 'Visite wehosthere.com ou empresa.co.mz');
  assert.equal(rx.valid, true);
  assert.equal(rx.matches.length, 2);
});

test('14. formatPlainAiText e parseAiResponseBlocks removem **, *, ###, tabelas e crases preservando estrutura', () => {
  const messyMarkdown = `**Resumo do diagnóstico – msservices.co.mz**

| Área | Pontuação | Status | Problema principal |
|------|-----------|--------|--------------------|
| DNS (A/AAAA & NS) | 10/18 | *warning* | **Registo A ausente** |
| SSL/TLS | 0/22 | *fail* | Erro \`getaddrinfo EBUSY\` |

---

### Principais causas

1. **DNS incompleto** – sem registo A ativo — verificar IP.
* Falta DKIM no domínio.`;

  const clean = formatPlainAiText(messyMarkdown);
  assert.equal(clean.includes('*'), false);
  assert.equal(clean.includes('#'), false);
  assert.equal(clean.includes('`'), false);
  assert.equal(clean.includes('|---'), false);
  assert.equal(clean.includes('—'), false);
  assert.equal(clean.includes('–'), false);
  assert.ok(clean.includes('DNS (A/AAAA & NS):'));
  assert.ok(clean.includes('Principais causas:'));
  assert.ok(clean.includes('1. DNS incompleto'));
  assert.ok(clean.includes('- Falta DKIM no domínio.'));

  const blocks = parseAiResponseBlocks(messyMarkdown);
  assert.ok(blocks.some((b) => b.type === 'heading' && b.text === 'Principais causas'));
  assert.ok(blocks.some((b) => b.type === 'bullet' && b.label === 'DNS (A/AAAA & NS)'));
  assert.ok(blocks.some((b) => b.type === 'numbered' && b.numberPrefix === '1' && b.label === 'DNS incompleto'));
});
