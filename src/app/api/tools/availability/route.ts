import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { extractRegistrableDomain } from '@/lib/domainTools/validators';
import { checkDomainCommercialAvailability } from '@/lib/domainTools/availability';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'availability', {
    getQueryAndKey: ({ query }) => {
      const domain = extractRegistrableDomain(query);
      return {
        rawQuery: domain,
        normalizedTarget: domain,
        cacheKey: `availability:${domain}`,
      };
    },
    execute: async ({ query, settings }) => {
      const data = await checkDomainCommercialAvailability(
        query,
        settings.providers.enableRegistrarCheck
      );
      return { data, provider: data.provider };
    },
  });
}

export const GET = handler;
export const POST = handler;
