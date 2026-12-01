import mongoose, { Schema, Document } from 'mongoose';

export type DomainToolName = 'whois' | 'rdap' | 'dns' | 'ip' | 'nameservers' | 'website' | 'ssl' | 'availability';

export interface IDomainToolLog extends Document {
  tool: DomainToolName;
  query: string;
  normalizedTarget: string;
  success: boolean;
  cached: boolean;
  durationMs: number;
  provider?: string;
  statusCode: number;
  errorMessage?: string;
  ip?: string;
  userAgent?: string;
  createdAt: Date;
  updatedAt: Date;
}

const DomainToolLogSchema = new Schema<IDomainToolLog>(
  {
    tool: {
      type: String,
      enum: ['whois', 'rdap', 'dns', 'ip', 'nameservers', 'website', 'ssl', 'availability'],
      required: true,
      index: true,
    },
    query: { type: String, required: true, trim: true, maxlength: 260 },
    normalizedTarget: { type: String, required: true, trim: true, lowercase: true, maxlength: 260 },
    success: { type: Boolean, required: true, default: true, index: true },
    cached: { type: Boolean, required: true, default: false },
    durationMs: { type: Number, required: true, default: 0 },
    provider: { type: String, trim: true, maxlength: 120 },
    statusCode: { type: Number, required: true, default: 200 },
    errorMessage: { type: String, trim: true, maxlength: 500 },
    ip: { type: String, trim: true, maxlength: 64 },
    userAgent: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true }
);

DomainToolLogSchema.index({ createdAt: -1 });
DomainToolLogSchema.index({ tool: 1, createdAt: -1 });
DomainToolLogSchema.index({ success: 1, createdAt: -1 });

export const DomainToolLog =
  mongoose.models.DomainToolLog ||
  mongoose.model<IDomainToolLog>('DomainToolLog', DomainToolLogSchema);
