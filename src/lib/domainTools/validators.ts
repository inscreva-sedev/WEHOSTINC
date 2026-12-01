import net from 'net';
import {
  isBlockedIp,
  isBlockedHostnameString,
  assertSafePublicHostname,
  assertSafePublicUrl,
} from '../ssrfGuard';
import type { DnsRecordType } from './types';

const DOMAIN_LABEL_REGEX = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/i;
const VALID_DNS_TYPES = new Set<DnsRecordType>([
  'A',
  'AAAA',
  'MX',
  'CNAME',
  'TXT',
  'NS',
  'SOA',
  'CAA',
  'SRV',
  'ALL',
]);

/**
 * Strips protocol, credentials, path, query, port, and trailing dot to extract a clean hostname.
 */
export function extractHostname(rawInput: string): string {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    throw new Error('Introduza um domínio, URL ou endereço IP válido.');
  }

  let candidate = trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      candidate = parsed.hostname;
    } catch {
      throw new Error('URL inválido. Exemplo válido: https://www.wehosthere.com.');
    }
  } else {
    candidate = candidate.split('/')[0].split('?')[0].split('#')[0];
    // Strip port on host:port when not a bracketed/bare IPv6 literal
    if (net.isIP(candidate) === 0 && candidate.includes(':')) {
      candidate = candidate.split(':')[0];
    }
  }

  return candidate.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
}

/**
 * Normalizes and strictly validates an internet domain name (no IPs, no localhost, valid labels & TLD).
 */
export function normalizeAndValidateDomain(rawInput: string): string {
  const host = extractHostname(rawInput);

  if (net.isIP(host)) {
    throw new Error('Este campo espera um nome de domínio (ex.: wehosthere.com) e não um endereço IP.');
  }

  if (isBlockedHostnameString(host)) {
    throw new Error('Domínio interno ou reservado não permitido.');
  }

  if (host.length < 3 || host.length > 253 || !host.includes('.')) {
    throw new Error('Formato de domínio inválido. Exemplo válido: wehosthere.com ou empresa.co.mz.');
  }

  const labels = host.split('.');
  if (labels.some((label) => !DOMAIN_LABEL_REGEX.test(label))) {
    throw new Error('O domínio contém caracteres inválidos.');
  }

  const tld = labels[labels.length - 1];
  if (tld.length < 2 || /^\d+$/.test(tld)) {
    throw new Error('Extensão de domínio (TLD) inválida.');
  }

  return host;
}

/**
 * Strips common `www.` prefix when obtaining the registrable apex / root host context,
 * preserving multi-part ccTLDs such as `.co.mz` or `.org.mz`.
 */
export function extractRegistrableDomain(domain: string): string {
  const clean = normalizeAndValidateDomain(domain);
  return clean.replace(/^www\./i, '');
}

/**
 * Validates and normalizes an IPv4 or IPv6 address.
 */
export function normalizeAndValidateIp(rawInput: string): { ip: string; version: 4 | 6; isPublic: boolean } {
  const cleaned = String(rawInput || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .split('%')[0];

  const version = net.isIP(cleaned);
  if (version !== 4 && version !== 6) {
    throw new Error('Endereço IP inválido. Introduza um IPv4 (ex.: 8.8.8.8) ou IPv6 válido.');
  }

  return {
    ip: cleaned,
    version,
    isPublic: !isBlockedIp(cleaned),
  };
}

/**
 * Normalizes and validates an HTTP/HTTPS URL and verifies public host safety against SSRF.
 */
export async function validatePublicWebsiteUrl(rawInput: string): Promise<{ initialUrl: string; hostname: string }> {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    throw new Error('Introduza um URL ou domínio válido para verificação.');
  }

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = await assertSafePublicUrl(candidate, ['https:', 'http:']);
  } catch (err: any) {
    throw new Error(err?.message || 'URL inválido ou endereço interno bloqueado por segurança.');
  }

  return {
    initialUrl: parsed.toString(),
    hostname: parsed.hostname.toLowerCase(),
  };
}

/**
 * Validates a hostname before opening an outbound TLS socket for SSL inspection.
 */
export async function validatePublicSslHost(rawInput: string): Promise<string> {
  const hostname = normalizeAndValidateDomain(rawInput);
  await assertSafePublicHostname(hostname);
  return hostname;
}

/**
 * Normalizes and validates the requested DNS record type.
 */
export function normalizeDnsRecordType(rawType?: string | null): DnsRecordType {
  const upper = String(rawType || 'ALL').trim().toUpperCase() as DnsRecordType;
  if (!VALID_DNS_TYPES.has(upper)) {
    throw new Error('Tipo de registo DNS não suportado. Use A, AAAA, MX, CNAME, TXT, NS, SOA, CAA, SRV ou ALL.');
  }
  return upper;
}

export { isBlockedIp, isBlockedHostnameString, assertSafePublicHostname, assertSafePublicUrl };
