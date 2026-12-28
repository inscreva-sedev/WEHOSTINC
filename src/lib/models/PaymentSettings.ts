import mongoose, { Schema, Document, Model } from 'mongoose';

export type CheckoutPaymentMethodKey =
  | 'mpesa'
  | 'emola'
  | 'card'
  | 'bank_transfer'
  | 'vpay';

export type CheckoutPaymentMethodsMap = Record<CheckoutPaymentMethodKey, boolean>;

export const DEFAULT_CHECKOUT_PAYMENT_METHODS: CheckoutPaymentMethodsMap = {
  mpesa: true,
  emola: false,
  card: true,
  bank_transfer: true,
  vpay: true,
};

export interface IPaymentSettings extends Document {
  key: string;
  methods: CheckoutPaymentMethodsMap;
  updatedBy?: string;
  updatedAt: Date;
}

const PaymentSettingsSchema = new Schema<IPaymentSettings>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'checkout_payment_methods',
    },
    methods: {
      mpesa: { type: Boolean, default: true },
      emola: { type: Boolean, default: false },
      card: { type: Boolean, default: true },
      bank_transfer: { type: Boolean, default: true },
      vpay: { type: Boolean, default: true },
    },
    updatedBy: { type: String, default: '' },
  },
  { timestamps: true }
);

const PaymentSettingsModel: Model<IPaymentSettings> =
  mongoose.models.PaymentSettings ||
  mongoose.model<IPaymentSettings>('PaymentSettings', PaymentSettingsSchema);

export async function getCheckoutPaymentMethods(): Promise<{
  methods: CheckoutPaymentMethodsMap;
  updatedBy?: string;
  updatedAt?: Date;
}> {
  try {
    const doc = (await PaymentSettingsModel.findOne({
      key: 'checkout_payment_methods',
    }).lean()) as any;

    if (!doc || !doc.methods) {
      return { methods: { ...DEFAULT_CHECKOUT_PAYMENT_METHODS } };
    }

    return {
      methods: {
        mpesa: doc.methods.mpesa !== false,
        emola: Boolean(doc.methods.emola),
        card: doc.methods.card !== false,
        bank_transfer: doc.methods.bank_transfer !== false,
        vpay: doc.methods.vpay !== false,
      },
      updatedBy: doc.updatedBy,
      updatedAt: doc.updatedAt,
    };
  } catch {
    return { methods: { ...DEFAULT_CHECKOUT_PAYMENT_METHODS } };
  }
}

export default PaymentSettingsModel;
