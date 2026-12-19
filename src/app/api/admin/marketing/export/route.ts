import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import MarketingLead from '@/lib/models/MarketingLead';

const STATUS_PT: Record<string, string> = {
  aguarda_validacao: 'Aguarda validação',
  validado: 'Validado',
  contactado: 'Contactado',
  respondeu: 'Respondeu',
  convertido: 'Convertido',
  opt_out: 'Opt-out',
};

const PRIORITY_PT: Record<string, string> = {
  alta: 'Alta',
  media: 'Média',
  baixa: 'Baixa',
};

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (str.includes(';') || str.includes('"') || str.includes(',')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    await connectDB();

    const { searchParams } = new URL(req.url);
    const scope = searchParams.get('scope') || 'responses';
    const status = searchParams.get('status');
    const priority = searchParams.get('priority');
    const sector = searchParams.get('sector');
    const onlyGmail = searchParams.get('onlyGmail') === 'true';

    const query: Record<string, any> = {};

    if (scope === 'responses') {
      query.status = { $in: ['respondeu', 'convertido'] };
    } else if (status && status !== 'all') {
      query.status = status;
    }

    if (priority && priority !== 'all') {
      query.priority = priority;
    }
    if (sector && sector !== 'all') {
      query.sector = sector;
    }
    if (onlyGmail) {
      query.emailProvider = 'gmail';
    }

    const leads = await MarketingLead.find(query).sort({ updatedAt: -1 }).lean();

    const headers = [
      'Empresa',
      'E-mail Atual',
      'Provedor',
      'Sector',
      'Prioridade',
      'Estado',
      'Domínio Sugerido',
      'E-mail Corporativo Sugerido',
      'Envios Realizados',
      'Último Contacto',
      'Observações / Resposta',
      'Etiquetas',
    ];

    const rows = (leads as any[]).map((lead) => [
      escapeCsvCell(lead.companyName),
      escapeCsvCell(lead.email),
      escapeCsvCell(lead.emailProvider),
      escapeCsvCell(lead.sector),
      escapeCsvCell(PRIORITY_PT[lead.priority] || lead.priority),
      escapeCsvCell(STATUS_PT[lead.status] || lead.status),
      escapeCsvCell(lead.suggestedDomain),
      escapeCsvCell(lead.suggestedEmail),
      escapeCsvCell(lead.contactCount || 0),
      escapeCsvCell(lead.lastContactedAt ? new Date(lead.lastContactedAt).toLocaleString('pt-PT') : ''),
      escapeCsvCell(lead.notes || ''),
      escapeCsvCell((lead.tags || []).join(', ')),
    ]);

    // UTF-8 BOM + separador ';' para abrir perfeitamente no Excel em português
    const csvContent =
      '\uFEFF' +
      [headers.map(escapeCsvCell).join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');

    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename =
      scope === 'responses'
        ? `relatorio-respostas-prospeccao-${dateStamp}.csv`
        : `base-prospeccao-wehosthere-${dateStamp}.csv`;

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (err: any) {
    console.error('[Marketing Export GET] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao gerar relatório CSV.' },
      { status: 500 }
    );
  }
}
