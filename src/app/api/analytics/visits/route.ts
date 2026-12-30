import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import AnalyticsVisitModel from '@/lib/models/AnalyticsVisit';
import UserPresenceModel from '@/lib/models/UserPresence';
import { checkAndNotifyMilestones } from '@/lib/analyticsMilestones';
import AnalyticsMilestoneModel from '@/lib/models/AnalyticsMilestone';
import { detectCountryFromRequest, extractClientIp, normalizeCountryCode } from '@/lib/geoDetect';

let FALLBACK_VISITS: any[] = [];

interface CountryStatItem {
  country: string;
  views: number;
  uniqueVisitors: number;
  percentage: number;
  lastVisit: string;
}

function buildCountryStatsFromList(visits: any[], totalViews: number): CountryStatItem[] {
  const map = new Map<string, { views: number; sessions: Set<string>; lastVisit: string }>();
  for (const v of visits) {
    const code = normalizeCountryCode(v.country);
    const entry = map.get(code) || { views: 0, sessions: new Set<string>(), lastVisit: '' };
    entry.views += 1;
    if (v.sessionId) entry.sessions.add(v.sessionId);
    if (v.timestamp && v.timestamp > entry.lastVisit) entry.lastVisit = v.timestamp;
    map.set(code, entry);
  }
  const denom = totalViews > 0 ? totalViews : 1;
  return Array.from(map.entries())
    .map(([country, data]) => ({
      country,
      views: data.views,
      uniqueVisitors: data.sessions.size,
      percentage: Math.round((data.views / denom) * 1000) / 10,
      lastVisit: data.lastVisit,
    }))
    .sort((a, b) => b.views - a.views || b.uniqueVisitors - a.uniqueVisitors);
}

function buildCountryTimelineFromRows(
  rows: Array<{ date: string; country: string; views: number }>,
  topCountries: string[]
): Array<Record<string, string | number>> {
  const topSet = new Set(topCountries);
  const byDate = new Map<string, Record<string, string | number>>();

  for (const row of rows) {
    if (!row.date) continue;
    const code = normalizeCountryCode(row.country);
    const key = topSet.has(code) ? code : 'OUTROS';
    let entry = byDate.get(row.date);
    if (!entry) {
      entry = { date: row.date };
      for (const c of topCountries) entry[c] = 0;
      entry['OUTROS'] = 0;
      byDate.set(row.date, entry);
    }
    entry[key] = (Number(entry[key]) || 0) + row.views;
  }

  return Array.from(byDate.values()).sort((a, b) =>
    String(a.date).localeCompare(String(b.date))
  );
}

async function tryMongo() {
  try { await connectDB(); return true; }
  catch { return false; }
}

