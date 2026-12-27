import { connectDB } from '@/lib/mongodb';
import AnalyticsVisitModel from '@/lib/models/AnalyticsVisit';
import AnalyticsMilestoneModel from '@/lib/models/AnalyticsMilestone';
import AdminNotification from '@/lib/models/AdminNotification';
import { sendAnalyticsMilestoneEmail, sendEmail } from '@/lib/sendgrid';
import { sendPushToAdmins } from '@/lib/pushService';
import UserPresenceModel from '@/lib/models/UserPresence';

let isChecking = false;
let isCheckingPeak = false;

/**
 * Verifica se os marcos de visualizações (+100) ou visitantes únicos (+10) foram alcançados.
 * Se sim, envia e-mail comemorativo ao administrador e cria notificação no painel.
 */
export async function checkAndNotifyMilestones(): Promise<{
  triggeredViews?: number;
  triggeredUnique?: number;
}> {
  // Evitar execuções sobrepostas simultâneas
  if (isChecking) return {};
  isChecking = true;

  try {
    await connectDB();

    const [totalViews, distinctSessions] = await Promise.all([
      AnalyticsVisitModel.countDocuments(),
      AnalyticsVisitModel.distinct('sessionId')
    ]);

    const uniqueVisitors = Array.isArray(distinctSessions) ? distinctSessions.length : 0;
    const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL || 'info@wehosthere.com';

    let triggeredViews: number | undefined;
    let triggeredUnique: number | undefined;

    // Helper para obter top 4 páginas
    const getTopPages = async () => {
      try {
        const recentVisits = await AnalyticsVisitModel.find().sort({ timestamp: -1 }).limit(1000).lean();
        const counts = recentVisits.reduce((acc: Record<string, number>, v: any) => {
          if (v.page) acc[v.page] = (acc[v.page] || 0) + 1;
          return acc;
        }, {});
        return Object.entries(counts)
          .sort(([, a], [, b]) => (b as number) - (a as number))
          .slice(0, 4)
          .map(([page, count]) => ({ page, count: count as number }));
      } catch {
        return [];
      }
    };

    // ── 1. MARCO DE VISUALIZAÇÕES (+100) ──
    const viewsStep = 100;
    let viewsRecord = await AnalyticsMilestoneModel.findOne({ key: 'page_views' });

    if (!viewsRecord) {
      // Primeira inicialização: fixa a base no múltiplo de 100 mais próximo
      const baseMilestone = Math.floor(totalViews / viewsStep) * viewsStep;
      viewsRecord = await AnalyticsMilestoneModel.create({
        key: 'page_views',
        lastMilestone: baseMilestone,
        step: viewsStep,
        lastNotifiedAt: new Date(),
        history: [{
          milestone: baseMilestone,
          reachedAt: new Date(),
          notifiedTo: 'initial_setup'
        }]
      });
      console.log(`[AnalyticsMilestone] Base de visualizações inicializada em: ${baseMilestone} vistas.`);
    } else {
      const targetViewsMilestone = Math.floor(totalViews / viewsStep) * viewsStep;

      if (targetViewsMilestone > viewsRecord.lastMilestone) {
        // Atualização atómica condicional para prevenir duplicações de e-mail em concorrência
        const updated = await AnalyticsMilestoneModel.findOneAndUpdate(
          { key: 'page_views', lastMilestone: { $lt: targetViewsMilestone } },
          {
            $set: { lastMilestone: targetViewsMilestone, lastNotifiedAt: new Date() },
            $push: {
              history: {
                milestone: targetViewsMilestone,
                reachedAt: new Date(),
                notifiedTo: adminEmail
              }
            }
          },
          { new: true }
        );

        if (updated) {
          triggeredViews = targetViewsMilestone;
          const topPages = await getTopPages();

          console.log(`[AnalyticsMilestone] 🚀 Novo marco de visualizações alcançado: ${targetViewsMilestone}! Enviando e-mail...`);

          // 1. Enviar E-mail
          await sendAnalyticsMilestoneEmail({
            type: 'page_views',
            milestone: targetViewsMilestone,
            totalPageViews: totalViews,
            totalUniqueVisitors: uniqueVisitors,
            topPages
          }).catch(err => console.error('[AnalyticsMilestone] Erro ao enviar e-mail de views:', err));

          // 2. Criar Notificação no Painel de Administração
          await AdminNotification.create({
            title: `🎯 Novo Marco: ${targetViewsMilestone.toLocaleString('pt-MZ')} Visualizações!`,
            message: `O seu site ultrapassou a marca de ${targetViewsMilestone.toLocaleString('pt-MZ')} páginas vistas (+100 visualizações). Total atual: ${totalViews.toLocaleString('pt-MZ')} vistas.`,
            type: 'system',
            link: '/admin',
            userEmail: adminEmail,
            metadata: { milestone: targetViewsMilestone, type: 'page_views', totalViews, uniqueVisitors }
          }).catch(err => console.error('[AnalyticsMilestone] Erro ao criar notificação no painel:', err));
        }
      }
    }

    // ── 2. MARCO DE VISITANTES ÚNICOS (+10) ──
    const uniqueStep = 100;
    let uniqueRecord = await AnalyticsMilestoneModel.findOne({ key: 'unique_visitors' });

    if (!uniqueRecord) {
      // Primeira inicialização: fixa a base no múltiplo de 10 mais próximo
      const baseMilestone = Math.floor(uniqueVisitors / uniqueStep) * uniqueStep;
      uniqueRecord = await AnalyticsMilestoneModel.create({
        key: 'unique_visitors',
        lastMilestone: baseMilestone,
        step: uniqueStep,
        lastNotifiedAt: new Date(),
        history: [{
          milestone: baseMilestone,
          reachedAt: new Date(),
          notifiedTo: 'initial_setup'
        }]
      });
      console.log(`[AnalyticsMilestone] Base de visitantes únicos inicializada em: ${baseMilestone} pessoas.`);
    } else {
      const targetUniqueMilestone = Math.floor(uniqueVisitors / uniqueStep) * uniqueStep;

      if (targetUniqueMilestone > uniqueRecord.lastMilestone) {
        // Atualização atómica condicional
        const updated = await AnalyticsMilestoneModel.findOneAndUpdate(
          { key: 'unique_visitors', lastMilestone: { $lt: targetUniqueMilestone } },
          {
            $set: { lastMilestone: targetUniqueMilestone, lastNotifiedAt: new Date() },
            $push: {
              history: {
                milestone: targetUniqueMilestone,
                reachedAt: new Date(),
                notifiedTo: adminEmail
              }
            }
          },
          { new: true }
        );

        if (updated) {
          triggeredUnique = targetUniqueMilestone;
          const topPages = await getTopPages();

          console.log(`[AnalyticsMilestone] 👥 Novo marco de visitantes únicos alcançado: ${targetUniqueMilestone}! Enviando e-mail...`);

          // 1. Enviar E-mail
          await sendAnalyticsMilestoneEmail({
            type: 'unique_visitors',
            milestone: targetUniqueMilestone,
            totalPageViews: totalViews,
            totalUniqueVisitors: uniqueVisitors,
            topPages
          }).catch(err => console.error('[AnalyticsMilestone] Erro ao enviar e-mail de visitantes únicos:', err));

          // 2. Criar Notificação no Painel de Administração
          await AdminNotification.create({
            title: `👥 Novo Marco: ${targetUniqueMilestone.toLocaleString('pt-MZ')} Visitantes Únicos!`,
            message: `O seu site recebeu +100 novos visitantes únicos, atingindo o marco de ${targetUniqueMilestone.toLocaleString('pt-MZ')} pessoas/sessões distintas!`,
            type: 'system',
            link: '/admin',
            userEmail: adminEmail,
            metadata: { milestone: targetUniqueMilestone, type: 'unique_visitors', totalViews, uniqueVisitors }
          }).catch(err => console.error('[AnalyticsMilestone] Erro ao criar notificação no painel:', err));
        }
      }
    }

    return { triggeredViews, triggeredUnique };
  } catch (err) {
    console.error('[AnalyticsMilestone] Erro ao verificar marcos de analytics:', err);
    return {};
  } finally {
    isChecking = false;
  }
}

