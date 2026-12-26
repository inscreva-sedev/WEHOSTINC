import mongoose, { Schema, Document } from 'mongoose';

export const DEFAULT_MARKETING_WHATSAPP_NUMBER = '258847877405';

export interface IMarketingSettings extends Document {
  key: string;
  whatsappNumber: string;
  whatsappButtonEnabled: boolean;
  updatedAt: Date;
}

const MarketingSettingsSchema = new Schema<IMarketingSettings>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    whatsappNumber: {
      type: String,
      default: DEFAULT_MARKETING_WHATSAPP_NUMBER,
      trim: true,
    },
    whatsappButtonEnabled: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export const MarketingSettings =
  mongoose.models.MarketingSettings ||
  mongoose.model<IMarketingSettings>('MarketingSettings', MarketingSettingsSchema);

export async function getMarketingSettings(): Promise<{
  whatsappNumber: string;
  whatsappButtonEnabled: boolean;
}> {
  try {
    let doc = await MarketingSettings.findOne({ key: 'default' }).lean() as any;
    if (!doc) {
      const created = await MarketingSettings.create({
        key: 'default',
        whatsappNumber: DEFAULT_MARKETING_WHATSAPP_NUMBER,
        whatsappButtonEnabled: true,
      });
      doc = created.toObject();
    }
    return {
      whatsappNumber: doc.whatsappNumber || DEFAULT_MARKETING_WHATSAPP_NUMBER,
      whatsappButtonEnabled: doc.whatsappButtonEnabled !== false,
    };
  } catch (err: any) {
    console.warn(
      '[MarketingSettings] Usando configuração padrão (falha ao ler/criar coleção):',
      err?.message || err
    );
    return {
      whatsappNumber: DEFAULT_MARKETING_WHATSAPP_NUMBER,
      whatsappButtonEnabled: true,
    };
  }
}
