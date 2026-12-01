import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { requireCronSecret } from '@/lib/serverAuth';
import { DomainMonitor } from '@/models/DomainMonitor';
import { runDomainMonitorCheck } from '@/lib/domainTools/domainMonitorRunner';

export async function GET(req: NextRequest) {
  const authError = requireCronSecret(req);
  if (authError) return authError;

  try {
    await connectDB();
    const now = Date.now();
    const monitors = await DomainMonitor.find({ isActive: true }).limit(50);

    const results: Array<{ domain: string; status: string; alerts: number }> = [];

    for (const mon of monitors) {
      const intervalMs = (mon.checkIntervalMinutes || 60) * 60 * 1000;
      const due = !mon.lastCheckedAt || now - new Date(mon.lastCheckedAt).getTime() >= intervalMs;
      if (!due) continue;

      const entry = await runDomainMonitorCheck(mon);
      results.push({
        domain: mon.domain,
        status: mon.lastStatus,
        alerts: entry.alertsTriggered.length,
      });
    }

    return NextResponse.json({
      success: true,
      checkedCount: results.length,
      results,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[Cron DomainMonitors] Erro:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Erro no cron de monitores' }, { status: 500 });
  }
}
