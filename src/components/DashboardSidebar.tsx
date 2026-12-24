'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { 
  LayoutDashboard, Globe, Mail, Database, Settings as SettingsIcon, 
  LifeBuoy, Link2, FileText, Star, Package, BookOpen, Activity, Bell, Users,
  LayoutTemplate, Sparkles, Layers, Zap, Crown, Building2, Shield, Calendar, ArrowRight,
  Clock, AlertTriangle
} from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { auth, User } from '@/lib/auth';
import { formatShortPtDate, getNextDueDateForDay } from '@/lib/billingDueDate';
import { apiEndpoint } from '@/lib/siteConfig';

interface DashboardSidebarProps {
  currentPath?: string;
}

export default function DashboardSidebar({ currentPath }: DashboardSidebarProps) {
  const { t } = useLanguage();
  const pathname = usePathname();
  const { data: session, status: sessionStatus } = useSession();
  const [user, setUser] = useState<User | null>(null);
  const [dueTickerStep, setDueTickerStep] = useState(0);
  const [answeredTicketsCount, setAnsweredTicketsCount] = useState(0);

  useEffect(() => {
    if (sessionStatus === 'loading') return;

    let currentUser: User | null = null;
    if (sessionStatus === 'authenticated' && session?.user) {
      currentUser = {
        id: (session.user as any)?.id || session.user.email || '',
        name: session.user.name || '',
        email: session.user.email || '',
        plan: (session.user as any)?.plan || 'none',
        status: (session.user as any)?.status || 'active',
        role: (session.user as any)?.role || 'user',
        avatar: session.user.image || undefined,
        dueDate: (session.user as any)?.dueDate,
        createdAt: (session.user as any)?.createdAt || new Date().toISOString(),
      };
    }

    if (!currentUser) {
      currentUser = auth.getCurrentUser();
    }

    if (!currentUser) return;
    setUser(currentUser);

    let active = true;
    const syncTruth = async () => {
      if (!currentUser?.email) return;
      try {
        const res = await fetch(apiEndpoint(`/api/users?email=${encodeURIComponent(currentUser.email)}`));
        if (!res.ok) return;
        const data = await res.json();
        const serverUser = data.user || (Array.isArray(data.users) ? data.users.find((u: any) => u.email?.toLowerCase() === currentUser?.email?.toLowerCase()) : null);
        if (active && serverUser) {
          const merged: User = {
            ...currentUser,
            plan: serverUser.plan || currentUser.plan,
            status: serverUser.status || currentUser.status,
            dueDate: serverUser.dueDate,
            dueDateCustomized: serverUser.dueDateCustomized,
            nextBillingDate: serverUser.nextBillingDate,
            billingCycle: serverUser.billingCycle,
            billingTruthLabel: serverUser.billingTruthLabel,
            daysUntilExpiry: serverUser.daysUntilExpiry,
            isBillingOverdue: serverUser.isBillingOverdue,
            createdAt: serverUser.createdAt || currentUser.createdAt,
          };
          setUser(merged);
        }
      } catch {
        // Mantém fallback local silenciosamente
      }
    };

    syncTruth();

    const syncAnsweredTickets = async () => {
      try {
        const res = await fetch(apiEndpoint('/api/tickets'), { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const list = Array.isArray(data?.tickets) ? data.tickets : [];
        if (active) {
          setAnsweredTicketsCount(list.filter((tk: any) => tk?.status === 'answered').length);
        }
      } catch {
        // Silencioso para não afetar a navegação
      }
    };

    syncAnsweredTickets();
    const ticketsInterval = setInterval(syncAnsweredTickets, 30000);

    const handleStorageUpdate = () => {
      const updated = auth.getCurrentUser();
      if (updated) setUser((prev) => ({ ...(prev || {}), ...updated }));
    };
    window.addEventListener('storage', handleStorageUpdate);
    window.addEventListener('wehost_auth_change', handleStorageUpdate);
    return () => {
      active = false;
      clearInterval(ticketsInterval);
      window.removeEventListener('storage', handleStorageUpdate);
      window.removeEventListener('wehost_auth_change', handleStorageUpdate);
    };
  }, [session, sessionStatus]);

  const getPlanConfig = (plan?: string) => {
    switch (plan) {
      case 'enterprise':
        return { 
          name: 'Empresarial', 
          icon: Building2, 
          iconColor: 'text-amber-600', 
          iconBg: 'bg-amber-100',
          border: 'border-amber-200/90',
          bg: 'from-amber-50/60 to-white'
        };
      case 'pro':
        return { 
          name: 'Profissional', 
          icon: Crown, 
          iconColor: 'text-purple-600', 
          iconBg: 'bg-purple-100',
          border: 'border-purple-200/90',
          bg: 'from-purple-50/60 to-white'
        };
      case 'basic':
        return { 
          name: 'Plano Básico', 
          icon: Zap, 
          iconColor: 'text-blue-600', 
          iconBg: 'bg-blue-100',
          border: 'border-blue-200/90',
          bg: 'from-blue-50/60 to-white'
        };
      default:
        return { 
          name: 'Sem Plano', 
          icon: Shield, 
          iconColor: 'text-gray-500', 
          iconBg: 'bg-gray-100',
          border: 'border-gray-200',
          bg: 'from-gray-50/60 to-white'
        };
    }
  };

  const getStatusConfig = (status?: string) => {
    switch (status) {
      case 'active':
        return { text: 'Ativo', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' };
      case 'suspended':
        return { text: 'Suspenso', badge: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500' };
      case 'pending':
        return { text: 'Pendente', badge: 'bg-amber-50 text-amber-700 border-amber-200', dot: 'bg-amber-500' };
      default:
        return { text: 'Ativo', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' };
    }
  };

  const planInfo = getPlanConfig(user?.plan);
  const statusInfo = getStatusConfig(user?.status);
  const PlanIcon = planInfo.icon;

  // Construção dinâmica de mensagens de vencimento (data -> dias restantes -> alerta de urgência)
  const dueMessages = (() => {
    if (!user || user.plan === 'none') return [];

    if (user.status && user.status !== 'active' && !user.nextBillingDate) {
      return [{
        text: user.status === 'suspended' ? 'Conta suspensa' : 'Ativação pendente',
        tone: 'urgent' as const,
        icon: 'alert' as const,
      }];
    }

    const fallbackNextDate = !user.nextBillingDate && user.dueDate ? getNextDueDateForDay(user.dueDate) : null;
    const effectiveDate = user.nextBillingDate ? new Date(user.nextBillingDate) : fallbackNextDate;

    let daysLeft: number | null = typeof user.daysUntilExpiry === 'number' ? user.daysUntilExpiry : null;
    if (daysLeft === null && effectiveDate && !isNaN(effectiveDate.getTime())) {
      const now = new Date();
      const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const startTarget = new Date(effectiveDate.getFullYear(), effectiveDate.getMonth(), effectiveDate.getDate());
      daysLeft = Math.round((startTarget.getTime() - startToday.getTime()) / (1000 * 60 * 60 * 24));
    }

    const dueDayLabel = user.nextBillingDate
      ? `Vence ${formatShortPtDate(user.nextBillingDate)}`
      : user.dueDate
      ? `Vence dia ${user.dueDate}`
      : null;

    if (daysLeft === null) {
      if (user.billingTruthLabel) {
        return [{ text: user.billingTruthLabel, tone: 'normal' as const, icon: 'calendar' as const }];
      }
      if (dueDayLabel) {
        return [{ text: dueDayLabel, tone: 'normal' as const, icon: 'calendar' as const }];
      }
      return [];
    }

    const msgs: Array<{ text: string; tone: 'normal' | 'warning' | 'urgent'; icon: 'calendar' | 'clock' | 'alert' }> = [];

    if (user.isBillingOverdue || daysLeft < 0) {
      const overdueDays = Math.abs(daysLeft);
      msgs.push({
        text: overdueDays > 0 ? `Vencido há ${overdueDays} dia${overdueDays === 1 ? '' : 's'}` : 'Fatura vencida',
        tone: 'urgent',
        icon: 'alert',
      });
      msgs.push({
        text: 'Urgente: regularize já!',
        tone: 'urgent',
        icon: 'alert',
      });
      if (dueDayLabel) {
        msgs.push({ text: dueDayLabel, tone: 'urgent', icon: 'calendar' });
      }
      return msgs;
    }

    if (daysLeft === 0) {
      msgs.push({
        text: user.dueDate ? `Vence HOJE (dia ${user.dueDate})` : 'Vence HOJE!',
        tone: 'urgent',
        icon: 'alert',
      });
      msgs.push({
        text: 'Emergência: pague hoje!',
        tone: 'urgent',
        icon: 'alert',
      });
      return msgs;
    }

    if (daysLeft <= 5) {
      if (dueDayLabel) {
        msgs.push({ text: dueDayLabel, tone: 'warning', icon: 'calendar' });
      }
      msgs.push({
        text: daysLeft === 1 ? 'Falta apenas 1 dia!' : `Faltam ${daysLeft} dias`,
        tone: 'warning',
        icon: 'clock',
      });
      msgs.push({
        text: 'Urgente: renove já!',
        tone: 'urgent',
        icon: 'alert',
      });
      return msgs;
    }

    if (dueDayLabel) {
      msgs.push({ text: dueDayLabel, tone: 'normal', icon: 'calendar' });
    }
    msgs.push({
      text: `Faltam ${daysLeft} dias`,
      tone: 'normal',
      icon: 'clock',
    });
    return msgs;
  })();

  const hasEmergencyDue = dueMessages.some((m) => m.tone === 'urgent' || m.tone === 'warning');

  useEffect(() => {
    if (dueMessages.length <= 1) {
      setDueTickerStep(0);
      return;
    }
    const intervalMs = hasEmergencyDue ? 2800 : 3500;
    const timer = setInterval(() => {
      setDueTickerStep((prev) => prev + 1);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [dueMessages.length, hasEmergencyDue]);

  const activeDueMsg = dueMessages.length > 0 ? dueMessages[dueTickerStep % dueMessages.length] : null;

  const navItems = [
    { href: '/dashboard', label: t('dash.nav_dashboard'), icon: LayoutDashboard },
    { href: '/dashboard/sites', label: t('dash.nav_sites'), icon: Globe },
    { href: '/dashboard/email', label: t('dash.nav_email'), icon: Mail },
    { href: '/dashboard/domains', label: t('dash.nav_domains'), icon: Link2 },
    { href: '/dashboard/billing', label: t('dash.nav_billing'), icon: Database },
    { href: '/dashboard/orders', label: t('dash.nav_orders'), icon: FileText },
    { href: '/dashboard/builder', label: 'Construtor IA', icon: LayoutTemplate, isAi: true },
    { href: '/dashboard/visual-builder', label: 'Editor Visual Pro', icon: Layers, isAi: true },
    { href: '/dashboard/site-quote', label: t('dash.nav_quote'), icon: Sparkles },
    { href: '/dashboard/systems', label: t('dash.nav_systems'), icon: Package },
    { href: '/dashboard/academy', label: t('dash.nav_academy'), icon: BookOpen },
    { href: '/dashboard/affiliates', label: t('dash.nav_affiliates'), icon: Users },
    { href: '/dashboard/tickets', label: t('dash.nav_tickets'), icon: LifeBuoy },
    { href: '/dashboard/uptime', label: t('dash.nav_uptime'), icon: Activity },
    { href: '/dashboard/notifications', label: t('dash.nav_notifications'), icon: Bell },
    { href: '/dashboard/settings', label: t('dash.nav_settings'), icon: SettingsIcon },
  ];

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-transparent dark:border-slate-800 p-3.5 sm:p-5">
      {/* Micro-Card Compacto do Plano Atual */}
      {user && (
        <div className={`mb-3 p-2.5 rounded-xl border bg-gradient-to-b ${planInfo.bg} ${planInfo.border} dark:from-slate-800/80 dark:to-slate-900 dark:border-slate-700 shadow-2xs`}>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center space-x-1.5 min-w-0">
              <div className={`p-1 rounded-md shrink-0 ${planInfo.iconBg} dark:bg-slate-800`}>
                <PlanIcon className={`h-3.5 w-3.5 ${planInfo.iconColor}`} />
              </div>
              <span className="text-xs font-extrabold text-gray-900 dark:text-slate-100 truncate">{planInfo.name}</span>
            </div>
            <span className={`inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full border shrink-0 ${statusInfo.badge}`}>
              <span className={`w-1 h-1 rounded-full ${statusInfo.dot}`}></span>
              {statusInfo.text}
            </span>
          </div>

          <div className="mt-2 pt-1.5 border-t border-gray-100 dark:border-slate-800 flex items-center justify-between text-[10px] text-gray-500">
            {user.plan === 'none' ? (
              <span className="text-gray-400">Sem plano ativo</span>
            ) : activeDueMsg ? (
              <span
                key={`${dueTickerStep % Math.max(1, dueMessages.length)}-${activeDueMsg.text}`}
                className={`flex items-center gap-1 truncate animate-in fade-in duration-300 ${
                  activeDueMsg.tone === 'urgent'
                    ? 'text-rose-600 dark:text-rose-400 font-bold'
                    : activeDueMsg.tone === 'warning'
                    ? 'text-amber-600 dark:text-amber-400 font-semibold'
                    : 'text-gray-600 dark:text-slate-300 font-medium'
                }`}
                title={dueMessages.map((m) => m.text).join(' • ')}
              >
                {activeDueMsg.icon === 'alert' ? (
                  <AlertTriangle className="h-3 w-3 shrink-0 animate-pulse" />
                ) : activeDueMsg.icon === 'clock' ? (
                  <Clock className="h-2.5 w-2.5 shrink-0 opacity-85" />
                ) : (
                  <Calendar className="h-2.5 w-2.5 shrink-0 opacity-75" />
                )}
                <span className="truncate">{activeDueMsg.text}</span>
              </span>
            ) : (
              <span className="text-gray-400">Plano ativo</span>
            )}
            <Link
              href="/dashboard/billing"
              className={`flex items-center gap-1 font-bold transition group ml-auto shrink-0 ${
                hasEmergencyDue
                  ? 'text-rose-600 hover:text-rose-700 dark:text-rose-400'
                  : 'text-primary-700 hover:text-primary-800'
              }`}
              title="Baixar faturas e recibos"
            >
              <FileText className={`h-2.5 w-2.5 ${hasEmergencyDue ? 'text-rose-600' : 'text-primary-600'}`} />
              <span>{hasEmergencyDue ? 'Renovar' : 'Faturas'}</span>
              <ArrowRight className="h-2.5 w-2.5 group-hover:translate-x-0.5 transition-transform" />
            </Link>
          </div>
          {hasEmergencyDue && user.plan !== 'none' && (
            <Link
              href="/dashboard/billing"
              className="mt-2 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200/80 text-rose-700 dark:bg-rose-950/40 dark:border-rose-800/60 dark:text-rose-300 text-[9px] font-bold flex items-center justify-between transition"
            >
              <span className="flex items-center gap-1 truncate">
                <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">Ação urgente: regularizar pagamento</span>
              </span>
              <ArrowRight className="h-2.5 w-2.5 shrink-0" />
            </Link>
          )}
        </div>
      )}

      <nav className="space-y-1.5 sm:space-y-2">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href;
          const isSiteQuote = item.href === '/dashboard/site-quote' || item.href === '/site-quote';
          const isAi = (item as any).isAi;
          
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center justify-between px-3 sm:px-4 py-2.5 sm:py-3 rounded-lg font-medium text-xs sm:text-sm transition ${
                isActive 
                  ? 'bg-primary-50 dark:bg-primary-950/60 text-primary-700 dark:text-primary-300 font-bold border-l-4 border-primary-600' 
                  : isAi
                    ? 'bg-gradient-to-r from-blue-50 to-indigo-50/80 dark:from-blue-950/50 dark:to-indigo-950/40 text-blue-900 dark:text-blue-200 border border-blue-200/80 dark:border-blue-800/60 font-bold hover:from-blue-100 hover:to-indigo-100 dark:hover:from-blue-900/60 dark:hover:to-indigo-900/50'
                    : isSiteQuote
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/50 font-bold hover:bg-amber-100 dark:hover:bg-amber-900/50'
                      : 'text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800/80'
              }`}
            >
              <div className="flex items-center space-x-2 sm:space-x-3 truncate">
                <Icon className={`h-4 w-4 sm:h-5 sm:w-5 flex-shrink-0 ${isActive ? 'text-primary-600' : isAi ? 'text-blue-600 animate-pulse' : isSiteQuote ? 'text-amber-600' : 'text-gray-500'}`} />
                <span className="truncate">{item.label}</span>
              </div>
              {isAi && (
                <span className="text-[9px] font-black tracking-wider uppercase px-1.5 py-0.5 rounded-full bg-blue-600 text-white shadow-2xs">
                  NOVO
                </span>
              )}
              {item.href === '/dashboard/tickets' && answeredTicketsCount > 0 && (
                <span
                  className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-[10px] font-black rounded-full bg-emerald-500 text-white shadow-2xs animate-pulse shrink-0"
                  title={`${answeredTicketsCount} ticket${answeredTicketsCount > 1 ? 's' : ''} respondido${answeredTicketsCount > 1 ? 's' : ''} pelo suporte`}
                >
                  {answeredTicketsCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
