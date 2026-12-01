import { NextRequest } from 'next/server';
import net from 'net';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { normalizeAndValidateDomain, normalizeAndValidateIp } from '@/lib/domainTools/validators';
import { checkDnsBlacklists } from '@/lib/domainTools/networkTools';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'blacklist', {
    getQueryAndKey: ({ query }) => {
      const clean = query.trim().replace(/^\[|\]$/g, '');
      const normalized = net.isIP(clean)
        ? normalizeAndValidateIp(clean).ip
        : normalizeAndValidateDomain(query);
      return {
        rawQuery: normalized,
        normalizedTarget: normalized,
        cacheKey: `blacklist:${normalized}`,
      };
    },
    execute: async ({ query, settings }) => {
      const data = await checkDnsBlacklists(query, settings.requestTimeoutMs);
      return { data, provider: 'DNSBL Multi-Zone' };
    },
  });
}

export const GET = handler;
export const POST = handler;
