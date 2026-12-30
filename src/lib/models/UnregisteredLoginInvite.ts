import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IUnregisteredLoginInvite extends Document {
  email: string;
  attempts: number;
  country: string;
  ipAddress: string;
  status: 'invited' | 'suspicious_bot' | 'pending';
  suspiciousReason?: string;
  lastAttemptAt: string;
  lastInvitedAt?: string;
  lastAlertedAt?: string;
}

const UnregisteredLoginInviteSchema = new Schema<IUnregisteredLoginInvite>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    attempts: { type: Number, default: 1 },
    country: { type: String, default: 'XX', uppercase: true, trim: true },
    ipAddress: { type: String, default: '' },
    status: { type: String, enum: ['invited', 'suspicious_bot', 'pending'], default: 'pending' },
    suspiciousReason: { type: String, default: '' },
    lastAttemptAt: { type: String, default: () => new Date().toISOString() },
    lastInvitedAt: { type: String, default: '' },
    lastAlertedAt: { type: String, default: '' },
  },
  { timestamps: false, versionKey: false }
);

UnregisteredLoginInviteSchema.index({ lastInvitedAt: -1 });

const UnregisteredLoginInviteModel: Model<IUnregisteredLoginInvite> =
  mongoose.models.UnregisteredLoginInvite ||
  mongoose.model<IUnregisteredLoginInvite>('UnregisteredLoginInvite', UnregisteredLoginInviteSchema);

export default UnregisteredLoginInviteModel;
