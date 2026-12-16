import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IStoreProduct extends Document {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  priceMzn: number;
  compareAtPriceMzn?: number;
  stock: number;
  imageUrl: string;
  isFeatured: boolean;
  logisticsReady: boolean;
  deliveryEstimate: string;
  specs: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IStoreLiveConfig extends Document {
  key: string;
  isLive: boolean;
  title: string;
  subtitle: string;
  streamUrl: string;
  logisticsStatusText: string;
  featuredProductId: string;
  updatedAt: string;
}

const StoreProductSchema = new Schema<IStoreProduct>(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true },
    category: { type: String, required: true, trim: true, default: 'Equipamentos' },
    description: { type: String, required: true },
    priceMzn: { type: Number, required: true, min: 1 },
    compareAtPriceMzn: { type: Number },
    stock: { type: Number, required: true, default: 10, min: 0 },
    imageUrl: { type: String, default: '' },
    isFeatured: { type: Boolean, default: false },
    logisticsReady: { type: Boolean, default: true },
    deliveryEstimate: { type: String, default: 'Entrega imediata (24h–48h)' },
    specs: { type: [String], default: [] },
    active: { type: Boolean, default: true },
    createdAt: { type: String, default: () => new Date().toISOString() },
    updatedAt: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: false, versionKey: false }
);

const StoreLiveConfigSchema = new Schema<IStoreLiveConfig>(
  {
    key: { type: String, required: true, unique: true, default: 'main' },
    isLive: { type: Boolean, default: true },
    title: { type: String, default: 'Live Tech WeHost - Equipamentos em Direto' },
    subtitle: {
      type: String,
      default: 'Demonstração ao vivo de equipamentos informáticos prontos para envio imediato.',
    },
    streamUrl: { type: String, default: '' },
    logisticsStatusText: {
      type: String,
      default: 'Logística Pronta • Stock verificado para envio imediato',
    },
    featuredProductId: { type: String, default: 'prod-cabo-rede-10m' },
    updatedAt: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: false, versionKey: false }
);

export const StoreProductModel: Model<IStoreProduct> =
  mongoose.models.StoreProduct || mongoose.model<IStoreProduct>('StoreProduct', StoreProductSchema);

export const StoreLiveConfigModel: Model<IStoreLiveConfig> =
  mongoose.models.StoreLiveConfig ||
  mongoose.model<IStoreLiveConfig>('StoreLiveConfig', StoreLiveConfigSchema);

