import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { normalizeAndValidateIp } from '@/lib/domainTools/validators';
import { lookupReverseDns } from '@/lib/domainTools/dnsExtended';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'reverse-dns', {
    getQueryAndKey: ({ query }) => {
      const { ip } = normalizeAndValidateIp(query);
      return {
        rawQuery: ip,
        normalizedTarget: ip,
        cacheKey: `ptr:${ip}`,
      };
    },
    execute: async ({ query, settings }) => {
      const data = await lookupReverseDns(query, settings.requestTimeoutMs);
      return { data, provider: data.provider };
    },
  });
}

export const GET = handler;
export const POST = handler;
