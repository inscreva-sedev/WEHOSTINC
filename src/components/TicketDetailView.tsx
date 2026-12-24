'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  Check,
  ChevronDown,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Headphones,
  Image as ImageIcon,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Minus,
  Paperclip,
  Reply,
  Send,
  Server,
  ShieldCheck,
  Tag,
  User as UserIcon,
  Wrench,
  X,
  AlertTriangle,
} from 'lucide-react';
import type { SupportTicket, TicketAttachment } from '@/lib/data';

export interface CannedResponseItem {
  label: string;
  text: string;
  suggestedStatus: SupportTicket['status'];
}

export interface TicketDetailViewProps {
  ticket: SupportTicket;
  mode: 'admin' | 'client';
  onClose: () => void;
  onSendReply: (e: React.FormEvent) => void;
  replyMessage: string;
  onReplyMessageChange: (val: string) => void;
  replyAttachments: TicketAttachment[];
  onRemoveAttachment: (index: number) => void;
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  uploading?: boolean;
  replying?: boolean;
  onUpdateStatus?: (status: SupportTicket['status']) => void;
  onUpdatePriority?: (priority: SupportTicket['priority']) => void;
  cannedResponses?: CannedResponseItem[];
  onApplyCannedResponse?: (item: CannedResponseItem) => void;
  associatedService?: { label: string; status?: string; isDomain?: boolean } | null;
}

const CATEGORY_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  technical: { label: 'Suporte Técnico', icon: Wrench },
  billing: { label: 'Faturação & Pagamentos', icon: CreditCard },
  domain: { label: 'Domínios & DNS', icon: Globe },
  vps: { label: 'Servidores VPS', icon: Server },
  general: { label: 'Apoio Geral', icon: MessageSquare },
  other: { label: 'Outro Assunto', icon: MessageSquare },
};

const STATUS_META: Record<
  SupportTicket['status'],
  { label: string; className: string; icon: React.ComponentType<{ className?: string }> }
> = {
  open: {
    label: 'Aberto',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
    icon: Clock,
  },
  in_progress: {
    label: 'Em análise',
    className: 'bg-sky-50 text-sky-700 border-sky-200',
    icon: Wrench,
  },
  answered: {
    label: 'Respondido',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: MessageSquare,
  },
  closed: {
    label: 'Fechado',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
    icon: Lock,
  },
};

const PRIORITY_META: Record<
  SupportTicket['priority'],
  { label: string; colorClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  low: { label: 'Baixa', colorClass: 'text-slate-600', icon: ArrowDown },
  medium: { label: 'Média', colorClass: 'text-sky-700', icon: Minus },
  high: { label: 'Alta', colorClass: 'text-amber-700', icon: ArrowUp },
  urgent: { label: 'Urgente', colorClass: 'text-rose-700', icon: AlertTriangle },
};

function getInitials(name?: string, email?: string): string {
  const source = (name || email || 'C').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '');
}

