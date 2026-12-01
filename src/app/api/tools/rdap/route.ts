import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { extractRegistrableDomain } from '@/lib/domainTools/validators';
import { lookupDomainRdapOrWhois } from '@/lib/domainTools/rdapWhois';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'rdap', {
    getQueryAndKey: ({ query }) => {
      const domain = extractRegistrableDomain(query);
      return { rawQuery: query, normalizedTarget: domain, cacheKey: `rdap:${domain}` };
    },
    execute: async ({ query, settings }) => {
      const data = await lookupDomainRdapOrWhois(query, {
        preferWhois: false,
        ianaBootstrapUrl: settings.providers.ianaRdapBootstrapUrl,
        rdapFallbackBaseUrl: settings.providers.rdapFallbackBaseUrl,
        enableWhoisFallback: settings.providers.enableWhoisFallback,
        timeoutMs: settings.requestTimeoutMs,
      });
      return { data, provider: data.rdapServer || data.whoisServer || 'rdap' };
    },
  });
}

export const GET = handler;
export const POST = handler;
