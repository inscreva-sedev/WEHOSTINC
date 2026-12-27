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

    return NextResponse.json({
      success: true,
      processed: results.length,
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
