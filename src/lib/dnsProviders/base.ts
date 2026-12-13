// DNS Provider factory
// DNS_PROVIDER=desec | powerdns | none (default: none - registos ficam só na MongoDB)

import { DnsProvider } from './types';
import { DeSecDnsProvider } from './desec';
import { PowerDnsProvider } from './powerdns';

let cached: DnsProvider | null | undefined;

export function getDnsProvider(): DnsProvider | null {
  if (cached !== undefined) return cached;

  const type = (process.env.DNS_PROVIDER || 'none').trim().toLowerCase();
  try {
    switch (type) {
      case 'desec':
        cached = new DeSecDnsProvider();
        break;
      case 'powerdns':
        cached = new PowerDnsProvider();
        break;
      default:
        cached = null;
    }
  } catch (err) {
    console.error('[DnsProvider] Falha ao instanciar provider:', err);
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
