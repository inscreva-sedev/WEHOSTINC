import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import DomainTransferModel, { DomainTransferStatus } from '@/lib/models/DomainTransfer';
import { isAdminRole, requireAuth } from '@/lib/serverAuth';
import { encryptPassword } from '@/lib/encryption';
import AdminNotification from '@/lib/models/AdminNotification';

const ACTIVE_STATUSES: DomainTransferStatus[] = ['requested', 'in_review', 'pending_auth', 'submitted'];

const DOMAIN_REGEX = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/i;

function sanitizeDomain(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '');
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    await connectDB();
    const isAdmin = isAdminRole(auth.user.role);
    const { searchParams } = new URL(req.url);
    const wantAll = isAdmin && searchParams.get('all') === '1';
    const statusFilter = searchParams.get('status');

    const query: any = {};
    if (!wantAll) query.customerEmail = auth.user.email.toLowerCase().trim();
    if (statusFilter && statusFilter !== 'all') query.status = statusFilter;

    const transfers = await DomainTransferModel.find(query)
      .sort({ createdAt: -1 })
      .limit(wantAll ? 500 : 100)
      .lean();

    // Nunca expor o auth code (mesmo cifrado) fora do admin
    const safe = transfers.map((t: any) => {
      const { authCodeEncrypted, ...rest } = t;
      return isAdmin ? { ...rest, hasAuthCode: !!authCodeEncrypted } : rest;
    });

    return NextResponse.json({ success: true, transfers: safe });
  } catch (error) {
    console.error('[DomainTransfers GET] Erro:', error);
    return NextResponse.json({ error: 'Erro ao listar transferências' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const domain = sanitizeDomain(body.domain || '');
    const currentRegistrar = String(body.currentRegistrar || '').trim().slice(0, 120) || undefined;
    const years = Math.min(Math.max(parseInt(String(body.years || '1'), 10) || 1, 1), 10);
    const authCode = String(body.authCode || '').trim().slice(0, 200) || undefined;

    if (!domain || !DOMAIN_REGEX.test(domain)) {
      return NextResponse.json({ error: 'Domínio inválido.' }, { status: 400 });
    }

    await connectDB();

    // Evitar pedidos duplicados ativos para o mesmo domínio
    const existing = await DomainTransferModel.findOne({
      domain,
      status: { $in: ACTIVE_STATUSES },
    }).lean();
    if (existing) {
      const isOwner = String(existing.customerEmail).toLowerCase() === auth.user.email.toLowerCase();
      return NextResponse.json(
        {
          error: isOwner
            ? 'Já existe um pedido de transferência ativo para este domínio.'
            : 'Este domínio já tem um pedido de transferência em curso.',
        },
        { status: 409 }
      );
    }

    const now = new Date().toISOString();
    const id = `TRF-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const tld = domain.includes('.') ? '.' + domain.split('.').slice(-2).join('.') : undefined;

    const transfer = await DomainTransferModel.create({
      id,
      domain,
      tld,
      years,
      currentRegistrar,
      customerEmail: auth.user.email.toLowerCase().trim(),
      customerName: auth.user.name || undefined,
      customerPhone: String(body.customerPhone || '').trim().slice(0, 30) || undefined,
      authCodeEncrypted: authCode ? encryptPassword(authCode) : undefined,
      status: 'requested',
      timeline: [{ status: 'requested', note: 'Pedido de transferência criado pelo cliente.', at: now, by: auth.user.email }],
    });

    // Notificar administradores
    try {
      await AdminNotification.create({
        title: `🔄 Novo pedido de transferência: ${domain}`,
        message: `${auth.user.name || auth.user.email} solicitou transferência de ${domain} (${years} ano(s))${currentRegistrar ? ` de ${currentRegistrar}` : ''}.`,
        type: 'system',
        read: false,
        link: '/admin/domain-transfers',
        metadata: { transferId: id, domain, customerEmail: auth.user.email },
      });
    } catch {}

    return NextResponse.json({ success: true, transfer: { ...transfer.toObject(), authCodeEncrypted: undefined } }, { status: 201 });
  } catch (error) {
    console.error('[DomainTransfers POST] Erro:', error);
    return NextResponse.json({ error: 'Erro ao criar pedido de transferência' }, { status: 500 });
  }
}
