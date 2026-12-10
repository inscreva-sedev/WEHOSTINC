import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import UserModel from '@/lib/models/User';
import CommunicationLog from '@/lib/models/CommunicationLog';
import {
  sendSeasonalGreetingEmail,
  SeasonalGreetingOccasion,
} from '@/lib/sendgrid';
import { sendPushToUser } from '@/lib/pushService';
import { requireCronSecret } from '@/lib/serverAuth';

export const dynamic = 'force-dynamic';

function getMaputoDateParts(now: Date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Maputo',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  });
  const parts = formatter.formatToParts(now);
  const year = parseInt(parts.find((p) => p.type === 'year')?.value || `${now.getFullYear()}`, 10);
  const month = parseInt(parts.find((p) => p.type === 'month')?.value || `${now.getMonth() + 1}`, 10);
  const day = parseInt(parts.find((p) => p.type === 'day')?.value || `${now.getDate()}`, 10);
  return { year, month, day };
}

function resolveOccasionForDate(month: number, day: number): SeasonalGreetingOccasion | null {
  if (month === 12 && day === 25) return 'family-day';
  if (month === 12 && day === 31) return 'new-years-eve';
  if (month === 1 && day === 1) return 'new-year';
  return null;
}

/**
 * Endpoint de Cron Automático Diário para envio de felicitações sazonais:
 * - 25/12: Dia da Família
 * - 31/12: Fim de Ano / Virada
 * - 01/01: Dia de Ano Novo
 *
 * Rota: GET /api/cron/seasonal-greetings
 * Teste (autenticado com CRON_SECRET):
 * GET /api/cron/seasonal-greetings?testEmail=exemplo@gmail.com&testName=Afonso&testOccasion=family-day
 */
