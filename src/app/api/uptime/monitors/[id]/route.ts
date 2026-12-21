import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import UptimeMonitor from '@/lib/models/UptimeMonitor';
import { isAdminRole, requireAuth } from '@/lib/serverAuth';
import { assertSafePublicHostname } from '@/lib/ssrfGuard';

// PUT - Atualizar monitor
export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;
  try {
    const userId = auth.user.id;

    const body = await request.json();
    const { url, name, isActive, checkInterval, alertsEnabled, alertCooldown } = body;

    await connectDB();

    const filter = isAdminRole(auth.user.role)
      ? { _id: params.id }
      : { _id: params.id, userId };
    const monitor = await UptimeMonitor.findOne(filter);

    if (!monitor) {
      return NextResponse.json({ error: 'Monitor not found' }, { status: 404 });
    }

    // Atualizar campos
    if (url !== undefined) {
      try {
        const parsedUrl = new URL(url);
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
          return NextResponse.json({ error: 'Only http/https URLs are allowed' }, { status: 400 });
        }
        await assertSafePublicHostname(parsedUrl.hostname);
        monitor.url = url;
      } catch (e: any) {
        return NextResponse.json({ error: e?.message || 'Invalid or disallowed URL' }, { status: 400 });
      }
    }

    if (name !== undefined) monitor.name = name;
    if (isActive !== undefined) monitor.isActive = isActive;
    if (checkInterval !== undefined) monitor.checkInterval = checkInterval;
    if (alertsEnabled !== undefined) monitor.alertsEnabled = alertsEnabled;
    if (alertCooldown !== undefined) monitor.alertCooldown = alertCooldown;

    await monitor.save();

    return NextResponse.json({
      success: true,
      monitor: {
        id: monitor._id,
        url: monitor.url,
        name: monitor.name,
        isActive: monitor.isActive,
        checkInterval: monitor.checkInterval,
        alertsEnabled: monitor.alertsEnabled,
        alertCooldown: monitor.alertCooldown,
        currentStatus: monitor.currentStatus,
        uptimePercentage: monitor.uptimePercentage,
      }
    });

  } catch (error) {
    console.error('[Uptime Monitor PUT] Error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE - Deletar monitor
export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;
  try {
    const userId = auth.user.id;

    await connectDB();

    const filter = isAdminRole(auth.user.role)
      ? { _id: params.id }
      : { _id: params.id, userId };
    const monitor = await UptimeMonitor.findOneAndDelete(filter);

    if (!monitor) {
      return NextResponse.json({ error: 'Monitor not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, message: 'Monitor deleted successfully' });

  } catch (error) {
    console.error('[Uptime Monitor DELETE] Error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
