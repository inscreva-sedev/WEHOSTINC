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

let isHunterRunning = false;

async function executeHunterJob(params: {
  goal: number;
  hourlyCap: number;
  emailFilter: EmailFilterMode;
  geminiKey?: string;
  openRouterKey?: string;
  openRouterModel: string;
  groqKey?: string;
  groqModel: string;
}) {
  const { goal, hourlyCap, emailFilter, geminiKey, openRouterKey, openRouterModel, groqKey, groqModel } = params;

  await connectDB();
  const { startOfDayUtc, dateStamp } = getMaputoTodayBounds();

  const todayCount = await MarketingLead.countDocuments({
    createdAt: { $gte: startOfDayUtc },
    tags: 'ia-prospeccao',
  });

  if (todayCount >= goal) {
    return {
      success: true,
      goalReached: true,
      todayCount,
      goal,
      createdNow: 0,
      message: `Meta diária já atingida (${todayCount}/${goal} leads hoje).`,
    };
  }

  const batchTarget = Math.min(hourlyCap, goal - todayCount);

  const existingDocs = (await MarketingLead.find({})
    .select('email')
    .limit(500)
    .lean()) as Array<{ email?: string }>;
  const existingSet = new Set(
    existingDocs.map((d) => String(d.email || '').toLowerCase().trim()).filter(Boolean)
  );

  const daySeed = Math.floor(startOfDayUtc.getTime() / (24 * 60 * 60 * 1000));
  const batchSlot = Math.floor(todayCount / Math.max(1, batchTarget));
  const baseIndex = daySeed * 4 + batchSlot;

  let createdNow = 0;
  let totalDuplicates = 0;
  let totalInvalidMx = 0;
  const attemptsLog: Array<{ sector: string; location: string; created: number; duplicates: number }> = [];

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
      groqKey,
      groqModel,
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
        // Ignora conflito de índice único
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

  return {
    success: true,
    goalReached: goalReachedNow,
    todayCountBefore: todayCount,
    todayCountAfter: newTodayTotal,
    goal,
    createdNow,
    duplicatesSkipped: totalDuplicates,
    invalidMxSkipped: totalInvalidMx,
    attempts: attemptsLog,
  };
}

/**
 * Cron Inteligente de Captação de Leads com Meta Diária (100 novas empresas/dia).
 * Responde 200 OK imediatamente em background (evita timeout de 30s no cron-job.org).
 * Passe ?sync=1 para aguardar o relatório síncrono completo.
 */
export async function GET(req: Request) {
  const cronAuthError = requireCronSecret(req);
  if (cronAuthError) return cronAuthError;

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const openRouterModel = process.env.OPENROUTER_MODEL?.trim() || 'openai/gpt-oss-20b';
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const groqModel = process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-20b';

  if (!geminiKey && !openRouterKey && !groqKey) {
    return NextResponse.json(
      { success: false, error: 'Nenhuma chave de IA configurada (GEMINI_API_KEY, OPENROUTER_API_KEY ou GROQ_API_KEY).' },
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
    const syncMode = searchParams.get('sync') === '1';

    const { startOfDayUtc } = getMaputoTodayBounds();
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

    if (syncMode) {
      const result = await executeHunterJob({
        goal,
        hourlyCap,
        emailFilter,
        geminiKey,
        openRouterKey,
        openRouterModel,
        groqKey,
        groqModel,
      });
      return NextResponse.json(result);
    }

    if (isHunterRunning) {
      return NextResponse.json({
        success: true,
        alreadyRunning: true,
        todayCount,
        goal,
        message: 'Captação de leads já está em execução em segundo plano.',
      });
    }

    isHunterRunning = true;
    void executeHunterJob({
      goal,
      hourlyCap,
      emailFilter,
      geminiKey,
      openRouterKey,
      openRouterModel,
      groqKey,
      groqModel,
    })
      .then((res) => {
        console.log('[Cron AI Lead Hunter] Concluído:', JSON.stringify(res));
      })
      .catch((err) => {
        console.error('[Cron AI Lead Hunter] Erro em background:', err);
      })
      .finally(() => {
        isHunterRunning = false;
      });

    return NextResponse.json({
      success: true,
      started: true,
      todayCount,
      goal,
      batchTarget: Math.min(hourlyCap, goal - todayCount),
      message: 'Captação iniciada em segundo plano.',
    });
  } catch (err: any) {
    console.error('[Cron AI Lead Hunter] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro no cron de captação de leads.' },
      { status: 500 }
    );
  }
}
