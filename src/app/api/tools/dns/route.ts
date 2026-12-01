import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { normalizeAndValidateDomain, normalizeDnsRecordType } from '@/lib/domainTools/validators';
import { lookupDnsRecords } from '@/lib/domainTools/dnsLookup';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'dns', {
    getQueryAndKey: ({ query, type }) => {
      const domain = normalizeAndValidateDomain(query);
      const recordType = normalizeDnsRecordType(type || 'ALL');
      return {
        rawQuery: query,
        normalizedTarget: `${domain}:${recordType}`,
        cacheKey: `dns:${recordType}:${domain}`,
      };
    },
    execute: async ({ query, extraParam, settings }) => {
      const data = await lookupDnsRecords(query, extraParam || 'ALL', {
        dnsResolvers: settings.providers.dnsResolvers,
        dohPrimaryUrl: settings.providers.dohPrimaryUrl,
        dohSecondaryUrl: settings.providers.dohSecondaryUrl,
        timeoutMs: settings.requestTimeoutMs,
      });
      return { data, provider: data.provider };
    },
  });
}

export const GET = handler;
export const POST = handler;
