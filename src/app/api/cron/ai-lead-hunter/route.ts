import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import MarketingLead from '@/lib/models/MarketingLead';
import { requireCronSecret } from '@/lib/serverAuth';
import { sendPushToAdmins } from '@/lib/pushService';
import {
  AI_ROTATION_LOCATIONS,
  AI_ROTATION_SECTORS,
  EmailFilterMode,
  getMaputoTodayBounds,
  runSingleDiscoveryPass,
} from '@/lib/marketingAiDiscover';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const DAILY_GOAL = 100;
const DEFAULT_HOURLY_TARGET = 12;

/**
 * Cron Inteligente de Captação de Leads com Meta Diária (100 novas empresas/dia).
 * Schedule sugerido: 0 22,23,0-7 * * * (a cada 1h das 00:00 às 09:00 Africa/Maputo).
 * Se encontrar empresas já existentes na base, roda automaticamente para o próximo sector/cidade
 * até fechar o lote da hora ou atingir a meta diária de 100 leads.
 */
export async function GET(req: Request) {
  const cronAuthError = requireCronSecret(req);
  if (cronAuthError) return cronAuthError;

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const openRouterModel = process.env.OPENROUTER_MODEL?.trim() || 'openai/gpt-oss-20b';

  if (!geminiKey && !openRouterKey) {
    return NextResponse.json(
      { success: false, error: 'Nenhuma chave de IA configurada (GEMINI_API_KEY ou OPENROUTER_API_KEY).' },
      { status: 400 }
    );
  }

  try {
    await connectDB();

    const { searchParams } = new URL(req.url);
    const goal = Math.min(200, Math.max(10, Number(searchParams.get('goal')) || DAILY_GOAL));
    const hourlyCap = Math.min(25, Math.max(5, Number(searchParams.get('batch')) || DEFAULT_HOURLY_TARGET));
    const rawFilter = String(searchParams.get('emailFilter') || 'all').trim();
    const emailFilter: EmailFilterMode =
      rawFilter === 'gmail' || rawFilter === 'corporativo' || rawFilter === 'gratuito'
        ? rawFilter
        : 'all';

    const { startOfDayUtc, dateStamp } = getMaputoTodayBounds();

    const todayCount = await MarketingLead.countDocuments({
      createdAt: { $gte: startOfDayUtc },
      tags: 'ia-prospeccao',
    });

    if (todayCount >= goal) {
      return NextResponse.json({
        success: true,
        goalReached: true,
        todayCount,
        goal,
        createdNow: 0,
        message: `Meta diária já atingida (${todayCount}/${goal} leads hoje).`,
      });
    }

    const batchTarget = Math.min(hourlyCap, goal - todayCount);

    const existingDocs = (await MarketingLead.find({})
      .select('email')
      .limit(500)
      .lean()) as Array<{ email?: string }>;
    const existingSet = new Set(
      existingDocs.map((d) => String(d.email || '').toLowerCase().trim()).filter(Boolean)
    );

    const maputoHour = (new Date().getUTCHours() + 2) % 24;
    const baseIndex = maputoHour + Math.floor(todayCount / 10);

    let createdNow = 0;
    let totalDuplicates = 0;
    let totalInvalidMx = 0;
    const attemptsLog: Array<{ sector: string; location: string; created: number; duplicates: number }> = [];

    // Tenta até 4 combinações diferentes de sector/cidade se encontrar duplicados
    const maxAttempts = 4;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (createdNow >= batchTarget) break;

      const sector = AI_ROTATION_SECTORS[(baseIndex + attempt) % AI_ROTATION_SECTORS.length];
      const location = AI_ROTATION_LOCATIONS[(baseIndex + attempt * 3) % AI_ROTATION_LOCATIONS.length];
      const remaining = batchTarget - createdNow;

      const pass = await runSingleDiscoveryPass({
        sector,
        location,
        limit: remaining,
        emailFilter,
        initialStatus: 'aguarda_validacao',
        tags: ['ia-cron', `ia-cron-${dateStamp}`, 'ia-prospeccao'],
        existingSet,
        geminiKey,
        openRouterKey,
        openRouterModel,
      });

      let savedInPass = 0;
      for (const candidate of pass.accepted) {
        try {
          const already = await MarketingLead.exists({ email: candidate.email });
          if (already) {
            totalDuplicates++;
            continue;
          }
          await MarketingLead.create({
            companyName: candidate.companyName,
            email: candidate.email,
            contactName: candidate.contactName,
            sector: candidate.sector,
            priority: candidate.priority,
            status: 'aguarda_validacao',
            emailProvider: candidate.emailProvider,
            suggestedDomain: candidate.suggestedDomain,
            suggestedEmail: candidate.suggestedEmail,
            tags: candidate.tags,
            notes: candidate.notes,
            mxValid: 'valid',
            mxCheckedAt: new Date(),
          });
          savedInPass++;
          createdNow++;
        } catch {
          // Ignora conflito de índice único se ocorrer em concorrência
        }
      }

      totalDuplicates += pass.duplicates;
      totalInvalidMx += pass.invalidMx;
      attemptsLog.push({
        sector,
        location,
        created: savedInPass,
        duplicates: pass.duplicates,
      });
    }

    const newTodayTotal = todayCount + createdNow;
    const goalReachedNow = newTodayTotal >= goal;

    if (goalReachedNow && todayCount < goal) {
      try {
        await sendPushToAdmins({
          title: `Meta IA Atingida: ${newTodayTotal} novos leads hoje!`,
          message: `O piloto automático atingiu a meta diária de ${goal} novas empresas. Aceda a Comunicação > Prospecção para revisar.`,
          url: '/admin/comunicacao',
          tag: `ai-goal-${dateStamp}`,
        });
      } catch (pushErr) {
        console.warn('[Cron AI Lead Hunter] Falha ao enviar push:', pushErr);
      }
    }

    return NextResponse.json({
      success: true,
      goalReached: goalReachedNow,
      todayCountBefore: todayCount,
      todayCountAfter: newTodayTotal,
      goal,
      createdNow,
      duplicatesSkipped: totalDuplicates,
      invalidMxSkipped: totalInvalidMx,
      attempts: attemptsLog,
    });
  } catch (err: any) {
    console.error('[Cron AI Lead Hunter] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro no cron de captação de leads.' },
      { status: 500 }
    );
  }
}
