import mongoose, { Schema, Document } from 'mongoose';
import type { DomainToolName } from './DomainToolLog';

export interface IDomainToolSettings extends Document {
  key: string;
  rateLimitMaxRequests: number;
  rateLimitWindowMs: number;
  cacheTtlSeconds: number;
  requestTimeoutMs: number;
  disabledTools: DomainToolName[];
  providers: {
    ianaRdapBootstrapUrl: string;
    rdapFallbackBaseUrl: string;
    dnsResolvers: string[];
    dohPrimaryUrl: string;
    dohSecondaryUrl: string;
    ipPrimaryProvider: 'iana-rdap' | 'ipapi' | 'ipwhois';
    enableWhoisFallback: boolean;
    enableRegistrarCheck: boolean;
  };
  updatedBy?: string;
  updatedAt: Date;
}

export const DEFAULT_TOOL_SETTINGS = {
  key: 'global',
  rateLimitMaxRequests: 30,
  rateLimitWindowMs: 60_000,
  cacheTtlSeconds: 300,
  requestTimeoutMs: 8_000,
  disabledTools: [] as DomainToolName[],
  providers: {
    ianaRdapBootstrapUrl: 'https://data.iana.org/rdap/dns.json',
    rdapFallbackBaseUrl: 'https://rdap.org',
    dnsResolvers: ['1.1.1.1', '8.8.8.8'],
    dohPrimaryUrl: 'https://cloudflare-dns.com/dns-query',
    dohSecondaryUrl: 'https://dns.google/resolve',
    ipPrimaryProvider: 'iana-rdap' as 'iana-rdap' | 'ipapi' | 'ipwhois',
    enableWhoisFallback: true,
    enableRegistrarCheck: true,
  },
};

const DomainToolSettingsSchema = new Schema<IDomainToolSettings>(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    rateLimitMaxRequests: { type: Number, default: 30, min: 5, max: 500 },
    rateLimitWindowMs: { type: Number, default: 60_000, min: 10_000, max: 3_600_000 },
    cacheTtlSeconds: { type: Number, default: 300, min: 0, max: 86_400 },
    requestTimeoutMs: { type: Number, default: 8_000, min: 2_000, max: 25_000 },
    disabledTools: { type: [String], default: [] },
    providers: {
      ianaRdapBootstrapUrl: { type: String, default: DEFAULT_TOOL_SETTINGS.providers.ianaRdapBootstrapUrl },
      rdapFallbackBaseUrl: { type: String, default: DEFAULT_TOOL_SETTINGS.providers.rdapFallbackBaseUrl },
      dnsResolvers: { type: [String], default: DEFAULT_TOOL_SETTINGS.providers.dnsResolvers },
      dohPrimaryUrl: { type: String, default: DEFAULT_TOOL_SETTINGS.providers.dohPrimaryUrl },
      dohSecondaryUrl: { type: String, default: DEFAULT_TOOL_SETTINGS.providers.dohSecondaryUrl },
      ipPrimaryProvider: { type: String, enum: ['iana-rdap', 'ipapi', 'ipwhois'], default: 'iana-rdap' },
      enableWhoisFallback: { type: Boolean, default: true },
      enableRegistrarCheck: { type: Boolean, default: true },
    },
    updatedBy: { type: String },
  },
  { timestamps: true }
);

export const DomainToolSettings =
  mongoose.models.DomainToolSettings ||
  mongoose.model<IDomainToolSettings>('DomainToolSettings', DomainToolSettingsSchema);
