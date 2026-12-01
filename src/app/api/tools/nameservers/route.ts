import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { normalizeAndValidateDomain } from '@/lib/domainTools/validators';
import { lookupNameservers } from '@/lib/domainTools/nameserverLookup';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'nameservers', {
    getQueryAndKey: ({ query }) => {
      const domain = normalizeAndValidateDomain(query);
      return { rawQuery: query, normalizedTarget: domain, cacheKey: `ns:${domain}` };
    },
    execute: async ({ query, settings }) => {
      const data = await lookupNameservers(query, {
        timeoutMs: settings.requestTimeoutMs,
      });
      return { data, provider: data.provider };
    },
  });
}

export const GET = handler;
export const POST = handler;
