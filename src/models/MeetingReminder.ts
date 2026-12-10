import mongoose, { Schema, Document } from 'mongoose';

export type ReminderStatus =
  | 'pending'
  | 'processing'
  | 'sent'
  | 'skipped'
  | 'cancelled'
  | 'failed';

export interface IMeetingReminder extends Document {
  meetingId: mongoose.Types.ObjectId;
  offsetMinutes: number;
  label: string;
  scheduledFor: Date;
  timezone: string;
  status: ReminderStatus;
  sentAt?: Date;
  channels: string[];
  deliveryDetails?: {
    adminNotificationId?: string;
    pushSentCount?: number;
    emailStatus?: string;
  };
  errorMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

const MeetingReminderSchema = new Schema<IMeetingReminder>(
  {
    meetingId: {
      type: Schema.Types.ObjectId,
      ref: 'ClientMeeting',
      required: true,
    },
    offsetMinutes: { type: Number, required: true },
    label: { type: String, required: true, trim: true },
    scheduledFor: { type: Date, required: true },
    timezone: { type: String, default: 'Africa/Maputo' },
    status: {
      type: String,
      enum: ['pending', 'processing', 'sent', 'skipped', 'cancelled', 'failed'],
      default: 'pending',
    },
    sentAt: { type: Date },
    channels: { type: [String], default: [] },
    deliveryDetails: {
      adminNotificationId: { type: String },
      pushSentCount: { type: Number },
      emailStatus: { type: String },
    },
    errorMessage: { type: String },
  },
  { timestamps: true }
);

MeetingReminderSchema.index({ meetingId: 1, offsetMinutes: 1 }, { unique: true });
MeetingReminderSchema.index({ status: 1, scheduledFor: 1 });

export default mongoose.models.MeetingReminder ||
  mongoose.model<IMeetingReminder>('MeetingReminder', MeetingReminderSchema);
