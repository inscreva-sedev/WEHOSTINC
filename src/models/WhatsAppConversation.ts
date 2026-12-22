import mongoose, { Schema, Document } from 'mongoose';

export interface IWhatsAppConversation extends Document {
  phone: string;
  contactName: string;
  userId?: string;
  mode: 'bot' | 'human';
  status: 'open' | 'resolved' | 'archived';
  lastMessageText: string;
  lastMessageAt: Date;
  lastInboundAt?: Date;
  unreadCount: number;
  handoffReason?: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const WhatsAppConversationSchema = new Schema<IWhatsAppConversation>(
  {
    phone: { type: String, required: true, unique: true, trim: true, index: true },
    contactName: { type: String, default: 'Cliente WhatsApp', trim: true },
    userId: { type: String, default: '' },
    mode: { type: String, enum: ['bot', 'human'], default: 'bot', index: true },
    status: { type: String, enum: ['open', 'resolved', 'archived'], default: 'open', index: true },
    lastMessageText: { type: String, default: '' },
    lastMessageAt: { type: Date, default: Date.now, index: true },
    lastInboundAt: { type: Date },
    unreadCount: { type: Number, default: 0 },
    handoffReason: { type: String, default: '' },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

WhatsAppConversationSchema.index({ status: 1, lastMessageAt: -1 });

export const WhatsAppConversation =
  mongoose.models.WhatsAppConversation ||
  mongoose.model<IWhatsAppConversation>('WhatsAppConversation', WhatsAppConversationSchema);
