import { NextRequest } from 'next/server';
import net from 'net';
import { handleDomainToolRequest } from '@/lib/domainTools/routeHandler';
import { normalizeAndValidateDomain, normalizeAndValidateIp } from '@/lib/domainTools/validators';
import { runNetworkDiagnostics } from '@/lib/domainTools/networkTools';

async function handler(req: NextRequest) {
  return handleDomainToolRequest(req, 'network', {
    getQueryAndKey: ({ query, type }) => {
      const clean = query.trim().replace(/^\[|\]$/g, '');
      const normalized = net.isIP(clean)
        ? normalizeAndValidateIp(clean).ip
        : normalizeAndValidateDomain(query);
      const portTag = type.replace(/[^0-9,]/g, '').slice(0, 40) || 'default';
      return {
        rawQuery: normalized,
        normalizedTarget: `${normalized}:${portTag}`,
        cacheKey: `network:${normalized}:${portTag}`,
      };
    },
    execute: async ({ query, extraParam, settings }) => {
      const requestedPorts = extraParam
        ? extraParam
            .split(',')
            .map((n) => Number(n.trim()))
            .filter((n) => Number.isInteger(n) && n > 0 && n <= 65535)
        : undefined;
      const data = await runNetworkDiagnostics(query, requestedPorts, settings.requestTimeoutMs);
      return { data, provider: 'TCP RTT + Allowlisted Ports + ASN' };
    },
  });
}

export const GET = handler;
export const POST = handler;
