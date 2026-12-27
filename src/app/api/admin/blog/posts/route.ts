import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { requireAdmin, getSessionUser, isAdminRole } from '@/lib/serverAuth';

// GET - Listar posts (público apenas para publicados já ativos; rascunhos/todos/agendados exigem admin)
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') || 'published';
    let isAdmin = false;

    if (status !== 'published') {
      const auth = await requireAdmin(req);
      if (auth.error) return auth.error;
      isAdmin = true;
    } else {
      const sessionUser = await getSessionUser(req);
      isAdmin = Boolean(sessionUser && isAdminRole(sessionUser.role));
    }

    await connectDB();
    
    const BlogPost = (await import('@/lib/models/BlogPost')).default;
    
    const category = searchParams.get('category');
    const featured = searchParams.get('featured');
    const limit = parseInt(searchParams.get('limit') || '10');
    const page = parseInt(searchParams.get('page') || '1');
    const skip = (page - 1) * limit;
    
    const filter: any = {};
    if (status !== 'all') {
      filter.status = status;
    }
    if (status === 'published' && !isAdmin) {
      filter.$or = [{ publishedAt: null }, { publishedAt: { $lte: new Date() } }];
    }
    if (category) {
      filter.category = category;
    }
    if (featured === 'true') {
      filter.featured = true;
    }
    
    const posts = await BlogPost.find(filter)
      .sort({ publishedAt: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
    
    const total = await BlogPost.countDocuments(filter);
    
    return NextResponse.json({
      success: true,
      posts: posts.map((post: any) => ({
        id: post._id?.toString() || post.id,
        title: post.title,
        slug: post.slug,
        excerpt: post.excerpt,
        content: post.content,
        coverImage: post.coverImage,
        author: post.author,
        category: post.category,
        tags: post.tags,
        status: post.status,
        publishedAt: post.publishedAt,
        views: post.views,
        featured: post.featured,
        createdAt: post.createdAt,
        updatedAt: post.updatedAt,
        seo: post.seo
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (err: any) {
    console.error('[Blog Posts GET] Erro:', err);
    return NextResponse.json({ 
      success: false, 
      error: err.message 
    }, { status: 500 });
  }
}

// POST - Criar novo post
export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    await connectDB();
    
    const BlogPost = (await import('@/lib/models/BlogPost')).default;
    const body = await req.json();

    // Ação especial: agendar pacote de 10 notícias (inicial ou continuação idempotente)
    if (body.action === 'seed_scheduled_10' || body.action === 'seed_scheduled_next_10') {
      const { SCHEDULED_NEWS_PACK_10, SCHEDULED_NEWS_PACK_10_NEXT } = await import('@/lib/scheduledNewsPack');
      const isNextPack = body.action === 'seed_scheduled_next_10';
      const selectedPack = isNextPack ? SCHEDULED_NEWS_PACK_10_NEXT : SCHEDULED_NEWS_PACK_10;

      const baseDate = new Date();
      // 07:00 UTC = 09:00 CAT (Maputo)
      baseDate.setUTCHours(7, 0, 0, 0);

      if (isNextPack) {
        // Continua a partir do último artigo agendado no futuro (ou de hoje, se não houver nenhum)
        const latestScheduled = await BlogPost.findOne({
          status: 'published',
          publishedAt: { $gt: baseDate },
        })
          .sort({ publishedAt: -1 })
          .select('publishedAt')
          .lean() as any;

        if (latestScheduled?.publishedAt) {
          const latestDate = new Date(latestScheduled.publishedAt);
          latestDate.setUTCHours(7, 0, 0, 0);
          if (latestDate > baseDate) {
            baseDate.setTime(latestDate.getTime());
          }
        }
      }

      let created = 0;
      let skipped = 0;
      const schedule: { title: string; slug: string; publishedAt: string; status: string }[] = [];

      for (const item of selectedPack) {
        const targetDate = new Date(baseDate.getTime() + item.dayOffset * 24 * 60 * 60 * 1000);
        const existing = await BlogPost.findOne({ slug: item.slug }).select('_id publishedAt').lean() as any;

        if (existing) {
          skipped++;
          schedule.push({
            title: item.title,
            slug: item.slug,
            publishedAt: existing.publishedAt ? new Date(existing.publishedAt).toISOString() : targetDate.toISOString(),
            status: 'já_existia',
          });
          continue;
        }

        await BlogPost.create({
          title: item.title,
          slug: item.slug,
          excerpt: item.excerpt,
          content: item.content,
          coverImage: item.coverImage,
          author: body.author || { name: 'WEHOSTHERE', email: 'info@wehosthere.com' },
          category: item.category,
          tags: item.tags,
          status: 'published',
          publishedAt: targetDate,
          featured: item.featured,
          seo: item.seo,
        });

        created++;
        schedule.push({
          title: item.title,
          slug: item.slug,
          publishedAt: targetDate.toISOString(),
          status: 'agendado',
        });
      }

      return NextResponse.json({
        success: true,
        created,
        skipped,
        schedule,
      });
    }
    
    const { title, excerpt, content, coverImage, author, category, tags, status, featured, seo, publishedAt } = body;
    
    if (!title || !excerpt || !content) {
      return NextResponse.json({ 
        error: 'Título, resumo e conteúdo são obrigatórios' 
      }, { status: 400 });
    }

    // Gerar slug automaticamente se não fornecido
    let slug = body.slug;
    if (!slug) {
      slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      
      // Verificar se slug já existe
      const BlogPostCheck = (await import('@/lib/models/BlogPost')).default;
      const existing = await BlogPostCheck.findOne({ slug });
      if (existing) {
        slug = `${slug}-${Date.now()}`;
      }
    }
    
    let parsedPublishedAt: Date | null = null;
    if (publishedAt !== undefined && publishedAt !== null && publishedAt !== '') {
      parsedPublishedAt = new Date(publishedAt);
      if (isNaN(parsedPublishedAt.getTime())) {
        return NextResponse.json(
          { success: false, error: 'Data de publicação (publishedAt) inválida.' },
          { status: 400 }
        );
      }
    }
    const isFutureScheduled = Boolean(parsedPublishedAt && parsedPublishedAt > new Date());

    const post = await BlogPost.create({
      title,
      slug,
      excerpt,
      content,
      coverImage,
      author: author || { name: 'Afonso Domingos', email: 'afonso@wehosthere.com' },
      category: category || 'news',
      tags: tags || [],
      status: status || 'draft',
      publishedAt: parsedPublishedAt,
      featured: featured || false,
      seo: seo || {}
    });

    // Se post foi publicado AGORA (não agendado para o futuro), criar notificação e enviar emails
    if (status === 'published' && !isFutureScheduled) {
      try {
        const { addAdminNotification, notifyAllUsersAboutNewPost } = await import('@/lib/notifications');
        
        // Notificação para admin
        await addAdminNotification({
          title: 'Novo Post Publicado no Blog',
          message: `O post "${title}" foi publicado no blog.`,
          type: 'blog_post',
          link: `/blog/${post.slug}`,
          metadata: {
            postId: post._id.toString(),
            category: post.category
          }
        });

        // Enviar emails para todos os usuários ativos e inscritos da newsletter
        const notificationResult = await notifyAllUsersAboutNewPost({
          title: post.title,
          slug: post.slug,
          excerpt: post.excerpt,
          coverImage: post.coverImage,
          publishedAt: post.publishedAt || new Date()
        });

        await BlogPost.updateOne({ _id: post._id }, { $set: { notifiedAt: new Date() } });
        console.log('[Blog] Notificações enviadas:', notificationResult);
      } catch (error) {
        console.error('[Blog] Erro ao criar notificação ou enviar emails:', error);
      }
    }
    
    return NextResponse.json({
      success: true,
      post: {
        id: post._id.toString(),
        title: post.title,
        slug: post.slug,
        excerpt: post.excerpt,
        coverImage: post.coverImage,
        author: post.author,
        category: post.category,
        tags: post.tags,
        status: post.status,
        publishedAt: post.publishedAt,
        views: post.views,
        featured: post.featured,
        createdAt: post.createdAt,
        updatedAt: post.updatedAt,
        seo: post.seo
      }
    });
  } catch (err: any) {
    console.error('[Blog Posts POST] Erro:', err);
    return NextResponse.json({ 
      success: false, 
      error: err.message 
    }, { status: 500 });
  }
}
