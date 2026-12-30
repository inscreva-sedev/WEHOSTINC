import { NextRequest } from 'next/server';

export interface GeoDetectionResult {
  country: string; // ISO 3166-1 alpha-2 uppercase (e.g., 'MZ', 'US', 'AO', 'AU', 'SE') or 'XX'
  city?: string;
  region?: string;
}

interface CacheEntry {
  result: GeoDetectionResult;
  expiresAt: number;
}

const GEO_CACHE = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas
const MAX_CACHE_SIZE = 2000;

const LEGACY_COUNTRY_MAP: Record<string, string> = {
  MOZAMBIQUE: 'MZ',
  'MOÇAMBIQUE': 'MZ',
  PORTUGAL: 'PT',
  BRAZIL: 'BR',
  BRASIL: 'BR',
  ANGOLA: 'AO',
  'SOUTH AFRICA': 'ZA',
  'ÁFRICA DO SUL': 'ZA',
  'UNITED STATES': 'US',
  'ESTADOS UNIDOS': 'US',
  'UNITED KINGDOM': 'GB',
  'REINO UNIDO': 'GB',
  AUSTRALIA: 'AU',
  'AUSTRÁLIA': 'AU',
  SWEDEN: 'SE',
  'SUÉCIA': 'SE',
  GERMANY: 'DE',
  FRANCE: 'FR',
  SPAIN: 'ES',
  ITALY: 'IT',
  CANADA: 'CA',
};

export function normalizeCountryCode(raw?: string | null): string {
  if (!raw) return 'XX';
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed || trimmed === 'XX' || trimmed === 'T1' || trimmed === 'UNKNOWN' || trimmed === 'LOCAL') {
    return 'XX';
  }
  if (/^[A-Z]{2}$/.test(trimmed)) {
    return trimmed;
  }
  return LEGACY_COUNTRY_MAP[trimmed] || 'XX';
}

export function extractClientIp(req: NextRequest): string {
  const candidates = [
    req.headers.get('cf-connecting-ip'),
    req.headers.get('x-vercel-forwarded-for'),
    req.headers.get('x-forwarded-for'),
    req.headers.get('x-real-ip'),
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    const first = candidate.split(',')[0].trim();
    if (first && first.toLowerCase() !== 'unknown') {
      return first;
    }
  }
  return 'unknown';
}

function isPrivateOrLocalIp(ip: string): boolean {
  if (!ip || ip === 'unknown') return true;
  const clean = ip.replace(/^::ffff:/, '').toLowerCase();
  if (clean === '::1' || clean === 'localhost' || clean.startsWith('127.')) return true;
  if (clean.startsWith('10.') || clean.startsWith('192.168.') || clean.startsWith('fc') || clean.startsWith('fd')) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)) return true;
  return false;
}

function setCache(ip: string, result: GeoDetectionResult): void {
  if (GEO_CACHE.size >= MAX_CACHE_SIZE) {
    const firstKey = GEO_CACHE.keys().next().value;
    if (firstKey) GEO_CACHE.delete(firstKey);
  }
  GEO_CACHE.set(ip, { result, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deteta o país de origem da requisição com prioridade para cabeçalhos CDN/Edge
 * (Vercel, Cloudflare, CloudFront) e fallback por IP público com cache em memória.
 */
export async function detectCountryFromRequest(
  req: NextRequest,
  providedIp?: string
): Promise<GeoDetectionResult> {
  // 1. Cabeçalhos CDN/Edge (latência zero)
  const headerCountry =
    req.headers.get('x-vercel-ip-country') ||
    req.headers.get('cf-ipcountry') ||
    req.headers.get('cloudfront-viewer-country') ||
    req.headers.get('x-country-code');

  const normalizedHeader = normalizeCountryCode(headerCountry);
  if (normalizedHeader !== 'XX') {
    const city = req.headers.get('x-vercel-ip-city') || req.headers.get('cf-ipcity') || undefined;
    const region = req.headers.get('x-vercel-ip-country-region') || undefined;
    return {
      country: normalizedHeader,
      city: city ? decodeURIComponent(city) : undefined,
      region: region ? decodeURIComponent(region) : undefined,
    };
  }

  // 2. Fallback via IP público com cache em memória
  const ip = providedIp || extractClientIp(req);
  if (isPrivateOrLocalIp(ip)) {
    return { country: 'XX' };
  }

  const cached = GEO_CACHE.get(ip);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  // Tentar ipwho.is primeiro (sem necessidade de chave, rápido)
  const ipWhoData = await fetchJsonWithTimeout(
    `https://ipwho.is/${encodeURIComponent(ip)}?fields=success,country_code,city,region`,
    1500
  );
  if (ipWhoData?.success && ipWhoData?.country_code) {
    const result: GeoDetectionResult = {
      country: normalizeCountryCode(ipWhoData.country_code),
      city: ipWhoData.city || undefined,
      region: ipWhoData.region || undefined,
    };
    setCache(ip, result);
    return result;
  }

  // Segundo fallback: ipapi.co
  const ipApiData = await fetchJsonWithTimeout(
    `https://ipapi.co/${encodeURIComponent(ip)}/json/`,
    1500
  );
  if (ipApiData && !ipApiData.error && ipApiData.country_code) {
    const result: GeoDetectionResult = {
      country: normalizeCountryCode(ipApiData.country_code),
      city: ipApiData.city || undefined,
      region: ipApiData.region || undefined,
    };
    setCache(ip, result);
    return result;
  }

  return { country: 'XX' };
}
