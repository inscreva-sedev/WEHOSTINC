'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Plus, Edit, Trash2, Eye, Calendar, Tag, Filter, BarChart3, Home, ArrowLeft, ChevronRight, ChevronDown, CheckCircle2, AlertTriangle } from 'lucide-react';
import { SCHEDULED_NEWS_PACK_10, SCHEDULED_NEWS_PACK_10_NEXT } from '@/lib/scheduledNewsPack';

interface BlogPost {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  author: { name: string };
  category: string;
  status: string;
  publishedAt: string;
  views: number;
  featured: boolean;
  createdAt: string;
}

export default function AdminBlogPage() {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusDropdown, setStatusDropdown] = useState<string | null>(null);
  const [isSeedingNews, setIsSeedingNews] = useState(false);
  const [existingSlugs, setExistingSlugs] = useState<Set<string>>(new Set());

  const handleSeedScheduledNews = async (action: 'seed_scheduled_10' | 'seed_scheduled_next_10' = 'seed_scheduled_10') => {
    const confirmMsg =
      action === 'seed_scheduled_next_10'
        ? 'Isto vai agendar automaticamente mais 10 notícias (1 por dia, às 09:00 de Maputo) a partir da última data agendada. Artigos já existentes não são duplicados. Continuar?'
        : 'Isto vai agendar automaticamente 10 notícias (1 por dia nos próximos 10 dias, às 09:00 de Maputo). Artigos já existentes não são duplicados. Continuar?';
    if (!confirm(confirmMsg)) {
      return;
    }
    setIsSeedingNews(true);
    try {
      const response = await fetch('/api/admin/blog/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await response.json();
      if (data.success) {
        alert(
          `Pronto! ${data.created} notícia(s) agendada(s) (${data.skipped} já existiam). Cada uma aparece automaticamente no blog na sua data.`
        );
        fetchPosts();
      } else {
        alert(data.error || 'Erro ao agendar notícias.');
      }
    } catch (error) {
      console.error('Erro ao agendar notícias:', error);
      alert('Erro de rede ao agendar notícias.');
    } finally {
      setIsSeedingNews(false);
    }
  };

  const fetchPosts = useCallback(async () => {
    try {
      setLoading(true);
      const status = filter === 'all' ? 'all' : filter;
      const response = await fetch(`/api/admin/blog/posts?status=${status}&limit=50`);
      const data = await response.json();
      
      if (data.success) {
        setPosts(data.posts);
        if (status === 'all') {
          setExistingSlugs(new Set((data.posts || []).map((p: BlogPost) => p.slug)));
        }
      }
    } catch (error) {
      console.error('Erro ao buscar posts:', error);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    fetchPosts();
  }, [fetchPosts]);

  const handleDelete = async (id: string) => {
    if (!confirm('Tem certeza que deseja remover este post?')) return;
    
    try {
      const response = await fetch(`/api/admin/blog/posts/${id}`, {
        method: 'DELETE'
      });
      
      if (response.ok) {
        fetchPosts();
      }
    } catch (error) {
      console.error('Erro ao remover post:', error);
    }
  };

  const handleStatusChange = async (id: string, newStatus: string) => {
    try {
      const response = await fetch(`/api/admin/blog/posts/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
      });
      
      if (response.ok) {
        fetchPosts();
        setStatusDropdown(null);
      } else {
        alert('Erro ao alterar status');
      }
    } catch (error) {
      console.error('Erro ao alterar status:', error);
      alert('Erro ao alterar status');
    }
  };

  const getStatusLabel = (status: string) => {
    const labels: Record<string, string> = {
      draft: 'Rascunho',
      published: 'Publicado',
      archived: 'Arquivado'
    };
    return labels[status] || status;
  };

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      draft: 'bg-gray-100 text-gray-800',
      published: 'bg-green-100 text-green-800',
      archived: 'bg-red-100 text-red-800'
    };
    return colors[status] || 'bg-gray-100 text-gray-800';
  };

  const getCategoryLabel = (category: string) => {
    const labels: Record<string, string> = {
      news: 'Notícias',
      tutorial: 'Tutoriais',
      announcement: 'Anúncios',
      update: 'Atualizações',
      feature: 'Funcionalidades'
    };
    return labels[category] || category;
  };

  const isScheduledPost = (post: BlogPost) =>
    post.status === 'published' && Boolean(post.publishedAt) && new Date(post.publishedAt) > new Date();

  const filteredPosts = posts.filter(post =>
    post.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
    post.excerpt.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const pack1Remaining = SCHEDULED_NEWS_PACK_10.filter((item) => !existingSlugs.has(item.slug)).length;
  const pack2Remaining = SCHEDULED_NEWS_PACK_10_NEXT.filter((item) => !existingSlugs.has(item.slug)).length;
  const allPacksScheduled = existingSlugs.size > 0 && pack1Remaining === 0 && pack2Remaining === 0;
  const scheduledPostsCount = posts.filter((post) => isScheduledPost(post)).length;
  const showEmptyQueuePrompt = filter === 'all' && posts.length > 0 && scheduledPostsCount === 0;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 sticky top-0 z-10 shadow-xs">
        <div className="container mx-auto px-3 sm:px-4 py-4">
          {/* Breadcrumb */}
          <div className="flex items-center space-x-2 text-xs mb-3">
            <Link
              href="/admin"
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 hover:text-gray-900 rounded-xl font-bold transition cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Voltar ao Painel</span>
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-gray-400" />
            <span className="text-gray-900 font-bold">Blog</span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">Gerenciar Blog</h1>
              <p className="text-gray-500 text-xs mt-0.5">Criar, editar e publicar posts do blog da plataforma</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              {allPacksScheduled ? (
                <span
                  title="Todas as 20 notícias dos pacotes automáticos já foram criadas/agendadas"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold"
                >
                  <CheckCircle2 size={14} />
                  <span>Tudo agendado (20/20 notícias)</span>
                </span>
              ) : (
                <>
                  {pack1Remaining > 0 && (
                    <button
                      type="button"
                      disabled={isSeedingNews}
                      onClick={() => handleSeedScheduledNews('seed_scheduled_10')}
                      className="inline-flex items-center justify-center gap-2 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                    >
                      <Calendar size={14} />
                      <span>{isSeedingNews ? 'A agendar...' : `Agendar 10 Notícias (${pack1Remaining} pendentes)`}</span>
                    </button>
                  )}
                  {pack2Remaining > 0 && (
                    <button
                      type="button"
                      disabled={isSeedingNews}
                      onClick={() => handleSeedScheduledNews('seed_scheduled_next_10')}
                      className="inline-flex items-center justify-center gap-2 px-3 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                    >
                      <Calendar size={14} />
                      <span>{isSeedingNews ? 'A agendar...' : `Agendar +10 Notícias (${pack2Remaining} pendentes)`}</span>
                    </button>
                  )}
                </>
              )}
              <Link
                href="/admin/blog/analytics"
                className="inline-flex items-center justify-center gap-2 px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
              >
                <BarChart3 size={14} />
                <span>Analytics</span>
              </Link>
              <Link
                href="/admin/blog/new"
                className="inline-flex items-center justify-center gap-2 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
              >
                <Plus size={14} />
                <span>Novo Post</span>
              </Link>
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-3 sm:px-4 py-6 sm:py-8">
        {showEmptyQueuePrompt && (
          <div className="mb-4 sm:mb-6 bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-900">
              <AlertTriangle className="h-4 w-4 sm:h-5 sm:w-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Todas as notícias agendadas já foram publicadas!</p>
                <p className="text-amber-800 text-xs mt-0.5">
                  Não há artigos futuros na fila. Crie ou agende novas notícias para manter o carrossel e o blog ativos.
                </p>
              </div>
            </div>
            <Link
              href="/admin/blog/new"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition shrink-0"
            >
              <Plus size={14} />
              <span>Criar / Agendar Notícia</span>
            </Link>
          </div>
        )}

        {/* Filters */}
        <div className="bg-white rounded-lg shadow-sm p-4 sm:p-6 mb-4 sm:mb-6">
          <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
            <div className="flex-1 relative">
              <Filter className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={16} />
              <input
                type="text"
                placeholder="Buscar posts..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 text-sm sm:text-base border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {['all', 'draft', 'published', 'archived'].map(status => (
                <button
                  key={status}
                  onClick={() => setFilter(status)}
                  className={`px-3 sm:px-4 py-2 rounded-lg font-medium transition-colors text-xs sm:text-sm ${
                    filter === status
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {status === 'all' ? 'Todos' : getStatusLabel(status)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Posts List */}
        <div className="bg-white rounded-lg shadow-sm overflow-hidden">
          {filteredPosts.length === 0 ? (
            <div className="p-8 sm:p-12 text-center">
              <p className="text-gray-500 mb-4 text-sm sm:text-base">Nenhum post encontrado</p>
              <Link
                href="/admin/blog/new"
                className="text-blue-600 hover:text-blue-700 text-sm sm:text-base"
              >
                Criar primeiro post
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px]">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Post
                    </th>
                    <th className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Categoria
                    </th>
                    <th className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Status
                    </th>
                    <th className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Data
                    </th>
                    <th className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Visualizações
                    </th>
                    <th className="px-4 sm:px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {filteredPosts.map((post) => (
                    <tr key={post.id} className="hover:bg-gray-50">
                      <td className="px-4 sm:px-6 py-3 sm:py-4">
                        <div className="flex items-start">
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <p className="text-xs sm:text-sm font-medium text-gray-900">{post.title}</p>
                              {post.featured && (
                                <span className="px-2 py-0.5 rounded-full text-xs bg-yellow-100 text-yellow-800">
                                  Destaque
                                </span>
                              )}
                            </div>
                            <p className="text-xs sm:text-sm text-gray-500 line-clamp-1">{post.excerpt}</p>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-xs text-gray-400 flex items-center gap-1">
                                <Tag size={12} />
                                {post.slug}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 sm:px-6 py-3 sm:py-4 whitespace-nowrap">
                        <span className="text-xs sm:text-sm text-gray-900">{getCategoryLabel(post.category)}</span>
                      </td>
                      <td className="px-4 sm:px-6 py-3 sm:py-4 whitespace-nowrap">
                        <div className="relative">
                          <button
                            onClick={() => setStatusDropdown(statusDropdown === post.id ? null : post.id)}
                            className={`px-2 py-1 rounded-full text-xs font-medium ${
                              isScheduledPost(post)
                                ? 'bg-amber-100 text-amber-800'
                                : getStatusColor(post.status)
                            } hover:opacity-80 transition-opacity flex items-center gap-1`}
                          >
                            {isScheduledPost(post)
                              ? 'Agendado'
                              : getStatusLabel(post.status)}
                            <ChevronDown size={12} />
                          </button>
                          
                          {statusDropdown === post.id && (
                            <div className="absolute left-0 mt-2 w-40 bg-white rounded-lg shadow-lg border z-10">
                              <div className="py-1">
                                <button
                                  onClick={() => handleStatusChange(post.id, 'draft')}
                                  className="w-full text-left px-4 py-2 text-sm hover:bg-gray-100 flex items-center gap-2"
                                >
                                  <span className="w-2 h-2 rounded-full bg-gray-400"></span>
                                  Rascunho
                                </button>
                                <button
                                  onClick={() => handleStatusChange(post.id, 'published')}
                                  className="w-full text-left px-4 py-2 text-sm hover:bg-gray-100 flex items-center gap-2"
                                >
                                  <span className="w-2 h-2 rounded-full bg-green-500"></span>
                                  Publicado
                                </button>
                                <button
                                  onClick={() => handleStatusChange(post.id, 'archived')}
                                  className="w-full text-left px-4 py-2 text-sm hover:bg-gray-100 flex items-center gap-2"
                                >
                                  <span className="w-2 h-2 rounded-full bg-red-500"></span>
                                  Arquivado
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-4 sm:px-6 py-3 sm:py-4 whitespace-nowrap text-xs sm:text-sm text-gray-500">
                        <div className="flex items-center gap-1">
                          <Calendar size={12} />
                          {new Date(post.publishedAt || post.createdAt).toLocaleDateString('pt-MZ')}
                        </div>
                      </td>
                      <td className="px-4 sm:px-6 py-3 sm:py-4 whitespace-nowrap text-xs sm:text-sm text-gray-500">
                        <div className="flex items-center gap-1">
                          <Eye size={12} />
                          {post.views}
                        </div>
                      </td>
                      <td className="px-4 sm:px-6 py-3 sm:py-4 whitespace-nowrap text-right text-xs sm:text-sm font-medium">
                        <div className="flex items-center justify-end gap-2">
                          <Link
                            href={
                              post.status !== 'published' || isScheduledPost(post)
                                ? `/admin/blog/preview/${post.id}`
                                : `/blog/${post.slug}`
                            }
                            target="_blank"
                            className="text-gray-600 hover:text-gray-900"
                            title={
                              post.status !== 'published' || isScheduledPost(post)
                                ? 'Pré-visualizar (Admin)'
                                : 'Visualizar'
                            }
                          >
                            <Eye size={16} />
                          </Link>
                          <Link
                            href={`/admin/blog/edit/${post.id}`}
                            className="text-blue-600 hover:text-blue-900"
                            title="Editar"
                          >
                            <Edit size={16} />
                          </Link>
                          <button
                            onClick={() => handleDelete(post.id)}
                            className="text-red-600 hover:text-red-900"
                            title="Remover"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