function formatRelative(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffMs = Date.now() - d.getTime();
  if (diffMs < 0) return 'agora';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'agora';
  if (mins < 60) return `há ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `há ${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'há 1 dia';
  if (days < 30) return `há ${days} dias`;
  return formatShortDate(iso);
}

function formatLastReply(timestamp?: string, sender?: string): string {
  if (!timestamp) return '—';
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate();
  const timeStr = d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  const dayLabel = sameDay ? 'Hoje' : isYesterday ? 'Ontem' : formatShortDate(timestamp);
  const who = sender === 'client' ? 'Cliente' : 'Apoio';
  return `${dayLabel} ${timeStr} · ${who}`;
}

function detectDomainInTicket(ticket: SupportTicket): string | null {
  const combined = `${ticket.subject || ''} ${ticket.messages?.[0]?.message || ''}`;
  const match = combined.match(/\b([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.(?:co\.mz|org\.mz|net\.mz|edu\.mz|com|net|org|io|pt|ao|mz|dev|app|tech|online|site|store))+)\b/i);
  if (!match) return null;
  const candidate = match[1].toLowerCase();
  if (candidate.endsWith('desec.io') || candidate.endsWith('desec.org')) return null;
  return candidate;
}

export default function TicketDetailView({
  ticket,
  mode,
  onClose,
  onSendReply,
  replyMessage,
  onReplyMessageChange,
  replyAttachments,
  onRemoveAttachment,
  onFileUpload,
  uploading = false,
  replying = false,
  onUpdateStatus,
  onUpdatePriority,
  cannedResponses = [],
  onApplyCannedResponse,
  associatedService,
}: TicketDetailViewProps) {
  const [replyOpen, setReplyOpen] = useState(mode === 'admin');
  const [copiedId, setCopiedId] = useState(false);

  // Fechar com Esc
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  // Ordenar mensagens da mais recente para a mais antiga (estilo Turbo Personalize / Hostinger)
  const orderedMessages = useMemo(() => {
    const list = Array.isArray(ticket.messages) ? ticket.messages.slice() : [];
    return list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [ticket.messages]);

  const latestMessage = orderedMessages[0] || null;
  const categoryInfo = CATEGORY_META[ticket.category] || CATEGORY_META.technical;
  const CategoryIcon = categoryInfo.icon;
  const statusInfo = STATUS_META[ticket.status] || STATUS_META.open;
  const StatusIcon = statusInfo.icon;
  const priorityInfo = PRIORITY_META[ticket.priority] || PRIORITY_META.medium;
  const PriorityIcon = priorityInfo.icon;

  const detectedDomain = useMemo(() => detectDomainInTicket(ticket), [ticket]);
  const serviceDisplay = associatedService || (detectedDomain ? { label: detectedDomain, status: 'Ativo', isDomain: true } : null);

  const handleCopyTicketId = async () => {
    try {
      await navigator.clipboard.writeText(ticket.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#f4f6f9] overflow-y-auto animate-in fade-in duration-150">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8">
        {/* Breadcrumb superior */}
        <div className="flex items-center justify-between gap-3 mb-4">
          <nav className="flex items-center flex-wrap gap-1.5 text-xs sm:text-sm text-slate-500">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 hover:text-slate-900 font-medium transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Painel</span>
            </button>
            <span className="text-slate-300">/</span>
            <button
              type="button"
              onClick={onClose}
              className="hover:text-slate-900 font-medium transition cursor-pointer"
            >
              Pedidos de suporte
            </button>
            <span className="text-slate-300">/</span>
            <span className="font-mono font-semibold text-slate-700">#{ticket.id}</span>
          </nav>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-white border border-transparent hover:border-slate-200 transition cursor-pointer"
            title="Fechar visualização (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cabeçalho principal do ticket */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-full bg-sky-100 text-sky-600 flex items-center justify-center shrink-0">
              <CategoryIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight break-words">
                {ticket.subject}
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border shrink-0 ${statusInfo.className}`}
              >
                <StatusIcon className="w-3.5 h-3.5" />
                <span>{statusInfo.label}</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
            {ticket.status !== 'closed' && onUpdateStatus && (
              <button
                type="button"
                onClick={() => onUpdateStatus('closed')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold shadow-2xs transition cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                <span>Fechar pedido</span>
              </button>
            )}
            {mode === 'admin' && ticket.status === 'closed' && onUpdateStatus && (
              <button
                type="button"
                onClick={() => onUpdateStatus('open')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-xs sm:text-sm font-semibold shadow-2xs transition cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Reabrir pedido</span>
              </button>
            )}
          </div>
        </div>

        {/* Layout 2 colunas */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
          {/* Coluna principal: Publicar resposta + Thread */}
          <div className="lg:col-span-8 space-y-4">
            {/* Caixa expansível: Publicar resposta */}
            {ticket.status === 'closed' && mode === 'client' ? (
              <div className="bg-white border border-slate-200 rounded-2xl px-5 py-4 flex items-center gap-3 text-sm text-slate-600 shadow-2xs">
                <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <p>
                  Este pedido está marcado como <strong>Fechado</strong>. Se precisar de nova assistência, abra um novo ticket de suporte.
                </p>
              </div>
            ) : (
              <div className="bg-white border border-slate-200/90 rounded-2xl shadow-2xs overflow-hidden">
                <button
                  type="button"
                  onClick={() => setReplyOpen((prev) => !prev)}
                  className="w-full px-5 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                      <Reply className="w-4 h-4" />
                    </div>
                    <span className="text-sm sm:text-[15px] font-bold text-slate-900">
                      Publicar resposta
                    </span>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                      replyOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {replyOpen && (
                  <form
                    onSubmit={onSendReply}
                    className="px-5 pb-5 pt-1 border-t border-slate-100 space-y-3"
                  >
                    {/* Respostas rápidas (Admin) */}
                    {mode === 'admin' && cannedResponses.length > 0 && (
                      <div className="pt-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                          <Tag className="w-3.5 h-3.5 text-sky-600" />
                          <span>Respostas rápidas do atendimento</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {cannedResponses.map((item, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                if (onApplyCannedResponse) {
                                  onApplyCannedResponse(item);
                                } else {
                                  onReplyMessageChange(item.text);
                                }
                              }}
                              className="px-2.5 py-1 bg-slate-50 hover:bg-sky-50 hover:text-sky-800 hover:border-sky-200 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold transition cursor-pointer"
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Preview de anexos pendentes */}
                    {replyAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {replyAttachments.map((att, idx) => (
                          <div
                            key={idx}
                            className="inline-flex items-center gap-1.5 bg-sky-50 text-sky-900 border border-sky-200 px-3 py-1.5 rounded-xl text-xs font-semibold"
                          >
                            {att.type === 'image' ? (
                              <ImageIcon className="w-3.5 h-3.5 text-sky-600" />
                            ) : (
                              <FileText className="w-3.5 h-3.5 text-rose-500" />
                            )}
                            <span className="truncate max-w-[180px]">{att.name}</span>
                            <button
                              type="button"
                              onClick={() => onRemoveAttachment(idx)}
                              className="p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <textarea
                      rows={4}
                      placeholder={
                        mode === 'admin'
                          ? 'Escreva a resposta oficial do suporte para o cliente...'
                          : 'Escreva a sua resposta para a equipa de suporte...'
                      }
                      value={replyMessage}
                      onChange={(e) => onReplyMessageChange(e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50/70 focus:bg-white border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-500/15 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 outline-none transition resize-y"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <label className="cursor-pointer inline-flex items-center gap-2 px-3.5 py-2 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-xl transition border border-slate-200">
                        {uploading ? (
                          <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                        ) : (
                          <Paperclip className="w-4 h-4 text-slate-500" />
                        )}
                        <span>Anexar imagem / PDF</span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          onChange={onFileUpload}
                          disabled={uploading}
                        />
                      </label>

                      <button
                        type="submit"
                        disabled={replying || (!replyMessage.trim() && replyAttachments.length === 0)}
                        className="px-5 py-2.5 bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-bold rounded-xl shadow-xs transition inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                      >
                        {replying ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        <span>{mode === 'admin' ? 'Enviar Resposta ao Cliente' : 'Enviar Resposta'}</span>
                      </button>
                    </div>

                    {mode === 'admin' && (
                      <p className="text-[11px] text-slate-500 pt-1">
                        Entrega automática: fica disponível na hora em <strong>Painel do Cliente → Tickets</strong> e envia cópia por e-mail para{' '}
                        <strong className="text-slate-700">{ticket.userEmail}</strong>.
                      </p>
                    )}
                  </form>
                )}
              </div>
            )}

            {/* Thread de mensagens (mais recentes primeiro) */}
            <div className="space-y-4">
              {orderedMessages.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                  Ainda não existem mensagens neste pedido.
                </div>
              ) : (
                orderedMessages.map((msg) => {
                  const isClient = msg.sender === 'client';
                  const fullDate = `${new Date(msg.timestamp).toLocaleDateString('pt-PT')} às ${new Date(msg.timestamp).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}`;
                  const textContent = msg.message || (msg as any).content || '';
                  const senderLabel = msg.senderName || (isClient ? ticket.userName || 'Cliente' : 'Equipa de Suporte');

                  return (
                    <article
                      key={msg.id}
                      className={`bg-white rounded-2xl p-5 sm:p-6 shadow-2xs transition ${
                        !isClient
                          ? 'border border-sky-200/95 ring-1 ring-sky-100/60'
                          : 'border border-slate-200/90'
                      }`}
                    >
                      {/* Cabeçalho da mensagem */}
                      <div className="flex items-center justify-between gap-3 mb-4">
                        <div className="flex items-center gap-3 min-w-0">
                          {isClient ? (
                            <div className="w-10 h-10 rounded-full bg-sky-100 text-sky-700 font-bold text-xs flex items-center justify-center shrink-0">
                              {getInitials(senderLabel, ticket.userEmail)}
                            </div>
                          ) : (
                            <div className="relative w-10 h-10 rounded-full bg-slate-900 text-white flex items-center justify-center shrink-0">
                              <ShieldCheck className="w-5 h-5 text-sky-300" />
                              <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-sky-600 text-white border-2 border-white flex items-center justify-center">
                                <Headphones className="w-2.5 h-2.5" />
                              </span>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-bold text-sm text-slate-900 truncate">
                              {senderLabel}
                            </span>
                            {isClient ? (
                              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                                {mode === 'client' ? 'EU' : 'CLIENTE'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200/80">
                                <BadgeCheck className="w-3 h-3" />
                                <span>Agente de apoio</span>
                              </span>
                            )}
                          </div>
                        </div>

                        <span
                          className="text-xs text-slate-400 font-medium shrink-0"
                          title={fullDate}
                        >
                          {formatRelative(msg.timestamp)}
                        </span>
                      </div>

                      {/* Corpo da mensagem */}
                      <div className="sm:pl-[52px] text-sm leading-relaxed text-slate-700 whitespace-pre-wrap break-words">
                        {textContent ||
                          (!msg.attachments?.length ? (
                            <span className="italic text-slate-400">(Mensagem sem conteúdo textual)</span>
                          ) : null)}

                        {msg.attachments && msg.attachments.length > 0 && (
                          <div className="mt-4 flex flex-wrap gap-3">
                            {msg.attachments.map((att, idx) =>
                              att.type === 'image' ? (
                                <div
                                  key={idx}
                                  className="group relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50 max-w-sm"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={att.url}
                                    alt={att.name}
                                    className="max-h-56 w-auto object-cover"
                                  />
                                  <a
                                    href={att.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="absolute bottom-2 right-2 bg-slate-900/75 hover:bg-slate-900 text-white px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 backdrop-blur-sm transition"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    <span>Abrir</span>
                                  </a>
                                </div>
                              ) : (
                                <a
                                  key={idx}
                                  href={att.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  download={att.name}
                                  className="inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold transition"
                                >
                                  <FileText className="w-4 h-4 text-rose-500 shrink-0" />
                                  <span className="truncate max-w-[200px]">{att.name}</span>
                                  <Download className="w-3.5 h-3.5 text-slate-400" />
                                </a>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </div>

          {/* Barra lateral direita: Detalhes do pedido + Referência */}
          <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
            {/* Card 1: Detalhes do pedido */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs">
              <h2 className="text-sm font-bold text-slate-900 mb-3">Detalhes do pedido</h2>

              <dl className="divide-y divide-slate-100 text-xs sm:text-[13px]">
                {/* Estado */}
                <div className="py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Estado</dt>
                  <dd className="flex items-center">
                    {mode === 'admin' && onUpdateStatus ? (
                      <select
                        value={ticket.status}
                        onChange={(e) => onUpdateStatus(e.target.value as SupportTicket['status'])}
                        className={`px-2.5 py-1 rounded-full text-xs font-bold border outline-none cursor-pointer ${statusInfo.className}`}
                      >
                        <option value="open">Aberto</option>
                        <option value="in_progress">Em análise</option>
                        <option value="answered">Respondido</option>
                        <option value="closed">Fechado</option>
                      </select>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${statusInfo.className}`}
                      >
                        <StatusIcon className="w-3 h-3" />
                        <span>{statusInfo.label}</span>
                      </span>
                    )}
                  </dd>
                </div>

                {/* Departamento */}
                <div className="py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Departamento</dt>
                  <dd className="font-bold text-slate-900 text-right">{categoryInfo.label}</dd>
                </div>

                {/* Prioridade */}
                <div className="py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Prioridade</dt>
                  <dd>
                    {mode === 'admin' && onUpdatePriority ? (
                      <select
                        value={ticket.priority}
                        onChange={(e) => onUpdatePriority(e.target.value as SupportTicket['priority'])}
                        className={`px-2 py-0.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold outline-none cursor-pointer ${priorityInfo.colorClass}`}
                      >
                        <option value="low">Baixa</option>
                        <option value="medium">Média</option>
                        <option value="high">Alta</option>
                        <option value="urgent">Urgente</option>
                      </select>
                    ) : (
                      <span className={`inline-flex items-center gap-1 font-bold ${priorityInfo.colorClass}`}>
                        <PriorityIcon className="w-3.5 h-3.5" />
                        <span>{priorityInfo.label}</span>
                      </span>
                    )}
                  </dd>
                </div>

                {/* Aberto em */}
                <div className="py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Aberto em</dt>
                  <dd className="font-bold text-slate-900">{formatShortDate(ticket.createdAt)}</dd>
                </div>

                {/* Última resposta */}
                <div className="py-3 flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Última resposta</dt>
                  <dd className="font-bold text-slate-900 text-right">
                    {formatLastReply(latestMessage?.timestamp || ticket.updatedAt, latestMessage?.sender)}
                  </dd>
                </div>

                {/* Cliente (no modo admin) */}
                {mode === 'admin' && (
                  <div className="py-3 flex items-start justify-between gap-3">
                    <dt className="text-slate-500 shrink-0">Cliente</dt>
                    <dd className="text-right min-w-0">
                      <div className="font-bold text-slate-900 truncate">{ticket.userName}</div>
                      <a
                        href={`mailto:${ticket.userEmail}`}
                        className="text-[11px] text-sky-600 hover:underline break-all"
                      >
                        {ticket.userEmail}
                      </a>
                    </dd>
                  </div>
                )}

                {/* Serviço associado (quando detetado ou fornecido) */}
                {serviceDisplay && (
                  <div className="py-3 flex items-center justify-between gap-2">
                    <dt className="text-slate-500 shrink-0">Serviço associado</dt>
                    <dd className="flex items-center gap-1.5 min-w-0">
                      <span className="inline-flex items-center gap-1 text-sky-600 font-semibold truncate max-w-[140px]">
                        <Globe className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{serviceDisplay.label}</span>
                      </span>
                      {serviceDisplay.status && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                          <Check className="w-2.5 h-2.5" />
                          <span>{serviceDisplay.status}</span>
                        </span>
                      )}
                    </dd>
                  </div>
                )}
              </dl>
            </div>

            {/* Card 2: Referência do ticket (com cópia rápida) */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs">
              <h2 className="text-sm font-bold text-slate-900 mb-1">Referência do pedido</h2>
              <p className="text-xs text-slate-500 mb-3">
                {mode === 'admin'
                  ? 'Use este código ao acompanhar o atendimento ou contactar o cliente por e-mail.'
                  : 'Indique este código ao contactar o suporte para localizar o seu pedido rapidamente.'}
              </p>

              <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
                  <span className="text-[11px] text-slate-500">Ticket</span>
                  <span className="font-mono text-sm font-extrabold text-slate-900 tracking-wide truncate">
                    #{ticket.id}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyTicketId}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 transition cursor-pointer shrink-0"
                  title="Copiar ID do ticket"
                >
                  {copiedId ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Card 3: Dica rápida / Canal direto */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs">
              <h2 className="text-sm font-bold text-slate-900 mb-1">
                {mode === 'admin' ? 'Notificação ao cliente' : 'Procura uma resposta rápida?'}
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                {mode === 'admin' ? (
                  <>
                    As respostas são enviadas instantaneamente para o painel do cliente e por e-mail para{' '}
                    <strong className="text-slate-700">{ticket.userEmail}</strong>.
                  </>
                ) : (
                  'Todas as atualizações deste pedido são enviadas para o seu e-mail registado e ficam guardadas aqui no painel.'
                )}
              </p>
              {mode === 'admin' && ticket.userEmail && (
                <a
                  href={`mailto:${ticket.userEmail}?subject=${encodeURIComponent(`[#${ticket.id}] ${ticket.subject}`)}`}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 hover:text-sky-700 hover:underline"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Contactar por e-mail</span>
                </a>
              )}
              {mode === 'client' && (
                <div className="mt-3 flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <UserIcon className="w-3.5 h-3.5 text-sky-600" />
                  <span>Equipa de Suporte WeHostHere disponível todos os dias</span>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
