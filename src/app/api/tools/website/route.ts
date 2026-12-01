import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { extractHostname, isBlockedHostnameString } from '@/lib/domainTools/validators';
import { checkWebsiteAccessibility } from '@/lib/domainTools/websiteChecker';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'website', {
    getQueryAndKey: ({ query }) => {
      const host = extractHostname(query);
      if (isBlockedHostnameString(host)) {
        throw new Error('Endereço interno ou reservado não permitido.');
      }
      const trimmed = query.trim();
      const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
        ? trimmed.toLowerCase()
        : `https://${host}`;
      return {
        rawQuery: trimmed,
        normalizedTarget: normalized,
        cacheKey: `website:${normalized}`,
      };
    },
    execute: async ({ query, settings }) => {
      const data = await checkWebsiteAccessibility(query, {
        timeoutMs: settings.requestTimeoutMs,
      });
      return { data, provider: 'HTTP Safe Probe' };
    },
  });
}

export const GET = handler;
export const POST = handler;