export async function GET(request: Request) {
  const cronAuthError = requireCronSecret(request);
  if (cronAuthError) return cronAuthError;

  try {
    const { searchParams } = new URL(request.url);
    const testEmail = searchParams.get('testEmail');
    const testName = searchParams.get('testName');
    const testOccasionParam = searchParams.get('testOccasion') as SeasonalGreetingOccasion | null;

    const { year: currentYear, month: currentMonth, day: currentDay } = getMaputoDateParts();

    // ── MODO TESTE RÁPIDO ──────────────────────────────────────────────────
    if (testEmail) {
      const cleanEmail = testEmail.trim().toLowerCase();
      const cleanName = (testName || 'Amigo(a) da WEHOSTHERE').trim();
      const validOccasions: SeasonalGreetingOccasion[] = ['family-day', 'new-years-eve', 'new-year'];
      const occasion: SeasonalGreetingOccasion =
        testOccasionParam && validOccasions.includes(testOccasionParam)
          ? testOccasionParam
          : resolveOccasionForDate(currentMonth, currentDay) || 'family-day';

      const result = await sendSeasonalGreetingEmail({
        toEmail: cleanEmail,
        userName: cleanName,
        occasion,
        year: currentYear,
        customMessage: `Este é um disparo de teste da automação sazonal (${occasion}) da plataforma WEHOSTHERE.`,
      });

      return NextResponse.json({
        success: result.success,
        mode: 'test',
        occasion,
        recipient: cleanEmail,
        name: cleanName,
        error: result.error,
      });
    }

    // ── MODO AUTOMÁTICO DIÁRIO ─────────────────────────────────────────────
    const occasion = resolveOccasionForDate(currentMonth, currentDay);
    if (!occasion) {
      return NextResponse.json({
        success: true,
        skipped: true,
        date: `${currentDay}/${currentMonth}/${currentYear}`,
        message: 'Hoje não é data comemorativa configurada (25/12, 31/12 ou 01/01).',
      });
    }

    await connectDB();

    const eventType = `seasonal-${occasion}-${currentYear}`;
    console.log(`[SeasonalCron] 🎉 Data comemorativa detectada: ${eventType} (${currentDay}/${currentMonth}/${currentYear})`);

    // Evitar reenvios duplicados para o mesmo evento no mesmo ano
    const existingLogs = await CommunicationLog.find({
      eventType,
      status: 'sent',
    })
      .select('recipientEmail')
      .lean();

    const alreadySentEmails = new Set(
      (existingLogs as any[])
        .map((l) => (l.recipientEmail || '').trim().toLowerCase())
        .filter(Boolean)
    );

    const users = await UserModel.find({
      status: 'active',
      email: { $exists: true, $nin: [null, ''] },
    })
      .select('email name')
      .lean();

    let sentCount = 0;
    let pushSentCount = 0;
    let skippedAlreadySent = 0;
    const errors: Array<{ email: string; error: string }> = [];

    const pushMessages: Record<SeasonalGreetingOccasion, { title: string; message: string }> = {
      'family-day': {
        title: 'Feliz Dia da Família! 🎄✨',
        message: 'A equipa WEHOSTHERE deseja-lhe um Feliz Dia da Família com muita paz e alegria.',
      },
      'new-years-eve': {
        title: `Feliz Virada de Ano! 🎆✨`,
        message: `Obrigado por estar connosco em ${currentYear}. Desejamos-lhe uma excelente passagem de ano!`,
      },
      'new-year': {
        title: `Feliz Ano Novo ${currentYear}! 🎉`,
        message: `Que ${currentYear} seja um ano de grandes conquistas e sucesso para os seus projetos!`,
      },
    };

    for (const user of users as any[]) {
      const email = (user.email || '').trim().toLowerCase();
      if (!email) continue;

      if (alreadySentEmails.has(email)) {
        skippedAlreadySent++;
        continue;
      }

      try {
        const result = await sendSeasonalGreetingEmail({
          toEmail: email,
          userName: user.name || 'Cliente',
          occasion,
          year: currentYear,
        });

        try {
          await CommunicationLog.create({
            recipientEmail: email,
            recipientName: user.name || email,
            subject: `Felicitações Sazonais (${occasion}) ${currentYear} | WEHOSTHERE`,
            body: `Mensagem automática sazonal (${occasion}) enviada para ${user.name || email}.`,
            templateName: `seasonal-${occasion}`,
            eventType,
            channel: 'email',
            isAutomatic: true,
            status: result.success ? 'sent' : 'failed',
            error: result.success ? null : result.error || 'Erro desconhecido',
            sentAt: new Date(),
          });
        } catch (logErr) {
          console.error('[SeasonalCron] Erro ao registar CommunicationLog:', logErr);
        }

        if (result.success) {
          alreadySentEmails.add(email);
          sentCount++;
          // Enviar também notificação push se o utilizador tiver subscrição ativa
          try {
            const pushRes = await sendPushToUser(user._id?.toString() || email, {
              title: pushMessages[occasion].title,
              message: pushMessages[occasion].message,
              url: '/dashboard',
              tag: eventType,
            });
            if (pushRes.success && (pushRes.sentCount || 0) > 0) {
              pushSentCount += pushRes.sentCount || 0;
            }
          } catch (_) {}
        } else {
          errors.push({ email, error: result.error || 'Falha ao enviar' });
        }
      } catch (sendErr: any) {
        errors.push({ email, error: sendErr?.message || 'Erro interno ao enviar' });
      }
    }

    return NextResponse.json({
      success: true,
      date: `${currentDay}/${currentMonth}/${currentYear}`,
      occasion,
      eventType,
      totalActiveUsers: users.length,
      sentCount,
      pushSentCount,
      skippedAlreadySent,
      errorsCount: errors.length,
      errors: errors.slice(0, 20),
    });
  } catch (error: any) {
    console.error('[SeasonalCron] Erro fatal:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Erro interno no cron sazonal' },
      { status: 500 }
    );
  }
}
