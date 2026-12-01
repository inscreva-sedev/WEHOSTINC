import { NextRequest } from 'next/server';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { extractRegistrableDomain } from '@/lib/domainTools/validators';
import { runEmailDiagnostics } from '@/lib/domainTools/emailDiagnostics';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'email', {
    getQueryAndKey: ({ query, type }) => {
      const domain = extractRegistrableDomain(query);
      const selector = type.replace(/[^a-z0-9._-]/gi, '').slice(0, 60);
      return {
        rawQuery: domain,
        normalizedTarget: selector ? `${domain}:${selector}` : domain,
        cacheKey: `email:${domain}:${selector || 'default'}`,
      };
    },
    execute: async ({ query, extraParam, settings }) => {
      const data = await runEmailDiagnostics(query, {
        customSelector: extraParam || undefined,
        timeoutMs: settings.requestTimeoutMs,
      });
      return { data, provider: 'DNS + SMTP Handshake' };
    },
  });
}

export const GET = handler;
export const POST = handler;
