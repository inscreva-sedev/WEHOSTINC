import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IBlockedLoginTarget extends Document {
  target: string; // E-mail ou endereço IP em minúsculas
  kind: 'ip' | 'email';
  reason: string;
  blockedAt: string;
  expiresAt: string;
}

const BlockedLoginTargetSchema = new Schema<IBlockedLoginTarget>(
  {
    target: { type: String, required: true, unique: true, lowercase: true, trim: true },
    kind: { type: String, enum: ['ip', 'email'], required: true },
    reason: { type: String, default: 'Atividade suspeita / bot detetado' },
    blockedAt: { type: String, default: () => new Date().toISOString() },
    expiresAt: { type: String, required: true },
  },
  { timestamps: false, versionKey: false }
);

BlockedLoginTargetSchema.index({ expiresAt: 1 });

const BlockedLoginTargetModel: Model<IBlockedLoginTarget> =
  mongoose.models.BlockedLoginTarget ||
  mongoose.model<IBlockedLoginTarget>('BlockedLoginTarget', BlockedLoginTargetSchema);

export default BlockedLoginTargetModel;
