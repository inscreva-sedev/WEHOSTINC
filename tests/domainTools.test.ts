import test from 'node:test';
import assert from 'node:assert/strict';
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
