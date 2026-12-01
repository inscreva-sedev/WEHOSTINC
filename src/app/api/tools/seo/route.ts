import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { extractHostname, isBlockedHostnameString } from '@/lib/domainTools/validators';
import { runSeoAndWebsiteAudit } from '@/lib/domainTools/websiteSeoTools';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'seo', {
    getQueryAndKey: ({ query }) => {
      const host = extractHostname(query);
      if (isBlockedHostnameString(host)) {
        throw new Error('Endereço interno ou reservado não permitido.');
      }
      const trimmed = query.trim();
      const targetUrl = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : host;
      return {
        rawQuery: targetUrl,
        normalizedTarget: host,
        cacheKey: `seo:${targetUrl.toLowerCase()}`,
      };
    },
    execute: async ({ query, settings }) => {
      const data = await runSeoAndWebsiteAudit(query, {
        timeoutMs: settings.requestTimeoutMs,
        checkBrokenLinks: true,
      });
      return { data, provider: 'HTTP + Security Headers + SEO Parser' };
    },
  });
}

export const GET = handler;
export const POST = handler;
