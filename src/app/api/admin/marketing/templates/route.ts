import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import {
  ensureDefaultMarketingTemplates,
  MarketingTemplate,
} from '@/lib/models/MarketingTemplate';
import { DEFAULT_PROSPECTION_TEMPLATES } from '@/lib/marketingProspection';

function slugifyTemplateId(input: string): string {
  const base = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return base || `modelo_${Date.now()}`;
}

function serializeTemplate(doc: any) {
  return {
    _id: String(doc._id),
    id: doc.templateId,
    templateId: doc.templateId,
    name: doc.name,
    badge: doc.badge || 'Personalizado',
    adKey: doc.adKey || doc.templateId,
    layout: doc.layout === 'formal' ? 'formal' : 'marketing',
    includeVisualGallery: Boolean(doc.includeVisualGallery),
    subject: doc.subject,
    body: doc.body,
    isSystem: Boolean(doc.isSystem),
    order: Number(doc.order) || 100,
    updatedAt: doc.updatedAt,
  };
}

export async function GET(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    await connectDB();
    const seeded = await ensureDefaultMarketingTemplates();

    const docs = await MarketingTemplate.find({})
      .sort({ order: 1, updatedAt: -1 })
      .lean();

    if (docs.length === 0 && !seeded) {
      return NextResponse.json({
        success: true,
        fallback: true,
        templates: DEFAULT_PROSPECTION_TEMPLATES.map((tpl, idx) => ({
          id: tpl.id,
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
        })),
      });
    }

    return NextResponse.json({
      success: true,
      templates: docs.map(serializeTemplate),
    });
  } catch (err: any) {
    console.error('[Marketing Templates GET] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao carregar modelos.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    const body = await req.json();
    await connectDB();

    if (body.action === 'reset_default' && body.templateId) {
      const def = DEFAULT_PROSPECTION_TEMPLATES.find((t) => t.id === body.templateId);
      if (!def) {
        return NextResponse.json(
          { success: false, error: 'Modelo padrão não encontrado.' },
          { status: 404 }
        );
      }

      const restored = await MarketingTemplate.findOneAndUpdate(
        { templateId: def.id },
        {
          $set: {
            name: def.name,
            badge: def.badge,
            adKey: def.id,
            layout: def.layout === 'formal' ? 'formal' : 'marketing',
            includeVisualGallery:
              def.includeVisualGallery !== undefined
                ? Boolean(def.includeVisualGallery)
                : def.id === 'dezembro_completo' || def.id === 'visual_3_imagens',
            subject: def.subject,
            body: def.body,
            isSystem: true,
          },
        },
        { upsert: true, new: true }
      ).lean();

      return NextResponse.json({
        success: true,
        template: serializeTemplate(restored),
      });
    }

    const name = String(body.name || '').trim();
    const subject = String(body.subject || '').trim();
    const rawBody = String(body.body || '');
    const badge = String(body.badge || 'Personalizado').trim() || 'Personalizado';
    const layout = body.layout === 'formal' ? 'formal' : 'marketing';
    const includeVisualGallery = Boolean(body.includeVisualGallery);

    if (!name || !subject || !rawBody.trim()) {
      return NextResponse.json(
        { success: false, error: 'Nome, assunto e corpo da mensagem são obrigatórios.' },
        { status: 400 }
      );
    }

    const baseSlug = slugifyTemplateId(body.templateId || body.adKey || name);
    let uniqueTemplateId = baseSlug;
    let suffix = 2;
    while (await MarketingTemplate.exists({ templateId: uniqueTemplateId })) {
      uniqueTemplateId = `${baseSlug}_${suffix}`;
      suffix++;
    }

    const adKey = String(body.adKey || uniqueTemplateId).trim().toLowerCase() || uniqueTemplateId;

    const created = await MarketingTemplate.create({
      templateId: uniqueTemplateId,
      name,
      badge,
      adKey,
      layout,
      includeVisualGallery,
      subject,
      body: rawBody,
      isSystem: false,
      order: 100,
    });

    return NextResponse.json({
      success: true,
      template: serializeTemplate(created.toObject()),
    });
  } catch (err: any) {
    console.error('[Marketing Templates POST] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao guardar novo modelo.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    const body = await req.json();
    await connectDB();

    const filter = body._id
      ? { _id: body._id }
      : body.templateId
      ? { templateId: String(body.templateId).trim() }
      : null;

    if (!filter) {
      return NextResponse.json(
        { success: false, error: 'ID do modelo obrigatório.' },
        { status: 400 }
      );
    }

    const updates: Record<string, any> = {};
    if (body.name !== undefined) {
      const cleanName = String(body.name).trim();
      if (!cleanName) {
        return NextResponse.json(
          { success: false, error: 'O nome do modelo não pode ficar vazio.' },
          { status: 400 }
        );
      }
      updates.name = cleanName;
    }
    if (body.badge !== undefined) {
      updates.badge = String(body.badge).trim() || 'Personalizado';
    }
    if (body.adKey !== undefined) {
      updates.adKey = String(body.adKey).trim().toLowerCase();
    }
    if (body.layout !== undefined) {
      updates.layout = body.layout === 'formal' ? 'formal' : 'marketing';
    }
    if (body.includeVisualGallery !== undefined) {
      updates.includeVisualGallery = Boolean(body.includeVisualGallery);
    }
    if (body.subject !== undefined) {
      const cleanSubject = String(body.subject).trim();
      if (!cleanSubject) {
        return NextResponse.json(
          { success: false, error: 'O assunto não pode ficar vazio.' },
          { status: 400 }
        );
      }
      updates.subject = cleanSubject;
    }
    if (body.body !== undefined) {
      const cleanBody = String(body.body);
      if (!cleanBody.trim()) {
        return NextResponse.json(
          { success: false, error: 'O corpo da mensagem não pode ficar vazio.' },
          { status: 400 }
        );
      }
      updates.body = cleanBody;
    }

    const updated = await MarketingTemplate.findOneAndUpdate(
      filter,
      { $set: updates },
      { new: true }
    ).lean();

    if (!updated) {
      return NextResponse.json(
        { success: false, error: 'Modelo não encontrado.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      template: serializeTemplate(updated),
    });
  } catch (err: any) {
    console.error('[Marketing Templates PATCH] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao atualizar modelo.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const idParam = searchParams.get('id');
    const body = idParam ? {} : await req.json().catch(() => ({}));
    const targetId = idParam || body.id || body._id;

    if (!targetId) {
      return NextResponse.json(
        { success: false, error: 'Informe o ID do modelo a eliminar.' },
        { status: 400 }
      );
    }

    const existing = await MarketingTemplate.findById(targetId).lean() as any;
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Modelo não encontrado.' },
        { status: 404 }
      );
    }
    if (existing.isSystem) {
      return NextResponse.json(
        {
          success: false,
          error: 'Os modelos base do sistema não podem ser eliminados, mas podem ser editados.',
        },
        { status: 400 }
      );
    }

    await MarketingTemplate.findByIdAndDelete(targetId);
    return NextResponse.json({ success: true, deleted: 1 });
  } catch (err: any) {
    console.error('[Marketing Templates DELETE] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao eliminar modelo.' },
      { status: 500 }
    );
  }
}
