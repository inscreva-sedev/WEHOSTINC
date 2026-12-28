import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { requireCronSecret } from '@/lib/serverAuth';

export const dynamic = 'force-dynamic';

/**
 * Cron diário para notificar utilizadores ativos e inscritos da newsletter
 * quando artigos agendados do blog atingem a sua data de publicação.
 * Rota: GET /api/cron/publish-scheduled-posts
 */
export async function GET(request: Request) {
  const cronAuthError = requireCronSecret(request);
  if (cronAuthError) return cronAuthError;

  try {
    await connectDB();

    const BlogPost = (await import('@/lib/models/BlogPost')).default;
    const { addAdminNotification, notifyAllUsersAboutNewPost } = await import('@/lib/notifications');

    const now = new Date();
    const lookbackStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const duePosts = await BlogPost.find({
      status: 'published',
      publishedAt: { $ne: null, $lte: now, $gte: lookbackStart },
      $or: [{ notifiedAt: null }, { notifiedAt: { $exists: false } }],
    })
      .sort({ publishedAt: 1 })
      .lean() as any[];

    if (duePosts.length === 0) {
      return NextResponse.json({
        success: true,
        processed: 0,
        message: 'Nenhum artigo agendado pendente de notificação.',
      });
    }

    const results: Array<{
      slug: string;
      title: string;
      sent: number;
      failed: number;
    }> = [];

    for (const post of duePosts) {
      // Marcar atomicamente antes do envio para evitar duplicação em execuções concorrentes
      const claimed = await BlogPost.findOneAndUpdate(
        {
          _id: post._id,
          $or: [{ notifiedAt: null }, { notifiedAt: { $exists: false } }],
        },
        { $set: { notifiedAt: now } },
        { new: true }
      );

      if (!claimed) continue;

      try {
        await addAdminNotification({
          title: 'Artigo Agendado Publicado',
          message: `O artigo "${post.title}" foi publicado na data agendada.`,
          type: 'blog_post',
          link: `/blog/${post.slug}`,
          metadata: {
            postId: post._id.toString(),
            category: post.category,
          },
        });

        const notifyResult = await notifyAllUsersAboutNewPost({
          title: post.title,
          slug: post.slug,
          excerpt: post.excerpt,
          coverImage: post.coverImage,
          publishedAt: post.publishedAt ? new Date(post.publishedAt) : now,
        });

        results.push({
          slug: post.slug,
          title: post.title,
          sent: notifyResult.success,
          failed: notifyResult.failed,
        });
      } catch (err) {
        console.error(`[Cron Scheduled Posts] Erro ao notificar post ${post.slug}:`, err);
      }
    }

    // Verificar se a fila de notícias agendadas chegou a zero após a publicação de hoje
    const remainingScheduled = await BlogPost.countDocuments({
      status: 'published',
      publishedAt: { $gt: now },
    });

    let queueEmptyAlertSent = false;
    if (results.length > 0 && remainingScheduled === 0) {
      queueEmptyAlertSent = true;
      const adminEmail =
        process.env.ADMIN_NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL || 'info@wehosthere.com';

      try {
        const [{ sendPushToAdmins }, { sendEmail }] = await Promise.all([
          import('@/lib/pushService'),
          import('@/lib/sendgrid'),
        ]);

        await Promise.allSettled([
          addAdminNotification({
            title: 'Todas as notícias agendadas já estão no ar!',
            message:
              'A última notícia da fila acabou de ser publicada no carrossel. Adicione ou agende novas notícias para manter o crescimento do blog.',
            type: 'blog_post',
            link: '/admin/blog',
            metadata: { remainingScheduled: 0 },
          }),
          sendPushToAdmins({
            title: 'Fila do Blog Concluída!',
            message:
              'Todas as notícias agendadas já estão no ar. Crie ou agende mais artigos!',
            url: '/admin/blog',
            tag: 'blog-queue-empty',
          }),
          sendEmail({
            to: adminEmail,
            subject: 'Todas as notícias agendadas já estão no blog - hora de agendar mais!',
            text: `Olá!\n\nA última notícia que estava agendada acabou de ser publicada e todas já estão no carrossel do blog.\n\nPara manter o ritmo de publicações e continuar atraindo visitantes, aceda ao painel para criar ou agendar novas notícias:\nhttps://www.wehosthere.com/admin/blog`,
            html: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;color:#0f172a;">
              <h2 style="margin:0 0 12px;color:#2563eb;">Todas as notícias agendadas já estão no ar!</h2>
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;">A última notícia da sua fila de agendamento acabou de ser publicada no blog e no carrossel.</p>
              <p style="margin:0 0 20px;font-size:14px;color:#475569;line-height:1.6;">Adicione ou agende novos artigos para continuar a atrair clientes e manter o blog ativo.</p>
              <a href="https://www.wehosthere.com/admin/blog" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:10px;font-size:14px;">Gerenciar Blog &amp; Agendar</a>
            </div>`,
          }),
        ]);
      } catch (alertErr) {
        console.error('[Cron Scheduled Posts] Erro ao enviar alerta de fila vazia:', alertErr);
      }
    }

    return NextResponse.json({
      success: true,
      processed: results.length,
      remainingScheduled,
      queueEmptyAlertSent,
      results,
    });
  } catch (error: any) {
    console.error('[Cron Scheduled Posts] Erro:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Erro ao processar artigos agendados.' },
      { status: 500 }
    );
  }
}
