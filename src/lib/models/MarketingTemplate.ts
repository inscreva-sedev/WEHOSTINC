import mongoose, { Schema, Document } from 'mongoose';
import { DEFAULT_PROSPECTION_TEMPLATES } from '@/lib/marketingProspection';

export interface IMarketingTemplate extends Document {
  templateId: string;
  name: string;
  badge: string;
  adKey: string;
  layout: 'marketing' | 'formal';
  includeVisualGallery: boolean;
  subject: string;
  body: string;
  isSystem: boolean;
  order: number;
  createdAt: Date;
  updatedAt: Date;
}

const MarketingTemplateSchema = new Schema<IMarketingTemplate>(
  {
    templateId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    badge: {
      type: String,
      default: 'Personalizado',
      trim: true,
    },
    adKey: {
      type: String,
      default: '',
      trim: true,
    },
    layout: {
      type: String,
      enum: ['marketing', 'formal'],
      default: 'marketing',
    },
    includeVisualGallery: {
      type: Boolean,
      default: false,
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
    isSystem: {
      type: Boolean,
      default: false,
    },
    order: {
      type: Number,
      default: 100,
    },
  },
  { timestamps: true }
);

MarketingTemplateSchema.index({ order: 1, createdAt: 1 });

export const MarketingTemplate =
  mongoose.models.MarketingTemplate ||
  mongoose.model<IMarketingTemplate>('MarketingTemplate', MarketingTemplateSchema);

export async function ensureDefaultMarketingTemplates(): Promise<boolean> {
  const ops = DEFAULT_PROSPECTION_TEMPLATES.map((tpl, idx) => ({
    updateOne: {
      filter: { templateId: tpl.id },
      update: {
        $setOnInsert: {
          templateId: tpl.id,
          name: tpl.name,
          badge: tpl.badge,
          adKey: tpl.id,
          layout: tpl.layout === 'formal' ? 'formal' : 'marketing',
          includeVisualGallery:
            tpl.includeVisualGallery !== undefined
              ? Boolean(tpl.includeVisualGallery)
              : tpl.id === 'dezembro_completo' || tpl.id === 'visual_3_imagens',
          subject: tpl.subject,
          body: tpl.body,
          isSystem: true,
          order: idx + 1,
        },
      },
      upsert: true,
    },
  }));

  if (ops.length === 0) return true;
  try {
    await MarketingTemplate.bulkWrite(ops, { ordered: false });
    return true;
  } catch (err: any) {
    console.warn(
      '[MarketingTemplate] Não foi possível inicializar coleção de modelos (ex.: limite de coleções do Atlas):',
      err?.message || err
    );
    return false;
  }
}