// GET /api/analytics/visits - para o admin ver estatísticas
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const period = searchParams.get('period') || 'month'; // today | week | month | all

  try {
    if (await tryMongo()) {
      const now = new Date();
      let since: Date | null = null;

      if (period === 'today') {
        since = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      } else if (period === 'week') {
        since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      } else if (period === 'month') {
        since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      }
      // If period === 'all', since is null (fetch all history from MongoDB)

      const query = since ? { timestamp: { $gte: since.toISOString() } } : {};
      
      // Contagem exata total no MongoDB Atlas + agregações por sessão, página, país e tendência diária
      const [totalCount, uniqueSessionsAgg, topPagesAgg, countryAgg, timelineAgg, visits] = await Promise.all([
        AnalyticsVisitModel.countDocuments(query),
        AnalyticsVisitModel.aggregate([
          { $match: query },
          { $group: { _id: '$sessionId' } },
          { $count: 'count' },
        ]),
        AnalyticsVisitModel.aggregate([
          { $match: query },
          { $group: { _id: '$page', count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 5 },
        ]),
        AnalyticsVisitModel.aggregate([
          { $match: query },
          {
            $group: {
              _id: { $toUpper: { $ifNull: ['$country', 'XX'] } },
              views: { $sum: 1 },
              sessions: { $addToSet: '$sessionId' },
              lastVisit: { $max: '$timestamp' },
            },
          },
          {
            $project: {
              _id: 0,
              country: '$_id',
              views: 1,
              uniqueVisitors: { $size: '$sessions' },
              lastVisit: 1,
            },
          },
          { $sort: { views: -1, uniqueVisitors: -1 } },
        ]),
        AnalyticsVisitModel.aggregate([
          { $match: query },
          {
            $group: {
              _id: {
                date: { $substrBytes: [{ $ifNull: ['$timestamp', ''] }, 0, 10] },
                country: { $toUpper: { $ifNull: ['$country', 'XX'] } },
              },
              views: { $sum: 1 },
            },
          },
          {
            $project: {
              _id: 0,
              date: '$_id.date',
              country: '$_id.country',
              views: 1,
            },
          },
          { $sort: { date: 1 } },
        ]),
        AnalyticsVisitModel.find(query).sort({ timestamp: -1 }).limit(100).lean(),
      ]);

      const uniqueSessions = uniqueSessionsAgg[0]?.count || 0;
      const denom = totalCount > 0 ? totalCount : 1;

      // Normalizar e mesclar eventuais códigos legados
      const mergedCountries = new Map<string, CountryStatItem>();
      for (const row of countryAgg as Array<{ country: string; views: number; uniqueVisitors: number; lastVisit: string }>) {
        const code = normalizeCountryCode(row.country);
        const existing = mergedCountries.get(code);
        if (existing) {
          existing.views += row.views;
          existing.uniqueVisitors += row.uniqueVisitors;
          if (row.lastVisit > existing.lastVisit) existing.lastVisit = row.lastVisit;
        } else {
          mergedCountries.set(code, {
            country: code,
            views: row.views,
            uniqueVisitors: row.uniqueVisitors,
            percentage: 0,
            lastVisit: row.lastVisit || '',
          });
        }
      }

      const countryStats = Array.from(mergedCountries.values())
        .map((c) => ({
          ...c,
          percentage: Math.round((c.views / denom) * 1000) / 10,
        }))
        .sort((a, b) => b.views - a.views || b.uniqueVisitors - a.uniqueVisitors);

      const totalCountries = countryStats.filter((c) => c.country !== 'XX').length;
      const topTimelineCountries = countryStats
        .filter((c) => c.country !== 'XX')
        .slice(0, 5)
        .map((c) => c.country);
      const countryTimeline = buildCountryTimelineFromRows(
        timelineAgg as Array<{ date: string; country: string; views: number }>,
        topTimelineCountries
      ).slice(-30);

      // Buscar marcos actuais de visualizações e visitantes únicos
      const milestones = await AnalyticsMilestoneModel.find().lean();
      const viewsMilestone = milestones.find((m: any) => m.key === 'page_views');
      const uniqueMilestone = milestones.find((m: any) => m.key === 'unique_visitors');

      // Executa verificação em background se houver novos marcos a disparar
      checkAndNotifyMilestones().catch(() => {});

      return NextResponse.json({
        total: totalCount,
        uniqueVisitors: uniqueSessions,
        visits,
        topPages: topPagesAgg.map((p: any) => ({ page: p._id, count: p.count })),
        countryStats,
        totalCountries,
        topTimelineCountries,
        countryTimeline,
        milestones: {
          pageViews: {
            lastMilestone: viewsMilestone?.lastMilestone || Math.floor(totalCount / 100) * 100,
            nextMilestone: (viewsMilestone?.lastMilestone ? viewsMilestone.lastMilestone + 100 : Math.floor(totalCount / 100) * 100 + 100),
            step: 100
          },
          uniqueVisitors: {
            lastMilestone: uniqueMilestone?.lastMilestone || Math.floor(uniqueSessions / 10) * 10,
            nextMilestone: (uniqueMilestone?.lastMilestone ? uniqueMilestone.lastMilestone + 10 : Math.floor(uniqueSessions / 10) * 10 + 10),
            step: 10
          }
        }
      });
    }
  } catch (e) { console.error('MongoDB error (analytics/visits):', e); }

  const fallbackSessions = new Set(FALLBACK_VISITS.map(v => v.sessionId)).size;
  const fallbackCountryStats = buildCountryStatsFromList(FALLBACK_VISITS, FALLBACK_VISITS.length);
  const fallbackTopCountries = fallbackCountryStats
    .filter((c) => c.country !== 'XX')
    .slice(0, 5)
    .map((c) => c.country);
  const fallbackTimelineRows = FALLBACK_VISITS.map((v) => ({
    date: String(v.timestamp || '').slice(0, 10),
    country: v.country || 'XX',
    views: 1,
  }));
  return NextResponse.json({
    total: FALLBACK_VISITS.length,
    uniqueVisitors: fallbackSessions,
    visits: FALLBACK_VISITS.slice(0, 100),
    topPages: [],
    countryStats: fallbackCountryStats,
    totalCountries: fallbackCountryStats.filter((c) => c.country !== 'XX').length,
    topTimelineCountries: fallbackTopCountries,
    countryTimeline: buildCountryTimelineFromRows(fallbackTimelineRows, fallbackTopCountries).slice(-30),
  });
}

