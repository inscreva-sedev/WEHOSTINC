import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { normalizeAndValidateIp } from '@/lib/domainTools/validators';
import { lookupIpAddress } from '@/lib/domainTools/ipLookup';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'ip', {
    getQueryAndKey: ({ query }) => {
      const { ip } = normalizeAndValidateIp(query);
      return { rawQuery: query, normalizedTarget: ip, cacheKey: `ip:${ip}` };
    },
    execute: async ({ query, settings }) => {
      const data = await lookupIpAddress(query, {
        primaryProvider: settings.providers.ipPrimaryProvider,
        timeoutMs: settings.requestTimeoutMs,
      });
      return { data, provider: data.provider };
    },
  });
}

export const GET = handler;
export const POST = handler;
