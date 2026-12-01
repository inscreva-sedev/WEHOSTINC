import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { normalizeAndValidateDomain, normalizeDnsRecordType } from '@/lib/domainTools/validators';
import { checkDnsPropagation } from '@/lib/domainTools/dnsExtended';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'propagation', {
    getQueryAndKey: ({ query, type }) => {
      const domain = normalizeAndValidateDomain(query);
      const recordType = normalizeDnsRecordType(type || 'A');
      const effectiveType = recordType === 'ALL' ? 'A' : recordType;
      return {
        rawQuery: domain,
        normalizedTarget: `${domain}:${effectiveType}`,
        cacheKey: `prop:${effectiveType}:${domain}`,
      };
    },
    execute: async ({ query, extraParam, settings }) => {
      const data = await checkDnsPropagation(query, extraParam || 'A', {
        timeoutMs: settings.requestTimeoutMs,
      });
      return { data, provider: 'Multi-Resolver DNS/DoH' };
    },
  });
}

export const GET = handler;
export const POST = handler;
