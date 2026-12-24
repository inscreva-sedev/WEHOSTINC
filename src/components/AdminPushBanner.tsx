'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Bell,
  BellRing,
  Smartphone,
  X,
  AlertTriangle,
  MessageSquare,
  UserPlus,
  ShoppingBag,
  CreditCard,
  Globe,
  ShoppingCart,
  Handshake,
  ChevronLeft,
  ChevronRight,
  Check,
  ShieldAlert,
  ArrowRight,
} from 'lucide-react';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { useAdminNotifications } from '@/context/AdminNotificationsContext';
import { AdminNotification } from '@/lib/notifications';
import { useSession } from 'next-auth/react';
import { auth } from '@/lib/auth';

interface AdminPushBannerProps {
  openTicketsCount?: number;
  onNavigate?: (url: string) => void;
}

const TYPE_PRIORITY: Partial<Record<AdminNotification['type'], number>> = {
  support_ticket: 1,
  payment_failed: 2,
  order_new: 3,
  payment_success: 3,
  order_approved: 3,
  order_rejected: 3,
  order_cancelled: 3,
  user_signup: 4,
  cart_added: 5,
  cart_abandoned: 5,
  affiliate_new: 5,
  affiliate_commission: 5,
  affiliate_payout: 5,
  domain_search: 6,
};

