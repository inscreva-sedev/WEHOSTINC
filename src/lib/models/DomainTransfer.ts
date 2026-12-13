import mongoose, { Schema, Document, Model } from 'mongoose';

export type DomainTransferStatus =
  | 'requested'        // pedido criado, a aguardar revisão/pagamento
  | 'in_review'        // em análise pela equipa
  | 'pending_auth'     // a aguardar auth code / aprovação no registador atual
  | 'submitted'        // transferência submetida ao registador
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface IDomainTransferEvent {
  status: DomainTransferStatus | string;
  note?: string;
  at: string;
  by?: string;
}

export interface IDomainTransfer extends Document {
  id: string;
  domain: string;
  tld?: string;
  years: number;
  currentRegistrar?: string;
  customerEmail: string;
  customerName?: string;
  customerPhone?: string;
  authCodeEncrypted?: string;
  status: DomainTransferStatus;
  timeline: IDomainTransferEvent[];
  adminNotes?: string;
  completedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

const DomainTransferSchema = new Schema<IDomainTransfer>({
  id: { type: String, required: true, unique: true },
  domain: { type: String, required: true, lowercase: true, trim: true },
  tld: { type: String },
  years: { type: Number, default: 1, min: 1, max: 10 },
  currentRegistrar: { type: String, trim: true },
  customerEmail: { type: String, required: true, lowercase: true, trim: true },
  customerName: { type: String, trim: true },
  customerPhone: { type: String, trim: true },
  authCodeEncrypted: { type: String },
  status: {
    type: String,
    enum: ['requested', 'in_review', 'pending_auth', 'submitted', 'completed', 'failed', 'cancelled'],
    default: 'requested',
    index: true,
  },
  timeline: {
    type: [new Schema({
      status: { type: String, required: true },
      note: { type: String },
      at: { type: String, required: true },
      by: { type: String },
    }, { _id: false })],
    default: [],
  },
  adminNotes: { type: String },
  completedAt: { type: String },
  createdAt: { type: String, default: () => new Date().toISOString() },
  updatedAt: { type: String, default: () => new Date().toISOString() },
}, { timestamps: false, versionKey: false });

DomainTransferSchema.index({ customerEmail: 1, createdAt: -1 });
DomainTransferSchema.index({ domain: 1, status: 1 });

const DomainTransferModel: Model<IDomainTransfer> =
  mongoose.models.DomainTransfer || mongoose.model<IDomainTransfer>('DomainTransfer', DomainTransferSchema);

export default DomainTransferModel;
