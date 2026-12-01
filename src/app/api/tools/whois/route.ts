import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { extractRegistrableDomain } from '@/lib/domainTools/validators';
import { lookupDomainRdapOrWhois } from '@/lib/domainTools/rdapWhois';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'whois', {
    getQueryAndKey: ({ query, type }) => {
      const domain = extractRegistrableDomain(query);
      const preferWhois = type.toLowerCase() === 'whois';
      return {
        rawQuery: query,
        normalizedTarget: domain,
        cacheKey: `whois:${preferWhois ? 'raw' : 'rdap-first'}:${domain}`,
      };
    },
    execute: async ({ query, extraParam, settings }) => {
      const preferWhois = extraParam?.toLowerCase() === 'whois';
      const data = await lookupDomainRdapOrWhois(query, {
        preferWhois,
        ianaBootstrapUrl: settings.providers.ianaRdapBootstrapUrl,
        rdapFallbackBaseUrl: settings.providers.rdapFallbackBaseUrl,
        enableWhoisFallback: settings.providers.enableWhoisFallback,
        timeoutMs: settings.requestTimeoutMs,
      });
      return { data, provider: data.rdapServer || data.whoisServer || 'whois' };
    },
  });
}

export const GET = handler;
export const POST = handler;
