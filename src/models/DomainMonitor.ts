import mongoose, { Schema, Document } from 'mongoose';

export interface IDomainMonitorHistoryEntry {
  checkedAt: Date;
  httpReachable: boolean;
  httpStatus: number | null;
  httpResponseMs: number | null;
  sslValid: boolean | null;
  sslDaysRemaining: number | null;
  dnsHash: string;
  dnsChanged: boolean;
  domainExpiresAt?: string | null;
  healthScore?: number;
  alertsTriggered: string[];
}

export interface IDomainMonitor extends Document {
  domain: string;
  ownerEmail: string;
  isActive: boolean;
  checkIntervalMinutes: number;
  alertEmail?: string;
  alertOnHttpDown: boolean;
  alertOnSslExpiringDays: number;
  alertOnDnsChange: boolean;
  cooldownMinutes: number;
  lastCheckedAt?: Date;
  lastAlertSentAt?: Date;
  lastStatus: 'healthy' | 'warning' | 'critical' | 'pending';
  lastHttpStatus?: number | null;
  lastSslDaysRemaining?: number | null;
  lastDnsSnapshot: {
    a: string[];
    mx: string[];
    ns: string[];
    txt?: string[];
    www?: string[];
    dmarc?: string[];
  };
  lastDnsHash?: string;
  history: IDomainMonitorHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const DomainMonitorHistorySchema = new Schema<IDomainMonitorHistoryEntry>(
  {
    checkedAt: { type: Date, default: Date.now },
    httpReachable: { type: Boolean, required: true },
    httpStatus: { type: Number, default: null },
    httpResponseMs: { type: Number, default: null },
    sslValid: { type: Boolean, default: null },
    sslDaysRemaining: { type: Number, default: null },
    dnsHash: { type: String, default: '' },
    dnsChanged: { type: Boolean, default: false },
    domainExpiresAt: { type: String, default: null },
    healthScore: { type: Number, default: null },
    alertsTriggered: { type: [String], default: [] },
  },
  { _id: false }
);

const DomainMonitorSchema = new Schema<IDomainMonitor>(
  {
    domain: { type: String, required: true, trim: true, lowercase: true },
    ownerEmail: { type: String, required: true, trim: true, lowercase: true, index: true },
    isActive: { type: Boolean, default: true, index: true },
    checkIntervalMinutes: { type: Number, default: 60, min: 15, max: 1440 },
    alertEmail: { type: String, trim: true, lowercase: true },
    alertOnHttpDown: { type: Boolean, default: true },
    alertOnSslExpiringDays: { type: Number, default: 14, min: 1, max: 60 },
    alertOnDnsChange: { type: Boolean, default: true },
    cooldownMinutes: { type: Number, default: 120, min: 15, max: 1440 },
    lastCheckedAt: { type: Date },
    lastAlertSentAt: { type: Date },
    lastStatus: {
      type: String,
      enum: ['healthy', 'warning', 'critical', 'pending'],
      default: 'pending',
    },
    lastHttpStatus: { type: Number, default: null },
    lastSslDaysRemaining: { type: Number, default: null },
    lastDnsSnapshot: {
      a: { type: [String], default: [] },
      mx: { type: [String], default: [] },
      ns: { type: [String], default: [] },
      txt: { type: [String], default: [] },
      www: { type: [String], default: [] },
      dmarc: { type: [String], default: [] },
    },
    lastDnsHash: { type: String, default: '' },
    history: { type: [DomainMonitorHistorySchema], default: [] },
  },
  { timestamps: true }
);

DomainMonitorSchema.index({ domain: 1, ownerEmail: 1 }, { unique: true });

export const DomainMonitor =
  mongoose.models.DomainMonitor ||
  mongoose.model<IDomainMonitor>('DomainMonitor', DomainMonitorSchema);
