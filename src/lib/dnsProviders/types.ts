import { DnsRecordType } from '@/lib/models/DnsZone';

// Registo canónico intermédio entre a MongoDB e os providers de DNS
export interface CanonicalDnsRecord {
  subname: string;   // '' = apex, 'www' = www.dominio.com
  type: DnsRecordType;
  content: string;
  ttl: number;
}

export interface DnsZoneInfo {
  domain: string;
  nameservers: string[];
}

export interface DnsProvider {
  getProviderType(): string;
  isConfigured(): boolean;
  getNameservers(): string[];
  ensureZone(domain: string): Promise<void>;
  // Substitui integralmente os registos geridos da zona pelos fornecidos
  syncZone(domain: string, records: CanonicalDnsRecord[]): Promise<void>;
}

export class DnsProviderError extends Error {
  statusCode?: number;
  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = 'DnsProviderError';
    this.statusCode = statusCode;
  }
}
