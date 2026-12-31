import mongoose from 'mongoose';

const MarketingLeadSchema = new mongoose.Schema({
  companyName: {
    type: String,
    required: true,
    trim: true,
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  contactName: {
    type: String,
    default: '',
    trim: true,
  },
  sector: {
    type: String,
    default: 'Geral',
    trim: true,
  },
  priority: {
    type: String,
    enum: ['alta', 'media', 'baixa'],
    default: 'media',
  },
  status: {
    type: String,
    enum: ['aguarda_validacao', 'validado', 'contactado', 'respondeu', 'convertido', 'opt_out'],
    default: 'aguarda_validacao',
  },
  emailProvider: {
    type: String,
    enum: ['gmail', 'yahoo', 'hotmail', 'outlook', 'corporativo', 'outro'],
    default: 'outro',
  },
  suggestedDomain: {
    type: String,
    default: '',
    trim: true,
  },
  suggestedEmail: {
    type: String,
    default: '',
    trim: true,
  },
  tags: {
    type: [String],
    default: [],
  },
  notes: {
    type: String,
    default: '',
  },
  lastContactedAt: {
    type: Date,
    default: null,
  },
  lastReplyAt: {
    type: Date,
    default: null,
  },
  convertedAt: {
    type: Date,
    default: null,
  },
  followupNotifiedAt: {
    type: Date,
    default: null,
  },
  domainAvailability: {
    type: String,
    enum: ['unknown', 'available', 'taken'],
    default: 'unknown',
  },
  domainCheckedAt: {
    type: Date,
    default: null,
  },
  contactCount: {
    type: Number,
    default: 0,
  },
  openCount: {
    type: Number,
    default: 0,
  },
  lastOpenedAt: {
    type: Date,
    default: null,
  },
  clickCount: {
    type: Number,
    default: 0,
  },
  lastClickedAt: {
    type: Date,
    default: null,
  },
  mxValid: {
    type: String,
    enum: ['unknown', 'valid', 'invalid'],
    default: 'unknown',
  },
  mxCheckedAt: {
    type: Date,
    default: null,
  },
  followUpStep: {
    type: Number,
    default: 0,
  },
  nextFollowUpAt: {
    type: Date,
    default: null,
  },
  whatsappNumber: {
    type: String,
    default: '',
    trim: true,
  },
  optOutAt: {
    type: Date,
    default: null,
  },
  excludeFromCampaigns: {
    type: Boolean,
    default: false,
  },
  source: {
    type: String,
    default: 'manual_import',
  },
}, {
  timestamps: true,
});

MarketingLeadSchema.index({ status: 1 });
MarketingLeadSchema.index({ sector: 1 });
MarketingLeadSchema.index({ priority: 1 });
MarketingLeadSchema.index({ emailProvider: 1 });
MarketingLeadSchema.index({ tags: 1 });

export default mongoose.models.MarketingLead || mongoose.model('MarketingLead', MarketingLeadSchema);