function getTypeMeta(type: AdminNotification['type']) {
  switch (type) {
    case 'support_ticket':
      return {
        label: 'Ticket',
        icon: MessageSquare,
        badgeClass: 'bg-purple-500/25 text-purple-200 border-purple-400/40',
        dotClass: 'bg-purple-400',
        barClass: 'bg-purple-950/90 border-purple-500/40',
      };
    case 'payment_failed':
      return {
        label: 'Erro Pag.',
        icon: AlertTriangle,
        badgeClass: 'bg-rose-500/25 text-rose-200 border-rose-400/40',
        dotClass: 'bg-rose-400',
        barClass: 'bg-rose-950/90 border-rose-500/40',
      };
    case 'order_new':
    case 'order_approved':
    case 'payment_success':
      return {
        label: type === 'payment_success' ? 'Pagamento' : 'Nova Venda',
        icon: type === 'payment_success' ? CreditCard : ShoppingBag,
        badgeClass: 'bg-emerald-500/25 text-emerald-100 border-emerald-400/40',
        dotClass: 'bg-emerald-400',
        barClass: 'bg-emerald-950/90 border-emerald-500/40',
      };
    case 'user_signup':
      return {
        label: 'Novo Utilizador',
        icon: UserPlus,
        badgeClass: 'bg-sky-500/25 text-sky-200 border-sky-400/40',
        dotClass: 'bg-sky-400',
        barClass: 'bg-slate-900/90 border-sky-500/40',
      };
    case 'cart_added':
    case 'cart_abandoned':
      return {
        label: 'Carrinho',
        icon: ShoppingCart,
        badgeClass: 'bg-amber-500/25 text-amber-200 border-amber-400/40',
        dotClass: 'bg-amber-400',
        barClass: 'bg-amber-950/90 border-amber-500/40',
      };
    case 'domain_search':
      return {
        label: 'Domínio',
        icon: Globe,
        badgeClass: 'bg-cyan-500/25 text-cyan-200 border-cyan-400/40',
        dotClass: 'bg-cyan-400',
        barClass: 'bg-slate-900/90 border-cyan-500/40',
      };
    case 'affiliate_new':
    case 'affiliate_commission':
    case 'affiliate_payout':
      return {
        label: 'Afiliado',
        icon: Handshake,
        badgeClass: 'bg-teal-500/25 text-teal-200 border-teal-400/40',
        dotClass: 'bg-teal-400',
        barClass: 'bg-slate-900/90 border-teal-500/40',
      };
    default:
      return {
        label: 'Alerta',
        icon: ShieldAlert,
        badgeClass: 'bg-indigo-500/25 text-indigo-200 border-indigo-400/40',
        dotClass: 'bg-indigo-400',
        barClass: 'bg-slate-900/90 border-indigo-500/40',
      };
  }
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'agora';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'agora';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

export default function AdminPushBanner({ openTicketsCount = 0, onNavigate }: AdminPushBannerProps) {
  const { data: session } = useSession();
  const { permission, subscription, requestPermission, loading } = usePushNotifications();
  const { notifications, markRead } = useAdminNotifications();

  const [dismissed, setDismissed] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  const pushActive = permission === 'granted' || !!subscription;

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setDismissed(localStorage.getItem('admin_push_banner_dismissed') === 'true');
      const userAgent = window.navigator.userAgent.toLowerCase();
      setIsIOS(/iphone|ipad|ipod/.test(userAgent));
      const standalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as any).standalone === true;
      setIsStandalone(standalone);
    }
  }, []);

  // Notificações não lidas ordenadas por prioridade e depois pelas mais recentes
  const prioritizedUnread = useMemo(() => {
    return notifications
      .filter((n) => !n.read)
      .slice()
      .sort((a, b) => {
        const pa = TYPE_PRIORITY[a.type] ?? 7;
        const pb = TYPE_PRIORITY[b.type] ?? 7;
        if (pa !== pb) return pa - pb;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      })
      .slice(0, 20);
  }, [notifications]);

  const unreadPaymentErrors = useMemo(
    () => notifications.filter((n) => !n.read && n.type === 'payment_failed').length,
    [notifications]
  );

  // Garantir índice válido se a lista diminuir
  useEffect(() => {
    if (prioritizedUnread.length === 0) {
      setActiveIndex(0);
    } else if (activeIndex >= prioritizedUnread.length) {
      setActiveIndex(0);
    }
  }, [prioritizedUnread.length, activeIndex]);

  // Rotação automática do ticker a cada 5s (pausa quando o rato está por cima)
  useEffect(() => {
    if (prioritizedUnread.length <= 1 || isHovered) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % prioritizedUnread.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [prioritizedUnread.length, isHovered]);

  const navigate = (url?: string | null) => {
    if (!url) return;
    if (onNavigate) {
      onNavigate(url);
    } else if (typeof window !== 'undefined') {
      window.location.href = url;
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    if (typeof window !== 'undefined') {
      localStorage.setItem('admin_push_banner_dismissed', 'true');
    }
  };

  const handleActivate = async () => {
    setTestResult(null);
    const currentUser = auth.getCurrentUser();
    const userEmail = session?.user?.email || currentUser?.email;
    const userName = session?.user?.name || currentUser?.name;
    const userId = (session?.user as any)?.id || currentUser?.id;

    const granted = await requestPermission({
      userId,
      userEmail,
      userName,
      isAdmin: true,
    });

    if (granted) {
      setTestResult('✅ Notificações ativadas com sucesso!');
      setTimeout(() => setTestResult(null), 5000);
    }
  };

  const handleTestPush = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/admin/push/test', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setTestResult('📲 Alerta enviado! Verifique o seu telemóvel/ecrã.');
      } else {
        setTestResult(`⚠️ ${data.error || 'Erro ao enviar teste'}`);
      }
    } catch {
      setTestResult('⚠️ Falha de comunicação com o servidor.');
    } finally {
      setTesting(false);
      setTimeout(() => setTestResult(null), 6000);
    }
  };

  const handleTickerClick = async (item: AdminNotification) => {
    await markRead(item.id);
    navigate(item.link || '/admin');
  };

  const activeItem = prioritizedUnread[activeIndex] || null;
  const activeMeta = activeItem ? getTypeMeta(activeItem.type) : null;
  const ActiveIcon = activeMeta?.icon;

  // Barra compacta de alertas ao vivo + estado push
  const renderLiveBar = () => {
    const barTheme = activeMeta
      ? activeMeta.barClass
      : openTicketsCount > 0
        ? 'bg-purple-950/90 border-purple-500/40'
        : 'bg-emerald-950/85 border-emerald-500/35';

    const dotTheme = activeMeta
      ? activeMeta.dotClass
      : openTicketsCount > 0
        ? 'bg-purple-400'
        : 'bg-emerald-400';

    return (
      <div
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={`${barTheme} border rounded-xl px-3.5 sm:px-4 py-2.5 mb-6 text-slate-100 text-xs flex flex-wrap lg:flex-nowrap items-center justify-between gap-2.5 sm:gap-3 backdrop-blur-md shadow-sm transition-colors duration-300`}
      >
        {/* Esquerda: badges fixos de alta prioridade + ticker ao vivo */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1 flex-wrap sm:flex-nowrap">
          <span className="flex h-2.5 w-2.5 relative shrink-0">
            <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${dotTheme} opacity-75`} />
            <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${dotTheme}`} />
          </span>

          {/* Badge fixo: Tickets Abertos */}
          {openTicketsCount > 0 && (
            <button
              type="button"
              onClick={() => navigate('/admin?tab=tickets')}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-500/30 hover:bg-purple-500/45 border border-purple-300/40 text-purple-100 font-bold text-[11px] transition cursor-pointer"
              title="Ir para Tickets de Suporte"
            >
              <MessageSquare className="w-3 h-3" />
              <span>
                {openTicketsCount} Ticket{openTicketsCount > 1 ? 's' : ''} aberto{openTicketsCount > 1 ? 's' : ''}
              </span>
            </button>
          )}

          {/* Badge fixo: Falhas de Pagamento */}
          {unreadPaymentErrors > 0 && (
            <button
              type="button"
              onClick={() => navigate('/admin?tab=orders')}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/30 hover:bg-rose-500/45 border border-rose-300/40 text-rose-100 font-bold text-[11px] transition cursor-pointer"
              title="Ver erros de pagamento"
            >
              <AlertTriangle className="w-3 h-3" />
              <span>{unreadPaymentErrors} falha{unreadPaymentErrors > 1 ? 's' : ''}</span>
            </button>
          )}

          {/* Conteúdo principal: notificação rotativa ou mensagem padrão */}
          {activeItem && activeMeta && ActiveIcon ? (
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => handleTickerClick(activeItem)}
                className="flex items-center gap-2 min-w-0 flex-1 text-left group cursor-pointer"
                title={activeItem.message}
              >
                <span className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wide ${activeMeta.badgeClass}`}>
                  <ActiveIcon className="w-3 h-3" />
                  <span className="hidden sm:inline">{activeMeta.label}</span>
                </span>
                <span className="truncate font-semibold text-white group-hover:underline">
                  {activeItem.title}
                </span>
                <span className="hidden md:inline truncate text-slate-300/90 font-normal">
                  — {activeItem.message}
                </span>
                <span className="shrink-0 text-[10px] text-slate-300/80 font-medium">
                  {formatRelativeTime(activeItem.createdAt)}
                </span>
                <ArrowRight className="w-3 h-3 shrink-0 text-white/70 opacity-0 group-hover:opacity-100 transition-opacity" />
              </button>

              {/* Marcar esta como lida */}
              <button
                type="button"
                onClick={() => markRead(activeItem.id)}
                className="shrink-0 p-1 rounded hover:bg-white/15 text-white/75 hover:text-white transition cursor-pointer"
                title="Marcar como lida"
              >
                <Check className="w-3.5 h-3.5" />
              </button>

              {/* Controlos de navegação do ticker */}
              {prioritizedUnread.length > 1 && (
                <div className="shrink-0 flex items-center gap-0.5 bg-black/20 rounded-md px-1 py-0.5 text-[10px] text-slate-200 font-semibold">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveIndex((prev) => (prev - 1 + prioritizedUnread.length) % prioritizedUnread.length)
                    }
                    className="p-0.5 hover:bg-white/15 rounded cursor-pointer"
                    title="Notificação anterior"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <span className="px-0.5 tabular-nums">
                    {activeIndex + 1}/{prioritizedUnread.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveIndex((prev) => (prev + 1) % prioritizedUnread.length)}
                    className="p-0.5 hover:bg-white/15 rounded cursor-pointer"
                    title="Próxima notificação"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <p className="font-medium truncate text-emerald-100">
              <strong className="text-white">Alertas Push Ativos no Telemóvel:</strong>{' '}
              Receberá avisos instantâneos de tickets, vendas, novos utilizadores, carrinhos e domínios.
            </p>
          )}
        </div>

        {/* Direita: feedback + botão de Push */}
        <div className="flex items-center gap-2 shrink-0">
          {testResult && (
            <span className="text-[11px] font-semibold text-emerald-200 animate-in fade-in">
              {testResult}
            </span>
          )}
          {pushActive ? (
            <button
              type="button"
              onClick={handleTestPush}
              disabled={testing}
              className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold transition flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>{testing ? 'A disparar...' : 'Testar no Telemóvel'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleActivate}
              disabled={loading}
              className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-[11px] font-bold transition flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{loading ? 'A autorizar...' : 'Ativar Push'}</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  // Se push já estiver ativo, mostra sempre a barra compacta viva
  if (pushActive) {
    return renderLiveBar();
  }

  // Se dispensou o convite push, ainda exibe a barra viva se houver tickets abertos ou alertas não lidos
  if (dismissed) {
    if (openTicketsCount > 0 || prioritizedUnread.length > 0) {
      return renderLiveBar();
    }
    return null;
  }

  // Convite completo para ativar Push + tira viva acima se houver alertas pendentes
  return (
    <div className="space-y-3 mb-6">
      {(openTicketsCount > 0 || prioritizedUnread.length > 0) && renderLiveBar()}

      <div className="bg-gradient-to-r from-blue-900/95 via-indigo-900/95 to-slate-900/95 border border-blue-500/40 rounded-2xl p-4 sm:p-5 text-white shadow-xl backdrop-blur-xl relative overflow-hidden transition-all animate-in fade-in duration-300">
        {/* Glow de fundo */}
        <div className="absolute -top-10 -right-10 w-40 h-40 bg-blue-500/20 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-blue-500/20 border border-blue-400/40 flex items-center justify-center flex-shrink-0 relative">
              <BellRing className="w-5 h-5 sm:w-6 sm:h-6 text-blue-300 animate-pulse" />
              <span className="absolute -top-1 -right-1 flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-500"></span>
              </span>
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm sm:text-base text-white">
                  Ativar Notificações de Vendas no Telemóvel
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  Recomendado
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-2xl leading-relaxed">
                Ative com 1 clique para o seu telemóvel tocar e vibrar quando houver <strong>novos pagamentos M-Pesa</strong>, <strong>tickets de suporte</strong>, <strong>novos utilizadores</strong> ou <strong>tentativas de compra</strong>, mesmo com o ecrã bloqueado!
              </p>

              {isIOS && !isStandalone && (
                <p className="text-[11px] text-amber-300/90 mt-1 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  No iPhone, toque em Partilhar ➔ <strong>&quot;Adicionar ao Ecrã Principal&quot;</strong> para ativar as notificações.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-shrink-0 self-end sm:self-center">
            <button
              onClick={handleActivate}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-[11px] shadow-md shadow-blue-500/30 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{loading ? 'A autorizar...' : 'Ativar Alertas'}</span>
            </button>

            <button
              onClick={handleDismiss}
              className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition cursor-pointer"
              title="Lembrar mais tarde"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
