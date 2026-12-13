// DNS Provider factory
// DNS_PROVIDER=desec | powerdns | none (default: none - registos ficam só na MongoDB)

import { DnsProvider } from './types';

let cached: DnsProvider | null | undefined;

export function getDnsProvider(): DnsProvider | null {
  if (cached !== undefined) return cached;

  const type = (process.env.DNS_PROVIDER || 'none').trim().toLowerCase();
  switch (type) {
    case 'desec': {
      const { DeSecDnsProvider } = require('./desec');
      cached = new DeSecDnsProvider();
      break;
    }
    case 'powerdns': {
      const { PowerDnsProvider } = require('./powerdns');
      cached = new PowerDnsProvider();
      break;
    }
    default:
      cached = null;
  }
  return cached || null;
}

export function getConfiguredDnsProvider(): DnsProvider | null {
  const p = getDnsProvider();
  return p && p.isConfigured() ? p : null;
}

export { DnsProviderError } from './types';
export type { CanonicalDnsRecord, DnsProvider as DnsProviderInterface } from './types';
