import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { connectDB } from '@/lib/mongodb';
import { requireAdmin } from '@/lib/serverAuth';
import {
  StoreProductModel,
  StoreLiveConfigModel,
  DEFAULT_STORE_PRODUCTS,
  DEFAULT_LIVE_CONFIG,
  ensureDefaultStoreData,
} from '@/lib/models/StoreProduct';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await connectDB();
    await ensureDefaultStoreData();

    const [rawProducts, liveConfig] = await Promise.all([
      StoreProductModel.find({ active: true })
        .sort({ isFeatured: -1, createdAt: 1 })
        .lean(),
      StoreLiveConfigModel.findOne({ key: 'main' }).lean(),
    ]);

    const defaultImgMap = new Map(
      DEFAULT_STORE_PRODUCTS.map((p) => [p.id, p.imageUrl])
    );

    const products =
      rawProducts.length > 0
        ? rawProducts.map((p: any) => ({
            ...p,
            imageUrl: p.imageUrl || defaultImgMap.get(String(p.id)) || '',
          }))
        : DEFAULT_STORE_PRODUCTS;

    return NextResponse.json({
      success: true,
      products,
      liveConfig: liveConfig || DEFAULT_LIVE_CONFIG,
    });
  } catch (error) {
    console.error('[Loja Products GET] Error (using fallback catalog):', error);
    return NextResponse.json({
      success: true,
      fallback: true,
      products: DEFAULT_STORE_PRODUCTS,
      liveConfig: DEFAULT_LIVE_CONFIG,
    });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ('error' in auth) return auth.error;

  try {
    await connectDB();
    const body = await req.json();

    const name = String(body?.name || '').trim();
    const category = String(body?.category || 'Equipamentos').trim();
    const description = String(body?.description || '').trim();
    const priceMzn = Number(body?.priceMzn || 0);
    const compareAtPriceMzn = body?.compareAtPriceMzn ? Number(body.compareAtPriceMzn) : undefined;
    const stock = Math.max(0, Math.floor(Number(body?.stock ?? 10)));
    const imageUrl = String(body?.imageUrl || '').trim();
    const isFeatured = Boolean(body?.isFeatured);
    const logisticsReady = body?.logisticsReady !== false;
    const deliveryEstimate = String(
      body?.deliveryEstimate || 'Envio imediato • Entrega 24h–48h'
    ).trim();
    const specs = Array.isArray(body?.specs)
      ? body.specs.map((s: unknown) => String(s).trim()).filter(Boolean)
      : [];

    if (!name || !description || !Number.isFinite(priceMzn) || priceMzn <= 0) {
      return NextResponse.json(
        { success: false, error: 'Nome, descrição e preço válido (MZN) são obrigatórios.' },
        { status: 400 }
      );
    }

    const id = `prod-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const slug = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    if (isFeatured) {
      await StoreProductModel.updateMany({}, { $set: { isFeatured: false } });
    }

    const now = new Date().toISOString();
    const product = await StoreProductModel.create({
      id,
      name,
      slug,
      category,
      description,
      priceMzn,
      compareAtPriceMzn,
      stock,
      imageUrl,
      isFeatured,
      logisticsReady,
      deliveryEstimate,
      specs,
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    if (isFeatured) {
      await StoreLiveConfigModel.findOneAndUpdate(
        { key: 'main' },
        { $set: { featuredProductId: id, updatedAt: now } },
        { upsert: true }
      );
    }

    return NextResponse.json({ success: true, product }, { status: 201 });
  } catch (error) {
    console.error('[Loja Products POST] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Erro ao criar produto na loja.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ('error' in auth) return auth.error;

  try {
    await connectDB();
    await ensureDefaultStoreData();
    const body = await req.json();
    const now = new Date().toISOString();

    // Atualizar produto em destaque
    if (body?.featuredProductId) {
      const targetId = String(body.featuredProductId).trim();
      const target = await StoreProductModel.findOne({ id: targetId, active: true });
      if (!target) {
        return NextResponse.json(
          { success: false, error: 'Produto não encontrado.' },
          { status: 404 }
        );
      }
      await StoreProductModel.updateMany({}, { $set: { isFeatured: false, updatedAt: now } });
      await StoreProductModel.updateOne(
        { id: targetId },
        { $set: { isFeatured: true, updatedAt: now } }
      );
      await StoreLiveConfigModel.findOneAndUpdate(
        { key: 'main' },
        { $set: { featuredProductId: targetId, updatedAt: now } },
        { upsert: true }
      );
    }

    // Atualizar configurações da live / logística
    const liveUpdates: Record<string, unknown> = { updatedAt: now };
    if (typeof body?.isLive === 'boolean') liveUpdates.isLive = body.isLive;
    if (typeof body?.title === 'string' && body.title.trim()) liveUpdates.title = body.title.trim();
    if (typeof body?.subtitle === 'string') liveUpdates.subtitle = body.subtitle.trim();
    if (typeof body?.streamUrl === 'string') liveUpdates.streamUrl = body.streamUrl.trim();
    if (typeof body?.logisticsStatusText === 'string' && body.logisticsStatusText.trim()) {
      liveUpdates.logisticsStatusText = body.logisticsStatusText.trim();
    }

    if (Object.keys(liveUpdates).length > 1) {
      await StoreLiveConfigModel.findOneAndUpdate(
        { key: 'main' },
        { $set: liveUpdates },
        { upsert: true }
      );
    }

    const [products, liveConfig] = await Promise.all([
      StoreProductModel.find({ active: true }).sort({ isFeatured: -1, createdAt: 1 }).lean(),
      StoreLiveConfigModel.findOne({ key: 'main' }).lean(),
    ]);

    return NextResponse.json({ success: true, products, liveConfig });
  } catch (error) {
    console.error('[Loja Products PATCH] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Erro ao atualizar configurações da loja.' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ('error' in auth) return auth.error;

  try {
    await connectDB();
    const body = await req.json();
    const id = String(body?.id || '').trim();

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'ID do produto é obrigatório.' },
        { status: 400 }
      );
    }

    const existing = await StoreProductModel.findOne({ id });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Produto não encontrado.' },
        { status: 404 }
      );
    }

    const now = new Date().toISOString();
    const updates: Record<string, unknown> = { updatedAt: now };

    if (typeof body?.name === 'string' && body.name.trim()) {
      updates.name = body.name.trim();
      updates.slug = body.name
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    }
    if (typeof body?.category === 'string' && body.category.trim()) {
      updates.category = body.category.trim();
    }
    if (typeof body?.description === 'string' && body.description.trim()) {
      updates.description = body.description.trim();
    }
    if (body?.priceMzn !== undefined) {
      const price = Number(body.priceMzn);
      if (!Number.isFinite(price) || price <= 0) {
        return NextResponse.json(
          { success: false, error: 'Preço inválido (deve ser maior que zero).' },
          { status: 400 }
        );
      }
      updates.priceMzn = price;
    }
    if (body?.compareAtPriceMzn !== undefined) {
      const cmp = Number(body.compareAtPriceMzn);
      updates.compareAtPriceMzn = Number.isFinite(cmp) && cmp > 0 ? cmp : undefined;
    }
    if (body?.stock !== undefined) {
      const stock = Math.floor(Number(body.stock));
      if (!Number.isFinite(stock) || stock < 0) {
        return NextResponse.json(
          { success: false, error: 'Stock inválido.' },
          { status: 400 }
        );
      }
      updates.stock = stock;
    }
    if (typeof body?.imageUrl === 'string') {
      updates.imageUrl = body.imageUrl.trim();
    }
    if (typeof body?.logisticsReady === 'boolean') {
      updates.logisticsReady = body.logisticsReady;
    }
    if (typeof body?.deliveryEstimate === 'string' && body.deliveryEstimate.trim()) {
      updates.deliveryEstimate = body.deliveryEstimate.trim();
    }
    if (Array.isArray(body?.specs)) {
      updates.specs = body.specs.map((s: unknown) => String(s).trim()).filter(Boolean);
    }
    if (typeof body?.active === 'boolean') {
      updates.active = body.active;
    }

    if (body?.isFeatured === true) {
      await StoreProductModel.updateMany({ id: { $ne: id } }, { $set: { isFeatured: false, updatedAt: now } });
      updates.isFeatured = true;
      await StoreLiveConfigModel.findOneAndUpdate(
        { key: 'main' },
        { $set: { featuredProductId: id, updatedAt: now } },
        { upsert: true }
      );
    } else if (body?.isFeatured === false) {
      updates.isFeatured = false;
    }

    const updated = await StoreProductModel.findOneAndUpdate(
      { id },
      { $set: updates },
      { new: true }
    ).lean();

    return NextResponse.json({ success: true, product: updated });
  } catch (error) {
    console.error('[Loja Products PUT] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Erro ao atualizar produto.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ('error' in auth) return auth.error;

  try {
    await connectDB();
    const urlId = req.nextUrl.searchParams.get('id')?.trim() || '';
    let id = urlId;
    if (!id) {
      try {
        const body = await req.json();
        id = String(body?.id || '').trim();
      } catch {}
    }

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'ID do produto é obrigatório para eliminar.' },
        { status: 400 }
      );
    }

    const deleted = await StoreProductModel.findOneAndDelete({ id });
    if (!deleted) {
      return NextResponse.json(
        { success: false, error: 'Produto não encontrado.' },
        { status: 404 }
      );
    }

    // Se o produto eliminado estava em destaque na Live, promover o próximo produto ativo
    if (deleted.isFeatured) {
      const now = new Date().toISOString();
      const nextProd = await StoreProductModel.findOne({ active: true }).sort({ createdAt: 1 });
      if (nextProd) {
        nextProd.isFeatured = true;
        nextProd.updatedAt = now;
        await nextProd.save();
        await StoreLiveConfigModel.findOneAndUpdate(
          { key: 'main' },
          { $set: { featuredProductId: nextProd.id, updatedAt: now } },
          { upsert: true }
        );
      } else {
        await StoreLiveConfigModel.findOneAndUpdate(
          { key: 'main' },
          { $set: { featuredProductId: '', updatedAt: now } },
          { upsert: true }
        );
      }
    }

    return NextResponse.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('[Loja Products DELETE] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Erro ao eliminar produto.' },
      { status: 500 }
    );
  }
}
