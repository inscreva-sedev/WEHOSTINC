import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { normalizeAndValidateDomain } from '@/lib/domainTools/validators';
import { inspectSslCertificate } from '@/lib/domainTools/sslChecker';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'ssl', {
    getQueryAndKey: ({ query }) => {
      const hostname = normalizeAndValidateDomain(query);
      return {
        rawQuery: hostname,
        normalizedTarget: hostname,
        cacheKey: `ssl:${hostname}`,
      };
    },
    execute: async ({ query, settings }) => {
      const data = await inspectSslCertificate(query, {
        timeoutMs: settings.requestTimeoutMs,
      });
      return { data, provider: `TLS ${data.protocol || '443'}` };
    },
  });
}

export const GET = handler;
export const POST = handler;
