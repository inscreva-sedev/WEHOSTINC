import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { normalizeAndValidateDomain } from '@/lib/domainTools/validators';
import { checkDnssec } from '@/lib/domainTools/dnsExtended';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'dnssec', {
    getQueryAndKey: ({ query }) => {
      const domain = normalizeAndValidateDomain(query);
      return {
        rawQuery: domain,
        normalizedTarget: domain,
        cacheKey: `dnssec:${domain}`,
      };
    },
    execute: async ({ query, settings }) => {
      const data = await checkDnssec(query, settings.requestTimeoutMs);
      return { data, provider: 'DoH DNSSEC (DO=1)' };
    },
  });
}

export const GET = handler;
export const POST = handler;
