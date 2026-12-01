import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { requireAuth, isAdminRole } from '@/lib/serverAuth';
import { rateLimit, getRateLimitIdentifier } from '@/lib/rateLimiter';
import { extractRegistrableDomain } from '@/lib/domainTools/validators';
import { DomainMonitor } from '@/models/DomainMonitor';
import { runDomainMonitorCheck } from '@/lib/domainTools/domainMonitorRunner';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    await connectDB();
    const filter = isAdminRole(auth.user.role) ? {} : { ownerEmail: auth.user.email };
    const monitors = await DomainMonitor.find(filter).sort({ updatedAt: -1 }).limit(100).lean();
    return NextResponse.json({ success: true, monitors });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao carregar monitores de domínio.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const rl = rateLimit(getRateLimitIdentifier(auth.user.email, 'domain_monitors'), 20, 60_000);
  if (!rl.success) {
    return NextResponse.json({ success: false, error: 'Muitas operações em monitores. Aguarde um instante.' }, { status: 429 });
  }

  try {
    await connectDB();
    const body = await req.json();

    if (body?.action === 'check_now' && body?.monitorId) {
      const monitor = await DomainMonitor.findById(body.monitorId);
      if (!monitor) {
        return NextResponse.json({ success: false, error: 'Monitor não encontrado.' }, { status: 404 });
      }
      if (!isAdminRole(auth.user.role) && monitor.ownerEmail !== auth.user.email) {
        return NextResponse.json({ success: false, error: 'Sem permissão para verificar este monitor.' }, { status: 403 });
      }
      const entry = await runDomainMonitorCheck(monitor);
      return NextResponse.json({ success: true, monitor, latestCheck: entry });
    }

    const domain = extractRegistrableDomain(String(body?.domain || ''));
    const checkIntervalMinutes = Math.min(1440, Math.max(15, Number(body?.checkIntervalMinutes || 60)));
    const alertOnSslExpiringDays = Math.min(60, Math.max(1, Number(body?.alertOnSslExpiringDays || 14)));
    const alertEmail = body?.alertEmail ? String(body.alertEmail).trim().toLowerCase() : auth.user.email;

    const existing = await DomainMonitor.findOne({ domain, ownerEmail: auth.user.email });
    if (existing) {
      existing.checkIntervalMinutes = checkIntervalMinutes;
      existing.alertOnSslExpiringDays = alertOnSslExpiringDays;
      existing.alertEmail = alertEmail;
      existing.alertOnHttpDown = body?.alertOnHttpDown !== false;
      existing.alertOnDnsChange = body?.alertOnDnsChange !== false;
      existing.isActive = body?.isActive !== false;
      await existing.save();
      const latestCheck = await runDomainMonitorCheck(existing);
      return NextResponse.json({ success: true, monitor: existing, latestCheck });
    }

    const monitor = await DomainMonitor.create({
      domain,
      ownerEmail: auth.user.email,
      isActive: true,
      checkIntervalMinutes,
      alertEmail,
      alertOnHttpDown: body?.alertOnHttpDown !== false,
      alertOnSslExpiringDays,
      alertOnDnsChange: body?.alertOnDnsChange !== false,
      cooldownMinutes: 120,
      lastStatus: 'pending',
    });

    const latestCheck = await runDomainMonitorCheck(monitor);
    return NextResponse.json({ success: true, monitor, latestCheck }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao configurar monitorização.' },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) {
    return NextResponse.json({ success: false, error: 'Parâmetro id é obrigatório.' }, { status: 400 });
  }

  try {
    await connectDB();
    const monitor = await DomainMonitor.findById(id);
    if (!monitor) {
      return NextResponse.json({ success: false, error: 'Monitor não encontrado.' }, { status: 404 });
    }
    if (!isAdminRole(auth.user.role) && monitor.ownerEmail !== auth.user.email) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 });
    }
    await monitor.deleteOne();
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao eliminar monitor.' },
      { status: 500 }
    );
  }
}
