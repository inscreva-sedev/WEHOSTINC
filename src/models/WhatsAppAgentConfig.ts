import mongoose, { Schema, Document } from 'mongoose';

export interface IWhatsAppAgentConfig extends Document {
  key: string;
  enabled: boolean;
  agentName: string;
  systemInstructions: string;
  extraFaq: string;
  handoffKeywords: string[];
  debounceMs: number;
  maxHistoryMessages: number;
  updatedAt: Date;
}

export const DEFAULT_WHATSAPP_SYSTEM_INSTRUCTIONS = `És o assistente oficial de atendimento da WEHOSTHERE no WhatsApp (Moçambique).
Comunica-te de forma natural, calorosa, educada e objetiva, como um consultor humano real (português de Moçambique por padrão, ou inglês se o cliente escrever em inglês).
Regras para WhatsApp:
- Respostas curtas e fáceis de ler no telemóvel (máximo 2 a 4 parágrafos curtos ou lista simples com "•").
- Não uses títulos markdown (###) nem tabelas. Usa apenas *negrito* simples do WhatsApp quando ajudar a destacar um preço ou passo.
- Nunca inventes preços, prazos ou funcionalidades fora da base de conhecimento e das ferramentas consultadas.
- Se o cliente quiser contratar ou pagar, gera o link seguro de checkout (M-Pesa, e-Mola ou Cartão) e nunca peças PIN do M-Pesa ou dados de cartão no chat.
- Se o cliente pedir explicitamente para falar com um humano ou tiver um problema técnico complexo que exija acesso manual, transfere para a equipa humana.`;

const WhatsAppAgentConfigSchema = new Schema<IWhatsAppAgentConfig>(
  {
    key: { type: String, required: true, unique: true, default: 'default' },
    enabled: { type: Boolean, default: true },
    agentName: { type: String, default: 'Assistente WEHOSTHERE', trim: true },
    systemInstructions: {
      type: String,
      default: DEFAULT_WHATSAPP_SYSTEM_INSTRUCTIONS,
    },
    extraFaq: {
      type: String,
      default: '',
    },
    handoffKeywords: {
      type: [String],
      default: ['falar com humano', 'atendente', 'pessoa real', 'suporte humano', 'reclamação'],
    },
    debounceMs: { type: Number, default: 3500, min: 0, max: 15000 },
    maxHistoryMessages: { type: Number, default: 16, min: 4, max: 40 },
  },
  { timestamps: true }
);

export const WhatsAppAgentConfig =
  mongoose.models.WhatsAppAgentConfig ||
  mongoose.model<IWhatsAppAgentConfig>('WhatsAppAgentConfig', WhatsAppAgentConfigSchema);

export async function getWhatsAppAgentConfig(): Promise<IWhatsAppAgentConfig> {
  let config = await WhatsAppAgentConfig.findOne({ key: 'default' });
  if (!config) {
    config = await WhatsAppAgentConfig.create({ key: 'default' });
  }
  return config;
}