export const DEFAULT_STORE_PRODUCTS = [
  {
    id: 'prod-cabo-rede-10m',
    name: 'Cabo de Rede Cat6 10 Metros (Alta Velocidade)',
    slug: 'cabo-de-rede-cat6-10m',
    category: 'Redes & Conectividade',
    description:
      'Cabo de rede Ethernet RJ45 Cat6 de 10 metros, blindado e testado para estúdio, podcast, escritório e gaming sem perdas de sinal até 1 Gbps.',
    priceMzn: 1000,
    compareAtPriceMzn: 1250,
    stock: 35,
    imageUrl: '/images/loja/cabo-rede.jpg',
    isFeatured: true,
    logisticsReady: true,
    deliveryEstimate: 'Envio imediato • Entrega 24h em Maputo/Matola',
    specs: ['Comprimento: 10 metros', 'Categoria: Cat6 Gigabit', 'Conectores RJ45 reforçados', 'Testado em estúdio / podcast'],
    active: true,
  },
  {
    id: 'prod-microfone-podcast-usb',
    name: 'Microfone Condensador USB para Podcast & Live',
    slug: 'microfone-condensador-usb-podcast',
    category: 'Áudio & Podcast',
    description:
      'Captação cristalina plug-and-play via USB-C/USB-A com filtro anti-pop e tripé de mesa, ideal para podcasts, lives e reuniões.',
    priceMzn: 3450,
    compareAtPriceMzn: 4200,
    stock: 12,
    imageUrl: '/images/loja/microfone-podcast.jpg',
    isFeatured: false,
    logisticsReady: true,
    deliveryEstimate: 'Envio imediato • 24h–48h',
    specs: ['Padrão polar cardióide', 'Conexão USB Plug & Play', 'Inclui tripé e filtro anti-pop'],
    active: true,
  },
  {
    id: 'prod-hub-usbc-7em1',
    name: 'Hub USB-C 7-em-1 HDMI 4K + Ethernet + PD',
    slug: 'hub-usbc-7em1-hdmi-ethernet',
    category: 'Acessórios & Cabos',
    description:
      'Expanda o seu portátil com HDMI 4K, porta de rede RJ45 Gigabit, 3x USB 3.0, leitor SD/TF e carregamento rápido USB-C PD 100W.',
    priceMzn: 1950,
    compareAtPriceMzn: 2400,
    stock: 18,
    imageUrl: '/images/loja/hub-usbc.jpg',
    isFeatured: false,
    logisticsReady: true,
    deliveryEstimate: 'Envio imediato • 24h–48h',
    specs: ['HDMI 4K@30Hz', 'Porta RJ45 Gigabit', 'Carregamento PD 100W', 'Corpo em alumínio'],
    active: true,
  },
  {
    id: 'prod-ssd-nvme-512gb',
    name: 'SSD NVMe M.2 512GB Alta Performance',
    slug: 'ssd-nvme-m2-512gb',
    category: 'Armazenamento',
    description:
      'Velocidade de leitura até 3500 MB/s para acelerar edição de vídeo, arranque do sistema e servidores locais.',
    priceMzn: 3900,
    compareAtPriceMzn: 4500,
    stock: 15,
    imageUrl: '/images/loja/disco-duro.jpg',
    isFeatured: false,
    logisticsReady: true,
    deliveryEstimate: 'Envio imediato • 24h–48h',
    specs: ['Capacidade: 512GB', 'Interface PCIe Gen3 x4', 'Leitura até 3500 MB/s'],
    active: true,
  },
];

export const DEFAULT_LIVE_CONFIG = {
  key: 'main',
  isLive: true,
  title: 'Live Tech WeHost - Equipamentos em Direto',
  subtitle: 'Equipamentos informáticos testados ao vivo com logística pronta para entrega imediata.',
  streamUrl: '',
  logisticsStatusText: 'Logística Pronta • Envio imediato garantido',
  featuredProductId: 'prod-cabo-rede-10m',
};

/**
 * Garante que a loja possui catálogo inicial e configuração de live no MongoDB.
 */
export async function ensureDefaultStoreData(): Promise<void> {
  const count = await StoreProductModel.countDocuments();
  if (count === 0) {
    const now = new Date().toISOString();
    await StoreProductModel.insertMany(
      DEFAULT_STORE_PRODUCTS.map((p) => ({ ...p, createdAt: now, updatedAt: now }))
    );
  } else {
    // Migração única do preço inicial antigo (650 MZN -> 1000 MZN) sem sobrescrever edições manuais futuras
    await StoreProductModel.updateOne(
      { id: 'prod-cabo-rede-10m', priceMzn: 650 },
      { $set: { priceMzn: 1000, compareAtPriceMzn: 1250, updatedAt: new Date().toISOString() } }
    );
  }

  const live = await StoreLiveConfigModel.findOne({ key: 'main' });
  if (!live) {
    await StoreLiveConfigModel.create({
      key: 'main',
      isLive: true,
      title: 'Live Tech WeHost - Equipamentos em Direto',
      subtitle: 'Equipamentos informáticos testados ao vivo com logística pronta para entrega imediata.',
      streamUrl: '',
      logisticsStatusText: 'Logística Pronta • Envio imediato garantido',
      featuredProductId: 'prod-cabo-rede-10m',
      updatedAt: new Date().toISOString(),
    });
  } else if (typeof live.title === 'string' && live.title.includes('\u2014')) {
    live.title = live.title.replace(/\u2014/g, '-');
    live.updatedAt = new Date().toISOString();
    await live.save();
  }
}
