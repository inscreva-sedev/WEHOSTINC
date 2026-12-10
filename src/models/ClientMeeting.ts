import mongoose, { Schema, Document } from 'mongoose';

export type MeetingCategory =
  | 'reuniao_empresarial'
  | 'alinhamento'
  | 'proposta'
  | 'suporte'
  | 'outro';
export type MeetingType = 'online' | 'presencial' | 'telefone' | 'whatsapp';
export type MeetingStatus =
  | 'agendada'
  | 'confirmada'
  | 'concluida'
  | 'cancelada'
  | 'adiada'
  | 'adiantada';
export type MeetingPriority = 'baixa' | 'normal' | 'alta' | 'urgente';
export type MeetingOutcomeFeedback =
  | 'sucesso'
  | 'atrasou_cliente'
  | 'atrasou_admin'
  | 'nao_compareceu'
  | 'parcial';

export interface IRescheduleEntry {
  fromDate: Date;
  toDate: Date;
  direction?: 'adiada' | 'adiantada';
  reason?: string;
  changedAt: Date;
  changedBy?: string;
}

export interface IClientMeeting extends Document {
  title: string;
  meetingCategory: MeetingCategory;
  clientName: string;
  clientNationality?: string;
  clientEmail?: string;
  clientPhone?: string;
  clientCompany?: string;
  clientWebsite?: string;
  scheduledAt: Date;
  timePending?: boolean;
  timezone: string;
  durationMinutes: number;
  meetingType: MeetingType;
  locationOrLink?: string;
  status: MeetingStatus;
  priority: MeetingPriority;
  reminderMinutesBefore: number;
  reminderSent: boolean;
  dayReminderSent: boolean;
  notes?: string;
  outcomeNotes?: string;
  outcomeFeedback?: MeetingOutcomeFeedback;
  rescheduleCount: number;
  rescheduleHistory: IRescheduleEntry[];
  createdBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ClientMeetingSchema = new Schema<IClientMeeting>(
  {
    title: { type: String, required: true, trim: true },
    meetingCategory: {
      type: String,
      enum: ['reuniao_empresarial', 'alinhamento', 'proposta', 'suporte', 'outro'],
      default: 'reuniao_empresarial',
    },
    clientName: { type: String, required: true, trim: true },
    clientNationality: { type: String, trim: true },
    clientEmail: { type: String, trim: true, lowercase: true },
    clientPhone: { type: String, trim: true },
    clientCompany: { type: String, trim: true },
    clientWebsite: { type: String, trim: true },
    scheduledAt: { type: Date, required: true },
    timePending: { type: Boolean, default: false },
    timezone: { type: String, default: 'Africa/Maputo', trim: true },
    durationMinutes: { type: Number, default: 30, min: 5, max: 480 },
    meetingType: {
      type: String,
      enum: ['online', 'presencial', 'telefone', 'whatsapp'],
      default: 'online',
    },
    locationOrLink: { type: String, trim: true },
    status: {
      type: String,
      enum: ['agendada', 'confirmada', 'concluida', 'cancelada', 'adiada', 'adiantada'],
      default: 'agendada',
    },
    priority: {
      type: String,
      enum: ['baixa', 'normal', 'alta', 'urgente'],
      default: 'normal',
    },
    reminderMinutesBefore: { type: Number, default: 30, min: 0, max: 10080 },
    reminderSent: { type: Boolean, default: false },
    dayReminderSent: { type: Boolean, default: false },
    notes: { type: String, trim: true },
    outcomeNotes: { type: String, trim: true },
    outcomeFeedback: {
      type: String,
      enum: ['sucesso', 'atrasou_cliente', 'atrasou_admin', 'nao_compareceu', 'parcial'],
    },
    rescheduleCount: { type: Number, default: 0 },
    rescheduleHistory: {
      type: [
        {
          fromDate: { type: Date, required: true },
          toDate: { type: Date, required: true },
          direction: { type: String, enum: ['adiada', 'adiantada'] },
          reason: { type: String, trim: true },
          changedAt: { type: Date, default: Date.now },
          changedBy: { type: String, trim: true },
        },
      ],
      default: [],
    },
    createdBy: { type: String, trim: true },
  },
  { timestamps: true }
);

ClientMeetingSchema.index({ scheduledAt: 1 });
ClientMeetingSchema.index({ status: 1, scheduledAt: 1 });
ClientMeetingSchema.index({ reminderSent: 1, scheduledAt: 1 });

export default mongoose.models.ClientMeeting ||
  mongoose.model<IClientMeeting>('ClientMeeting', ClientMeetingSchema);
