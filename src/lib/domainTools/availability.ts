import dns from 'dns/promises';
import { getDomainPrice, sanitizeDomainName } from '@/lib/domains';
import { getResellerConfig } from '@/lib/reseller';
import type { DomainAvailabilityCheckResult } from './types';
import { extractRegistrableDomain } from './validators';

async function checkNamecheapAvailability(domain: string, apiUser: string, apiKey: string): Promise<boolean | null> {
  try {
    const params = new URLSearchParams({
      ApiUser: apiUser,
      ApiKey: apiKey,
      UserName: apiUser,
      Command: 'namecheap.domains.check',
      ClientIp: '127.0.0.1',
      DomainList: domain,
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(`https://api.namecheap.com/xml.response?${params.toString()}`, {
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const xml = await res.text();
      if (/Status="OK"/i.test(xml)) {
        if (/Available="true"/i.test(xml)) return true;
        if (/Available="false"/i.test(xml)) return false;
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

async function checkAvailabilityViaDns(domain: string): Promise<boolean> {
  const resolver = new dns.Resolver();
  resolver.setServers(['1.1.1.1', '8.8.8.8']);

  try {
    const ns = await resolver.resolveNs(domain);
    if (Array.isArray(ns) && ns.length > 0) return false;
  } catch (err: any) {
    if (err?.code === 'ENODATA' || err?.code === 'ESERVFAIL') return false;
  }

  try {
    const ipv4 = await resolver.resolve4(domain);
    if (Array.isArray(ipv4) && ipv4.length > 0) return false;
  } catch (err: any) {
    if (err?.code === 'ENODATA' || err?.code === 'ESERVFAIL') return false;
  }

  return true;
}

/**
 * Checks commercial domain availability before proceeding to checkout.
 * Uses configured registrar API when available; never infers availability from WHOIS/RDAP alone.
 */
export async function checkDomainCommercialAvailability(
  rawDomain: string,
  enableRegistrarCheck: boolean = true
): Promise<DomainAvailabilityCheckResult> {
  const domain = extractRegistrableDomain(rawDomain);
  const { sld, extension } = sanitizeDomainName(domain);
  const priceMzn = getDomainPrice(extension);

  const reservedWords = new Set(['google', 'facebook', 'microsoft', 'wehosthere', 'apple', 'gov']);
  if (reservedWords.has(sld.toLowerCase())) {
    return {
      domain,
      sld,
      extension,
      isAvailable: false,
      priceMzn,
      verificationSource: 'dns-check',
      provider: 'WEHOSTHERE Policy Check',
      authoritativeNote: 'Domínio reservado ou indisponível para registo.',
      checkoutUrl: `/dominios?q=${encodeURIComponent(domain)}`,
      checkedAt: new Date().toISOString(),
    };
  }

  if (enableRegistrarCheck) {
    const config = getResellerConfig();
    if (config.provider === 'namecheap' && config.apiUser && config.apiKey) {
      const apiAvailable = await checkNamecheapAvailability(domain, config.apiUser, config.apiKey);
      if (apiAvailable !== null) {
        return {
          domain,
          sld,
          extension,
          isAvailable: apiAvailable,
          priceMzn,
          verificationSource: 'registrar-api',
          provider: 'Namecheap Registrar API',
          authoritativeNote: apiAvailable
            ? 'Disponibilidade confirmada diretamente via API do registrar.'
            : 'Domínio indisponível segundo consulta na API do registrar.',
          checkoutUrl: `/checkout?plan=none&domain=${encodeURIComponent(domain)}&domainPrice=${priceMzn}`,
          checkedAt: new Date().toISOString(),
        };
      }
    }
  }

  const dnsAvailable = await checkAvailabilityViaDns(domain);
  return {
    domain,
    sld,
    extension,
    isAvailable: dnsAvailable,
    priceMzn,
    verificationSource: 'dns-check',
    provider: 'WEHOSTHERE DNS Verification',
    authoritativeNote: dnsAvailable
      ? 'Sem registos DNS ativos detetados; disponibilidade final confirmada pela equipa/registrar no registo.'
      : 'O domínio possui registos DNS ativos e aparenta estar ocupado.',
    checkoutUrl: `/checkout?plan=none&domain=${encodeURIComponent(domain)}&domainPrice=${priceMzn}`,
    checkedAt: new Date().toISOString(),
  };
}