// POST /api/analytics/visits - registar uma visita
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { page, sessionId, userEmail, referrer } = body;

    if (!page || !sessionId) {
      return NextResponse.json({ error: 'page e sessionId são obrigatórios' }, { status: 400 });
    }

    // Obter IP e país de origem real da requisição
    const ip = extractClientIp(req);
    const geo = await detectCountryFromRequest(req, ip);
    const userAgent = req.headers.get('user-agent') || '';
    const now = new Date().toISOString();

    const visitData = {
      id: Date.now().toString() + Math.random().toString(36).substring(2, 8),
      page,
      ip,
      userAgent,
      country: geo.country,
      city: geo.city || '',
      region: geo.region || '',
      referrer: referrer || '',
      userEmail: userEmail || '',
      sessionId,
      timestamp: now,
    };

    try {
      await connectDB();
      await AnalyticsVisitModel.create(visitData);

      // Actualizar presença online em tempo real associada a esta visita
      const isGuestVisit = !userEmail || !userEmail.trim();
      const visitPresenceEmail = isGuestVisit
        ? `visitante_${(sessionId || 'anon').slice(-8)}@guest.local`
        : userEmail.toLowerCase().trim();
      const visitPresenceName = isGuestVisit
        ? `Visitante #${(sessionId || 'anon').slice(-4).toUpperCase()}`
        : userEmail;

      UserPresenceModel.findOneAndUpdate(
        { userEmail: visitPresenceEmail },
        {
          userEmail: visitPresenceEmail,
          userName: visitPresenceName,
          ...(geo.country !== 'XX' ? { country: geo.country } : {}),
          lastSeen: now,
          currentPage: page,
          sessionId: sessionId || '',
          isOnline: true,
          isGuest: isGuestVisit
        },
        { upsert: true }
      ).catch(() => {});

      // Verificar marcos de crescimento (+100 visualizações e +10 visitantes únicos)
      // Executa de forma assíncrona em background para retorno instantâneo da requisição
      checkAndNotifyMilestones().catch(err => {
        console.error('[Analytics] Erro ao verificar marcos após visita:', err);
      });

      return NextResponse.json({ success: true });
    } catch (dbErr) {
      console.error('Erro ao guardar visita no Mongo, guardando em fallback:', dbErr);
      FALLBACK_VISITS.unshift(visitData);
      if (FALLBACK_VISITS.length > 500) FALLBACK_VISITS = FALLBACK_VISITS.slice(0, 500);
      return NextResponse.json({ success: true });
    }

  } catch (e) {
    return NextResponse.json({ error: 'Erro ao registar visita' }, { status: 500 });
  }
}
