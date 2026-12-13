import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import DomainTransferModel, { DomainTransferStatus } from '@/lib/models/DomainTransfer';
import { isAdminRole, requireAuth } from '@/lib/serverAuth';
import { decryptPassword } from '@/lib/encryption';
import { sendEmail } from '@/lib/sendgrid';

const VALID_STATUSES: DomainTransferStatus[] = [
  'requested', 'in_review', 'pending_auth', 'submitted', 'completed', 'failed', 'cancelled',
];

const STATUS_LABELS: Record<string, string> = {
  requested: 'Pedido recebido',
  in_review: 'Em análise',
  pending_auth: 'A aguardar código de autorização',
  submitted: 'Submetida ao registador',
  completed: 'Concluída',
  failed: 'Falhou',
  cancelled: 'Cancelada',
};

async function findTransfer(id: string) {
  const or: any[] = [{ id }];
  if (/^[a-f0-9]{24}$/i.test(id)) or.push({ _id: id });
  return DomainTransferModel.findOne({ $or: or });
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    await connectDB();
    const transfer = await findTransfer(params.id);
    if (!transfer) {
      return NextResponse.json({ error: 'Transferência não encontrada' }, { status: 404 });
    }

    const isAdmin = isAdminRole(auth.user.role);
    const isOwner = transfer.customerEmail === auth.user.email.toLowerCase();
    if (!isAdmin && !isOwner) {
      return NextResponse.json({ error: 'Sem permissão' }, { status: 403 });
    }

    const obj: any = transfer.toObject();
    if (isAdmin && obj.authCodeEncrypted) {
      obj.authCode = decryptPassword(obj.authCodeEncrypted);
    }
    delete obj.authCodeEncrypted;

    return NextResponse.json({ success: true, transfer: obj });
  } catch (error) {
    console.error('[DomainTransfer GET] Erro:', error);
    return NextResponse.json({ error: 'Erro ao carregar transferência' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const action = String(body.action || '');
    await connectDB();

    const transfer = await findTransfer(params.id);
    if (!transfer) {
      return NextResponse.json({ error: 'Transferência não encontrada' }, { status: 404 });
    }

    const isAdmin = isAdminRole(auth.user.role);
    const isOwner = transfer.customerEmail === auth.user.email.toLowerCase();
    if (!isAdmin && !isOwner) {
      return NextResponse.json({ error: 'Sem permissão' }, { status: 403 });
    }

    const now = new Date().toISOString();

    // ---- Ação do cliente: cancelar pedido ----
    if (action === 'cancel') {
      if (isAdmin) {
        return NextResponse.json({ error: 'Admins devem usar update_status.' }, { status: 400 });
      }
      if (!['requested', 'in_review'].includes(transfer.status)) {
        return NextResponse.json(
          { error: 'Só é possível cancelar pedidos ainda não submetidos ao registador.' },
          { status: 400 }
        );
      }
      transfer.status = 'cancelled';
      transfer.timeline.push({ status: 'cancelled', note: 'Cancelado pelo cliente.', at: now, by: auth.user.email });
      transfer.updatedAt = now;
      await transfer.save();
      return NextResponse.json({ success: true, transfer: transfer.toObject() });
    }

    // ---- Ação do admin: atualizar estado / notas ----
    if (action === 'update_status') {
      if (!isAdmin) {
        return NextResponse.json({ error: 'Apenas administradores podem alterar o estado.' }, { status: 403 });
      }
      const newStatus = String(body.status || '') as DomainTransferStatus;
      if (!VALID_STATUSES.includes(newStatus)) {
        return NextResponse.json({ error: 'Estado inválido.' }, { status: 400 });
      }
      const note = String(body.note || '').trim().slice(0, 1000) || undefined;

      transfer.status = newStatus;
      transfer.timeline.push({
        status: newStatus,
        note: note || `Estado alterado para ${STATUS_LABELS[newStatus] || newStatus}.`,
        at: now,
        by: auth.user.email,
      });
      if (body.adminNotes !== undefined) {
        transfer.adminNotes = String(body.adminNotes).slice(0, 4000);
      }
      if (newStatus === 'completed' || newStatus === 'failed' || newStatus === 'cancelled') {
        transfer.completedAt = now;
      }
      transfer.updatedAt = now;
      await transfer.save();

      // Notificar o cliente sobre mudança de estado relevante
      if (['pending_auth', 'submitted', 'completed', 'failed'].includes(newStatus) && transfer.customerEmail) {
        const label = STATUS_LABELS[newStatus] || newStatus;
        sendEmail({
          to: transfer.customerEmail,
          subject: `Transferência de domínio ${transfer.domain} - ${label} | WEHOSTHERE`,
          text: `Olá ${transfer.customerName || 'Cliente'},\n\nO estado da transferência do domínio ${transfer.domain} foi atualizado para: ${label}.${note ? `\n\nNota: ${note}` : ''}\n\nAcompanhe o processo no seu painel de cliente.\n\nEquipa WEHOSTHERE`,
        }).catch(() => {});
      }

      return NextResponse.json({ success: true, transfer: transfer.toObject() });
    }

    return NextResponse.json({ error: 'Ação não suportada.' }, { status: 400 });
  } catch (error) {
    console.error('[DomainTransfer PATCH] Erro:', error);
    return NextResponse.json({ error: 'Erro ao atualizar transferência' }, { status: 500 });
  }
}
