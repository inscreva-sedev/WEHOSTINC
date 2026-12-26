'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import BlogPostClient, { BlogPostData } from '@/app/blog/[slug]/BlogPostClient';

export default function AdminBlogPreviewPage() {
  const params = useParams();
  const postId = params?.id as string;

  const [post, setPost] = useState<BlogPostData | null>(null);
  const [postStatus, setPostStatus] = useState<string>('draft');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!postId) return;

    let cancelled = false;
    const loadPost = async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch(`/api/admin/blog/posts/${encodeURIComponent(postId)}`);
        const data = await res.json();

        if (!cancelled) {
          if (res.ok && data.success && data.post) {
            const p = data.post;
            setPostStatus(p.status || 'draft');
            setPost({
              id: p.id || '',
              title: p.title || '',
              slug: p.slug || '',
              excerpt: p.excerpt || '',
              content: p.content || '',
              coverImage: p.coverImage || '',
              author: {
                name: p.author?.name || 'WEHOSTHERE',
                email: p.author?.email,
              },
              category: p.category || 'news',
              tags: Array.isArray(p.tags) ? p.tags : [],
              publishedAt: p.publishedAt ? new Date(p.publishedAt).toISOString() : '',
              views: p.views || 0,
              featured: Boolean(p.featured),
            });
          } else {
            setError(data.error || 'Artigo não encontrado.');
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.error('[Admin Blog Preview] Erro ao carregar post:', err);
          setError('Erro ao carregar pré-visualização do artigo.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadPost();
    return () => {
      cancelled = true;
    };
  }, [postId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto" />
          <p className="mt-4 text-sm font-medium text-neutral-600">A carregar pré-visualização...</p>
        </div>
      </div>
    );
  }

  if (error || !post) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
        <div className="bg-white rounded-2xl border border-neutral-200 shadow-sm p-8 max-w-md w-full text-center">
          <h1 className="text-xl font-bold text-neutral-950 mb-2">Não foi possível pré-visualizar</h1>
          <p className="text-sm text-neutral-600 mb-6">{error || 'Artigo não encontrado.'}</p>
          <Link
            href="/admin/blog"
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold transition-colors"
          >
            <ArrowLeft size={16} />
            Voltar ao painel do blog
          </Link>
        </div>
      </div>
    );
  }

  return (
    <BlogPostClient
      initialPost={post}
      isPreview
      previewStatus={postStatus}
      previewBackHref="/admin/blog"
      previewEditHref={`/admin/blog/edit/${post.id}`}
    />
  );
}
