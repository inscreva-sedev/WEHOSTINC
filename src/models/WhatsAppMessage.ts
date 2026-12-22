import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IWhatsAppMessage extends Document {
  conversationId: Types.ObjectId;
  phone: string;
  waMessageId?: string;
  direction: 'inbound' | 'outbound';
  senderType: 'customer' | 'bot' | 'human' | 'system';
  messageType: 'text' | 'audio' | 'image' | 'document' | 'interactive' | 'template';
  text: string;
  mediaId?: string;
  mediaUrl?: string;
  mediaMimeType?: string;
  fileName?: string;
  status: 'received' | 'sent' | 'delivered' | 'read' | 'failed';
  errorMessage?: string;
  toolCalls?: string[];
  createdAt: Date;
}

const WhatsAppMessageSchema = new Schema<IWhatsAppMessage>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'WhatsAppConversation',
      required: true,
      index: true,
    },
    phone: { type: String, required: true, trim: true, index: true },
    waMessageId: { type: String, sparse: true, unique: true },
    direction: { type: String, enum: ['inbound', 'outbound'], required: true },
    senderType: {
      type: String,
      enum: ['customer', 'bot', 'human', 'system'],
      required: true,
    },
    messageType: {
      type: String,
      enum: ['text', 'audio', 'image', 'document', 'interactive', 'template'],
      default: 'text',
    },
    text: { type: String, default: '' },
    mediaId: { type: String },
    mediaUrl: { type: String },
    mediaMimeType: { type: String },
    fileName: { type: String },
    status: {
      type: String,
      enum: ['received', 'sent', 'delivered', 'read', 'failed'],
      default: 'received',
    },
    errorMessage: { type: String },
    toolCalls: { type: [String], default: [] },
    createdAt: { type: Date, default: Date.now, index: true },
  },
  { versionKey: false }
);

WhatsAppMessageSchema.index({ conversationId: 1, createdAt: 1 });

export const WhatsAppMessage =
  mongoose.models.WhatsAppMessage ||
  mongoose.model<IWhatsAppMessage>('WhatsAppMessage', WhatsAppMessageSchema);
