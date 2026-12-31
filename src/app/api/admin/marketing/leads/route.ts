import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import MarketingLead from '@/lib/models/MarketingLead';
import UserModel from '@/lib/models/User';
import {
  detectEmailProvider,
  inferCommercialPriority,
  parseLeadsText,
  suggestCorporateDomain,
  suggestCorporateEmail,
} from '@/lib/marketingProspection';
import { getMaputoTodayBounds } from '@/lib/marketingAiDiscover';

export async function GET(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    if (searchParams.get('summary') === '1') {
      const grouped = await MarketingLead.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]);
      const byStatus: Record<string, number> = {};
      let total = 0;
      for (const row of grouped) {
        const key = String(row._id || 'unknown');
        const count = Number(row.count) || 0;
        byStatus[key] = count;
        total += count;
      }
      return NextResponse.json({
        success: true,
        stats: {
          total,
          aguarda_validacao: byStatus.aguarda_validacao || 0,
          validado: byStatus.validado || 0,
          contactado: byStatus.contactado || 0,
          respondeu: byStatus.respondeu || 0,
          convertido: byStatus.convertido || 0,
          opt_out: byStatus.opt_out || 0,
        },
      });
    }

    let leads = await MarketingLead.find({}).sort({ createdAt: -1 }).lean() as any[];

    // Sincronizar automaticamente leads cujo e-mail já existe como conta registada em UserModel
    const candidateEmails = leads
      .filter((l) => l.status !== 'convertido' && l.status !== 'opt_out')
      .map((l) => String(l.email || '').toLowerCase().trim())
      .filter(Boolean);

    if (candidateEmails.length > 0) {
      const existingUsers = await UserModel.find({ email: { $in: candidateEmails } })
        .select('email name createdAt')
        .lean() as any[];

      if (existingUsers.length > 0) {
        const userMap = new Map<string, any>();
        for (const u of existingUsers) {
          userMap.set(String(u.email || '').toLowerCase().trim(), u);
        }

        const now = new Date();
        for (const lead of leads) {
          const matchedUser = userMap.get(String(lead.email || '').toLowerCase().trim());
          if (matchedUser && lead.status !== 'convertido' && lead.status !== 'opt_out') {
            const noteLine = `[Conta identificada]: Já possui conta na WEHOSTHERE (${matchedUser.name || lead.email}).`;
            const nextNotes = lead.notes && String(lead.notes).includes('[Conta identificada]')
              ? lead.notes
              : lead.notes
              ? `${lead.notes}\n${noteLine}`
              : noteLine;

            await MarketingLead.updateOne(
              { _id: lead._id },
              {
                $set: {
                  status: 'convertido',
                  convertedAt: lead.convertedAt || matchedUser.createdAt || now,
                  notes: nextNotes,
                },
                $addToSet: { tags: 'cliente-registado' },
              }
            );
            lead.status = 'convertido';
            lead.notes = nextNotes;
          }
        }
      }
    }

    const priorityRank: Record<string, number> = { alta: 0, media: 1, baixa: 2 };
    leads.sort((a: any, b: any) => {
      const pa = priorityRank[a.priority] ?? 1;
      const pb = priorityRank[b.priority] ?? 1;
      if (pa !== pb) return pa - pb;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    const sectors = Array.from(
      new Set(leads.map((l: any) => l.sector).filter(Boolean))
    ).sort();

    const stats = {
      total: leads.length,
      gmail: leads.filter((l: any) => l.emailProvider === 'gmail').length,
      alta: leads.filter((l: any) => l.priority === 'alta').length,
      aguarda_validacao: leads.filter((l: any) => l.status === 'aguarda_validacao').length,
      validado: leads.filter((l: any) => l.status === 'validado').length,
      contactado: leads.filter((l: any) => l.status === 'contactado').length,
      respondeu: leads.filter((l: any) => l.status === 'respondeu').length,
      convertido: leads.filter((l: any) => l.status === 'convertido').length,
      opt_out: leads.filter((l: any) => l.status === 'opt_out').length,
    };

    const { startOfDayUtc } = getMaputoTodayBounds();
    const aiTodayCount = leads.filter(
      (l: any) =>
        Array.isArray(l.tags) &&
        l.tags.includes('ia-prospeccao') &&
        l.createdAt &&
        new Date(l.createdAt).getTime() >= startOfDayUtc.getTime()
    ).length;

    return NextResponse.json({
      success: true,
      leads,
      sectors,
      stats,
      aiDailyStats: {
        todayCount: aiTodayCount,
        goal: 100,
      },
    });
  } catch (err: any) {
    console.error('[Marketing Leads GET] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao listar leads.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    const body = await req.json();
    const { action } = body;

    await connectDB();

    if (action === 'validate_mx') {
      const { leadIds } = body;
      const { checkEmailDomainMx } = await import('@/lib/marketingMx');
      const query: any =
        Array.isArray(leadIds) && leadIds.length > 0
          ? { _id: { $in: leadIds } }
          : { mxValid: { $in: ['unknown', null] }, excludeFromCampaigns: { $ne: true } };

      const targets = (await MarketingLead.find(query)
        .select('_id email')
        .limit(50)
        .lean()) as unknown as Array<{ _id: any; email: string }>;

      let validCount = 0;
      let invalidCount = 0;
      let unknownCount = 0;

      for (const lead of targets) {
        const status = await checkEmailDomainMx(lead.email);
        if (status === 'valid') validCount++;
        else if (status === 'invalid') invalidCount++;
        else unknownCount++;

        await MarketingLead.updateOne(
          { _id: lead._id },
          {
            $set: {
              mxValid: status,
              mxCheckedAt: new Date(),
              ...(status === 'invalid' ? { excludeFromCampaigns: true } : {}),
            },
          }
        );
      }

      return NextResponse.json({
        success: true,
        summary: {
          checked: targets.length,
          valid: validCount,
          invalid: invalidCount,
          unknown: unknownCount,
        },
      });
    }

    if (action === 'import_structured') {
      const { leads: rawLeads, tag, defaultStatus } = body;
      if (!Array.isArray(rawLeads) || rawLeads.length === 0) {
        return NextResponse.json(
          { success: false, error: 'Nenhum lead selecionado para importar.' },
          { status: 400 }
        );
      }

      const importTag = String(tag || 'ia-prospeccao').trim() || 'ia-prospeccao';
      const initialStatus = defaultStatus === 'validado' ? 'validado' : 'aguarda_validacao';

      let inserted = 0;
      let existing = 0;
      const now = new Date();

      for (const item of rawLeads) {
        const email = String(item?.email || '').toLowerCase().trim();
        const companyName = String(item?.companyName || '').trim();
        if (!email || !companyName) continue;

        const already = await MarketingLead.exists({ email });
        if (already) {
          existing++;
          continue;
        }

        const sector = String(item?.sector || 'Geral').trim() || 'Geral';
        const provider = detectEmailProvider(email);
        const suggestedDomain =
          String(item?.suggestedDomain || '').trim() || suggestCorporateDomain(companyName);
        const suggestedEmail =
          String(item?.suggestedEmail || '').trim() ||
          suggestCorporateEmail(companyName, suggestedDomain);
        const priority = inferCommercialPriority(sector, provider);

        await MarketingLead.create({
          companyName,
          email,
          contactName: String(item?.contactName || '').trim(),
          sector,
          priority,
          status: initialStatus,
          emailProvider: provider,
          suggestedDomain,
          suggestedEmail,
          tags: Array.isArray(item?.tags) && item.tags.length > 0
            ? Array.from(new Set([...item.tags, importTag]))
            : [importTag, 'ia-prospeccao'],
          notes: String(item?.notes || '').trim(),
          mxValid: item?.mxValid === 'valid' ? 'valid' : 'unknown',
          mxCheckedAt: item?.mxValid === 'valid' ? now : null,
        });
        inserted++;
      }

      return NextResponse.json({
        success: true,
        inserted,
        existing,
      });
    }

    if (action === 'import_text') {
      const { rawText, tag, defaultStatus } = body;
      if (!rawText || typeof rawText !== 'string' || !rawText.trim()) {
        return NextResponse.json(
          { success: false, error: 'Cole ou carregue a lista de contactos antes de importar.' },
          { status: 400 }
        );
      }

      const parsed = parseLeadsText(rawText);
      if (parsed.leads.length === 0) {
        return NextResponse.json(
          { success: false, error: 'Nenhum e-mail válido foi encontrado no texto fornecido.' },
          { status: 400 }
        );
      }

      const importTag = (tag || 'dezembro-2026').trim();
      const initialStatus = defaultStatus === 'validado' ? 'validado' : 'aguarda_validacao';

      let inserted = 0;
      let existingCount = 0;

      for (const item of parsed.leads) {
        const existing = await MarketingLead.findOne({ email: item.email });
        if (existing) {
          existingCount++;
          const updateFields: Record<string, any> = {};
          if (importTag && !(existing.tags || []).includes(importTag)) {
            updateFields.$addToSet = { tags: importTag };
          }
          if (item.sector && item.sector !== 'Geral' && existing.sector === 'Geral') {
            updateFields.sector = item.sector;
          }
          if (Object.keys(updateFields).length > 0) {
            await MarketingLead.updateOne({ _id: existing._id }, updateFields);
          }
        } else {
          const existingUser = await UserModel.findOne({ email: item.email }).select('email name createdAt').lean() as any;
          const tags = [importTag];
          if (item.emailProvider === 'gmail') tags.push('usa-gmail');
          if (existingUser) tags.push('cliente-registado');

          await MarketingLead.create({
            companyName: item.companyName,
            email: item.email,
            contactName: item.contactName,
            sector: item.sector,
            priority: item.priority,
            status: existingUser ? 'convertido' : initialStatus,
            convertedAt: existingUser ? (existingUser.createdAt || new Date()) : null,
            notes: existingUser ? `[Conta identificada]: Já possui conta na WEHOSTHERE (${existingUser.name || item.email}).` : '',
            emailProvider: item.emailProvider,
            suggestedDomain: item.suggestedDomain,
            suggestedEmail: item.suggestedEmail,
            tags: Array.from(new Set(tags.filter(Boolean))),
            source: 'manual_import',
          });
          inserted++;
        }
      }

      return NextResponse.json({
        success: true,
        summary: {
          parsed: parsed.leads.length,
          inserted,
          existing: existingCount,
          duplicatesRemoved: parsed.duplicatesRemoved,
          skippedLines: parsed.skippedLines,
        },
      });
    }

    // Criação individual
    const { companyName, email, sector, priority, contactName, tag } = body;
    if (!companyName || !email || !String(email).includes('@')) {
      return NextResponse.json(
        { success: false, error: 'Nome da empresa e e-mail válido são obrigatórios.' },
        { status: 400 }
      );
    }

    const cleanEmail = String(email).toLowerCase().trim();
    const provider = detectEmailProvider(cleanEmail);
    const domain = suggestCorporateDomain(companyName);
    const corpEmail = suggestCorporateEmail(companyName, domain);
    const computedPriority = priority || inferCommercialPriority(sector || 'Geral', provider);

    const existing = await MarketingLead.findOne({ email: cleanEmail });
    if (existing) {
      return NextResponse.json(
        { success: false, error: 'Já existe um lead registado com este e-mail.' },
        { status: 409 }
      );
    }

    const lead = await MarketingLead.create({
      companyName: String(companyName).trim(),
      email: cleanEmail,
      contactName: String(contactName || '').trim(),
      sector: String(sector || 'Geral').trim(),
      priority: computedPriority,
      status: 'validado',
      emailProvider: provider,
      suggestedDomain: domain,
      suggestedEmail: corpEmail,
      tags: [tag || 'manual', ...(provider === 'gmail' ? ['usa-gmail'] : [])],
      source: 'manual_form',
    });

    return NextResponse.json({ success: true, lead });
  } catch (err: any) {
    console.error('[Marketing Leads POST] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao guardar leads.' },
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

    if (Array.isArray(body.ids) && body.ids.length > 0 && body.status) {
      await MarketingLead.updateMany(
        { _id: { $in: body.ids } },
        {
          $set: {
            status: body.status,
            ...(body.status === 'opt_out' ? { optOutAt: new Date() } : {}),
          },
        }
      );
      return NextResponse.json({ success: true, updated: body.ids.length });
    }

    const { id, ...updates } = body;
    if (!id) {
      return NextResponse.json({ success: false, error: 'ID do lead obrigatório.' }, { status: 400 });
    }

    const allowedFields = [
      'companyName',
      'contactName',
      'sector',
      'priority',
      'status',
      'suggestedDomain',
      'suggestedEmail',
      'notes',
      'excludeFromCampaigns',
    ];
    const safeUpdates: Record<string, any> = {};
    for (const field of allowedFields) {
      if (updates[field] !== undefined) {
        safeUpdates[field] = updates[field];
      }
    }
    if (safeUpdates.status === 'opt_out') {
      safeUpdates.optOutAt = new Date();
    }

    const updatedLead = await MarketingLead.findByIdAndUpdate(id, { $set: safeUpdates }, { new: true }).lean();
    if (!updatedLead) {
      return NextResponse.json({ success: false, error: 'Lead não encontrado.' }, { status: 404 });
    }

    return NextResponse.json({ success: true, lead: updatedLead });
  } catch (err: any) {
    console.error('[Marketing Leads PATCH] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao atualizar lead.' },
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
    const id = searchParams.get('id');

    if (id) {
      await MarketingLead.findByIdAndDelete(id);
      return NextResponse.json({ success: true, deleted: 1 });
    }

    const body = await req.json().catch(() => ({}));
    if (Array.isArray(body.ids) && body.ids.length > 0) {
      const res = await MarketingLead.deleteMany({ _id: { $in: body.ids } });
      return NextResponse.json({ success: true, deleted: res.deletedCount || 0 });
    }

    return NextResponse.json({ success: false, error: 'Informe o ID ou lista de IDs a remover.' }, { status: 400 });
  } catch (err: any) {
    console.error('[Marketing Leads DELETE] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao remover lead.' },
      { status: 500 }
    );
  }
}
