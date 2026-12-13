import mongoose, { Schema, Document, Model } from 'mongoose';

export type DnsRecordType = 'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT' | 'NS' | 'SRV' | 'CAA';

export interface IDnsZone extends Document {
  id: string;
  domain: string;
  customerEmail: string;
  status: 'active' | 'suspended';
  comment?: string;
  createdAt?: string;
  updatedAt?: string;
}

const DnsZoneSchema = new Schema<IDnsZone>({
  id: { type: String, required: true, unique: true },
  domain: { type: String, required: true, unique: true, lowercase: true, trim: true },
  customerEmail: { type: String, required: true, lowercase: true, trim: true },
  status: { type: String, enum: ['active', 'suspended'], default: 'active' },
  comment: { type: String, trim: true },
  createdAt: { type: String, default: () => new Date().toISOString() },
  updatedAt: { type: String, default: () => new Date().toISOString() },
}, { timestamps: false, versionKey: false });

DnsZoneSchema.index({ customerEmail: 1 });

const DnsZoneModel: Model<IDnsZone> =
  mongoose.models.DnsZone || mongoose.model<IDnsZone>('DnsZone', DnsZoneSchema);

export interface IDnsRecord extends Document {
  id: string;
  zoneId: string;
  domain: string;
  type: DnsRecordType;
  name: string;
  content: string;
  ttl: number;
  priority?: number;
  createdAt?: string;
  updatedAt?: string;
}

const DnsRecordSchema = new Schema<IDnsRecord>({
  id: { type: String, required: true, unique: true },
  zoneId: { type: String, required: true, index: true },
  domain: { type: String, required: true, lowercase: true, trim: true, index: true },
  type: { type: String, enum: ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV', 'CAA'], required: true },
  name: { type: String, required: true, lowercase: true, trim: true },
  content: { type: String, required: true, trim: true },
  ttl: { type: Number, default: 3600, min: 60, max: 86400 },
  priority: { type: Number, min: 0, max: 65535 },
  createdAt: { type: String, default: () => new Date().toISOString() },
  updatedAt: { type: String, default: () => new Date().toISOString() },
}, { timestamps: false, versionKey: false });

DnsRecordSchema.index({ domain: 1, type: 1, name: 1 });

const DnsRecordModel: Model<IDnsRecord> =
  mongoose.models.DnsRecord || mongoose.model<IDnsRecord>('DnsRecord', DnsRecordSchema);

export { DnsZoneModel, DnsRecordModel };
export default DnsZoneModel;
