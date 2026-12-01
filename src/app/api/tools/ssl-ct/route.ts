import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { extractRegistrableDomain } from '@/lib/domainTools/validators';
import { lookupCertificateTransparency } from '@/lib/domainTools/networkTools';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'ssl-ct', {
    getQueryAndKey: ({ query }) => {
      const domain = extractRegistrableDomain(query);
      return {
        rawQuery: domain,
        normalizedTarget: domain,
        cacheKey: `ct:${domain}`,
      };
    },
    execute: async ({ query, settings }) => {
      const data = await lookupCertificateTransparency(query, settings.requestTimeoutMs);
      return { data, provider: data.source };
    },
  });
}

export const GET = handler;
export const POST = handler;