/**
 * Verifica se o número atual de utilizadores ativos em simultâneo (últimos 5 min)
 * bateu o recorde histórico da plataforma. Se sim, notifica o admin via:
 * Painel Admin + Push Notification + E-mail.
 */
export async function checkAndNotifyActiveUsersPeak(
  providedActiveCount?: number
): Promise<{
  triggeredPeak?: number;
  previousPeak?: number;
}> {
  if (isCheckingPeak) return {};
  isCheckingPeak = true;

  try {
    await connectDB();

    let activeCount = typeof providedActiveCount === 'number' ? providedActiveCount : 0;
    if (typeof providedActiveCount !== 'number') {
      const cutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      const [activePresence, recentVisits] = await Promise.all([
        UserPresenceModel.find({ lastSeen: { $gte: cutoff } })
          .select('userEmail sessionId')
          .lean(),
        AnalyticsVisitModel.find({ timestamp: { $gte: cutoff } })
          .select('userEmail sessionId')
          .lean(),
      ]);

      const activeKeys = new Set<string>();
      for (const p of activePresence as any[]) {
        const key = (p.userEmail || p.sessionId || '').toLowerCase().trim();
        if (key) activeKeys.add(key);
      }
      for (const v of recentVisits as any[]) {
        const rawEmail = (v.userEmail || '').toLowerCase().trim();
        const key = rawEmail || `visitante_${(v.sessionId || 'anon').slice(-8)}@guest.local`;
        if (key) activeKeys.add(key);
      }
      activeCount = activeKeys.size;
    }

    if (activeCount <= 0) {
      return {};
    }

    const adminEmail =
      process.env.ADMIN_NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL || 'info@wehosthere.com';
    const peakRecord = await AnalyticsMilestoneModel.findOne({ key: 'active_users_peak' });

    if (!peakRecord) {
      await AnalyticsMilestoneModel.create({
        key: 'active_users_peak',
        lastMilestone: activeCount,
        step: 1,
        lastNotifiedAt: new Date(),
        history: [
          {
            milestone: activeCount,
            reachedAt: new Date(),
            notifiedTo: 'initial_setup',
          },
        ],
      });
      console.log(`[AnalyticsMilestone] Pico inicial de utilizadores ativos registado: ${activeCount}`);
      return {};
    }

    if (activeCount <= peakRecord.lastMilestone) {
      return {};
    }

    // Atualização atómica condicional: só quem vencer a corrida notifica este pico
    const previousDoc = await AnalyticsMilestoneModel.findOneAndUpdate(
      { key: 'active_users_peak', lastMilestone: { $lt: activeCount } },
      {
        $set: { lastMilestone: activeCount, lastNotifiedAt: new Date() },
        $push: {
          history: {
            milestone: activeCount,
            reachedAt: new Date(),
            notifiedTo: adminEmail,
          },
        },
      },
      { new: false }
    );

    if (!previousDoc) {
      return {};
    }

    const previousPeak = previousDoc.lastMilestone;
    const nowFormatted = new Date().toLocaleString('pt-MZ', {
      timeZone: 'Africa/Maputo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    console.log(
      `[AnalyticsMilestone] 🔥 Novo pico de utilizadores ativos: ${activeCount} (anterior: ${previousPeak})`
    );

    await Promise.allSettled([
      AdminNotification.create({
        title: `Novo Pico: ${activeCount} utilizadores ativos!`,
        message: `A plataforma atingiu um novo recorde de ${activeCount} utilizadores online em simultâneo (recorde anterior: ${previousPeak}).`,
        type: 'system',
        link: '/admin',
        userEmail: adminEmail,
        metadata: {
          type: 'active_users_peak',
          milestone: activeCount,
          previousPeak,
        },
      }),
      sendPushToAdmins({
        title: `Novo Pico: ${activeCount} utilizadores online!`,
        message: `Recorde anterior era ${previousPeak}. A plataforma continua a crescer!`,
        url: '/admin',
        tag: 'active-users-peak',
      }),
      sendEmail({
        to: adminEmail,
        subject: `Novo Pico na WEHOSTHERE: ${activeCount} utilizadores online agora!`,
        text: `Novo recorde de utilizadores ativos na WEHOSTHERE!\n\nUtilizadores ativos em simultâneo: ${activeCount}\nRecorde anterior: ${previousPeak}\nData/Hora (Maputo): ${nowFormatted}\n\nAcompanhe em tempo real: https://www.wehosthere.com/admin`,
        html: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;color:#0f172a;">
          <h2 style="margin:0 0 12px;color:#059669;">Novo Pico de Utilizadores Ativos!</h2>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.6;">A plataforma <strong>WEHOSTHERE</strong> atingiu um novo recorde de utilizadores online em simultâneo.</p>
          <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:16px;margin-bottom:16px;">
            <div style="font-size:13px;color:#166534;">Utilizadores online agora</div>
            <div style="font-size:32px;font-weight:800;color:#15803d;">${activeCount}</div>
            <div style="font-size:12px;color:#166534;margin-top:4px;">Recorde anterior: <strong>${previousPeak}</strong> • ${nowFormatted} (Maputo)</div>
          </div>
          <a href="https://www.wehosthere.com/admin" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:10px;font-size:14px;">Ver Painel Admin</a>
        </div>`,
      }),
    ]);

    return { triggeredPeak: activeCount, previousPeak };
  } catch (err) {
    console.error('[AnalyticsMilestone] Erro ao verificar pico de utilizadores ativos:', err);
    return {};
  } finally {
    isCheckingPeak = false;
  }
}
