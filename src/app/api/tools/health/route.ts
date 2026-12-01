import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { extractRegistrableDomain } from '@/lib/domainTools/validators';
import { runDomainHealthDashboard } from '@/lib/domainTools/domainHealth';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'health', {
    getQueryAndKey: ({ query }) => {
      const domain = extractRegistrableDomain(query);
      return {
        rawQuery: domain,
        normalizedTarget: domain,
        cacheKey: `health:${domain}`,
      };
    },
    execute: async ({ query, settings }) => {
      const data = await runDomainHealthDashboard(query, {
        timeoutMs: settings.requestTimeoutMs,
      });
      return { data, provider: 'Domain Health Audit Engine' };
    },
  });
}

export const GET = handler;
export const POST = handler;
