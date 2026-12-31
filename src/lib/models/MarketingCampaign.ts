import mongoose from 'mongoose';

const MarketingCampaignSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
  },
  subject: {
    type: String,
    required: true,
    trim: true,
  },
  body: {
    type: String,
    required: true,
  },
  fromEmail: {
    type: String,
    default: '',
    trim: true,
  },
  fromName: {
    type: String,
    default: 'WEHOSTHERE Comercial',
    trim: true,
  },
  replyTo: {
    type: String,
    default: '',
    trim: true,
  },
  templateId: {
    type: String,
    default: '',
    trim: true,
  },
  adKey: {
    type: String,
    default: '',
    trim: true,
  },
  variantLabel: {
    type: String,
    default: '',
    trim: true,
  },
  followUpEnabled: {
    type: Boolean,
    default: true,
  },
  targetFilter: {
    type: String,
    default: 'selected',
  },
  status: {
    type: String,
    enum: ['draft', 'sending', 'completed', 'partial'],
    default: 'draft',
  },
  totalRecipients: {
    type: Number,
    default: 0,
  },
  sentCount: {
    type: Number,
    default: 0,
  },
  failedCount: {
    type: Number,
    default: 0,
  },
  skippedCount: {
    type: Number,
    default: 0,
  },
  sentLeadEmails: {
    type: [String],
    default: [],
  },
  openCount: {
    type: Number,
    default: 0,
  },
  uniqueOpenCount: {
    type: Number,
    default: 0,
  },
  openedLeadEmails: {
    type: [String],
    default: [],
  },
  clickCount: {
    type: Number,
    default: 0,
  },
  uniqueClickCount: {
    type: Number,
    default: 0,
  },
  clickedLeadEmails: {
    type: [String],
    default: [],
  },
  attachments: {
    type: [String],
    default: [],
  },
  providersUsed: {
    type: [String],
    default: [],
  },
  failedDetails: {
    type: [
      {
        email: String,
        error: String,
      },
    ],
    default: [],
  },
  sentAt: {
    type: Date,
    default: null,
  },
}, {
  timestamps: true,
});

MarketingCampaignSchema.index({ createdAt: -1 });
MarketingCampaignSchema.index({ status: 1 });
MarketingCampaignSchema.index({ adKey: 1 });
MarketingCampaignSchema.index({ templateId: 1 });

export default mongoose.models.MarketingCampaign || mongoose.model('MarketingCampaign', MarketingCampaignSchema);
