'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { 
  Link2, DollarSign, Users, TrendingUp, Copy, CheckCircle2, 
  Download, Share2, Calendar, Filter, RefreshCw, Wallet,
  ArrowUpRight, Eye, ShoppingCart, Home, BarChart3, Gift, HelpCircle,
  Mail, Phone, MapPin, Facebook, Twitter, Instagram, Linkedin, ArrowLeft, ArrowRight,
  UserCheck, UserPlus, Sparkles, ShieldCheck, Rocket, Percent, CreditCard, AlertTriangle, Activity, Play, X
} from 'lucide-react';
import { auth, User } from '@/lib/auth';
import ReauthenticationModal from '@/components/ReauthenticationModal';
import { getUserId, getAffiliateUserInfo, isAffiliateAuthenticated } from '@/lib/affiliateAuth';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';
import PageLoader from '@/components/PageLoader';
import { soundEffects } from '@/lib/soundEffects';
import AffiliatePushBanner from '@/components/AffiliatePushBanner';
import AnimatedMeshGradient from '@/components/AnimatedMeshGradient';

// Extender tipos do NextAuth para incluir campos customizados
declare module 'next-auth' {
  interface Session {
    user: {
      id?: string;
      email?: string | null;
      name?: string | null;
      image?: string | null;
      role?: string;
      plan?: string;
      status?: string;
      dueDate?: number;
      createdAt?: string;
    };
  }
}

interface AffiliateData {
  _id: string;
  userId: string;
  affiliateCode: string;
  affiliateLink: string;
  status: 'pending' | 'active' | 'suspended';
  totalEarnings: number;
  availableBalance: number;
  totalClicks: number;
  totalConversions: number;
  conversionRate: number;
  payoutMethod?: string;
  addedByAdmin?: boolean;
  payoutDetails?: {
    bankName?: string;
    accountNumber?: string;
    accountHolder?: string;
    paypalEmail?: string;
    mpesaPhone?: string;
  };
  createdAt: string;
}

interface Commission {
  _id: string;
  orderId: string;
  orderAmount: number;
  commissionRate: number;
  commissionAmount: number;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  referredCustomerEmail: string;
  referredCustomerName?: string;
  createdAt: string;
  approvedAt?: string;
  paidAt?: string;
}

interface ReferredUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  status: 'active' | 'pending' | 'suspended';
  plan: 'none' | 'basic' | 'pro' | 'enterprise';
  hasConverted: boolean;
  isOnline?: boolean;
  lastSeenAt?: string | null;
  lastArea?: string;
  visits30d?: number;
  visits7d?: number;
  temperature?: 'hot' | 'warm' | 'cold';
  isHotLead?: boolean;
}

interface MarketingMaterial {
  _id: string;
  title: string;
  description: string;
  type: string;
  content: string;
  imageUrl?: string;
  platform?: string;
  category: string;
}

interface AffiliateStats {
  totalClicks: number;
  totalConversions: number;
  totalReferredUsers?: number;
  conversionRate: number;
  totalEarnings: number;
  availableBalance: number;
  pendingAmount: number;
  approvedAmount: number;
  paidAmount: number;
}

export default function AffiliatesPage() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const [affiliate, setAffiliate] = useState<AffiliateData | null>(null);
  const [commissions, setCommissions] = useState<Commission[]>([]);
  const [referredUsers, setReferredUsers] = useState<ReferredUser[]>([]);
  const [leadsFilter, setLeadsFilter] = useState<'all' | 'online' | 'hot' | 'unconverted' | 'converted'>('all');
  const [copiedFollowUpId, setCopiedFollowUpId] = useState<string | null>(null);
  const [materials, setMaterials] = useState<MarketingMaterial[]>([]);
  const [stats, setStats] = useState<AffiliateStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [showShortsModal, setShowShortsModal] = useState(false);
  const [acceptedAffiliateTerms, setAcceptedAffiliateTerms] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [termsWarning, setTermsWarning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const [showReauthPayout, setShowReauthPayout] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'leads' | 'commissions' | 'materials' | 'performance' | 'events'>('overview');
  const [payoutMethod, setPayoutMethod] = useState<'bank_transfer' | 'paypal' | 'mpesa'>('bank_transfer');
  const [payoutDetails, setPayoutDetails] = useState({
    bankName: '',
    accountNumber: '',
    accountHolder: '',
    paypalEmail: '',
    mpesaPhone: '',
  });
  const [performanceData, setPerformanceData] = useState<any>(null);
  const [performancePeriod, setPerformancePeriod] = useState('30');
  const [errorMessage, setErrorMessage] = useState('');
  const [errorType, setErrorType] = useState<'auth' | 'network' | 'api' | 'unknown'>('unknown');
  const [selectedServicePath, setSelectedServicePath] = useState<string>('/');
  const [showQrCode, setShowQrCode] = useState(false);
  const [affiliateSettings, setAffiliateSettings] = useState<{ defaultCommissionRate: number; minPayoutAmount: number; allowBalanceCredit: boolean }>({
    defaultCommissionRate: 30,
    minPayoutAmount: 1000,
    allowBalanceCredit: true,
  });
  const [showCreditModal, setShowCreditModal] = useState(false);
  const [creditAmount, setCreditAmount] = useState('');
  const [convertingCredit, setConvertingCredit] = useState(false);
  const [creditError, setCreditError] = useState('');
  const [creditSuccess, setCreditSuccess] = useState('');
  const [freePhoneInput, setFreePhoneInput] = useState('');
  const [savingFreePhone, setSavingFreePhone] = useState(false);
  const [freePhoneError, setFreePhoneError] = useState('');
  const [freePhoneSuccess, setFreePhoneSuccess] = useState('');
  const [eventsSummary, setEventsSummary] = useState<{
    totalEvents: number;
    uniqueSessions: number;
    linkClicks: number;
    storeVisits: number;
    uniqueStoreVisitors: number;
    domainSearches: number;
    uniqueDomainSearchers: number;
    productViews: number;
    uniqueProductVisitors: number;
    signups: number;
    addToCarts: number;
    uniqueCartVisitors: number;
    checkoutStarts: number;
    uniqueCheckoutVisitors: number;
    purchases: number;
    uniquePurchasers: number;
  } | null>(null);
  const [trafficSources, setTrafficSources] = useState<Array<{
    source: string;
    clicks: number;
    uniqueVisitors: number;
    checkouts: number;
  }>>([]);
  const [topInterests, setTopInterests] = useState<Array<{
    label: string;
    count: number;
    uniqueVisitors: number;
  }>>([]);
  const [recentFeed, setRecentFeed] = useState<Array<{
    _id: string;
    visitorLabel: string;
    eventType: string;
    actionLabel: string;
    productName?: string;
    page: string;
    createdAt: string;
  }>>([]);
  const [eventJourneys, setEventJourneys] = useState<Array<{
    sessionId: string;
    visitorLabel: string;
    currentStage: string;
    stageKey: string;
    eventsCount: number;
    firstSeenAt: string;
    lastActivityAt: string;
    lastPage: string;
    visitedStore?: boolean;
    searchedDomain?: boolean;
    reachedCheckout?: boolean;
    addedToCart?: boolean;
    viewedServices?: boolean;
    completedPurchase?: boolean;
    events: Array<{
      _id: string;
      eventType: string;
      page: string;
      productName?: string;
      metadata?: Record<string, any>;
      createdAt: string;
    }>;
  }>>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventFilter, setEventFilter] = useState<string>('all');
  const [expandedSession, setExpandedSession] = useState<string | null>(null);
  const [reportPrefs, setReportPrefs] = useState<{ daily: boolean; weekly: boolean; monthly: boolean }>({
    daily: true,
    weekly: true,
    monthly: true,
  });
  const [reportSummaries, setReportSummaries] = useState<Record<string, any> | null>(null);
  const [sendingReport, setSendingReport] = useState<string | null>(null);
  const [reportFeedback, setReportFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchAffiliateReports = async () => {
    try {
      const res = await fetch('/api/affiliates/reports', { credentials: 'include' });
      const data = await res.json();
      if (data.success) {
        if (data.reportPreferences) setReportPrefs(data.reportPreferences);
        if (data.summaries) setReportSummaries(data.summaries);
      }
    } catch (err) {
      console.error('Erro ao carregar preferências de relatórios:', err);
    }
  };

  const toggleReportPref = async (key: 'daily' | 'weekly' | 'monthly') => {
    const next = { ...reportPrefs, [key]: !reportPrefs[key] };
    setReportPrefs(next);
    try {
      await fetch('/api/affiliates/reports', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(next),
      });
    } catch (err) {
      console.error('Erro ao salvar preferência de relatório:', err);
    }
  };

  const sendReportNow = async (period: 'daily' | 'weekly' | 'monthly') => {
    setSendingReport(period);
    setReportFeedback(null);
    try {
      const res = await fetch('/api/affiliates/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ period }),
      });
      const data = await res.json();
      if (data.success) {
        setReportFeedback({ type: 'success', text: data.message || 'Relatório enviado para o seu e-mail!' });
      } else {
        setReportFeedback({ type: 'error', text: data.error || 'Erro ao enviar relatório.' });
      }
    } catch {
      setReportFeedback({ type: 'error', text: 'Falha de ligação ao enviar relatório.' });
    } finally {
      setSendingReport(null);
    }
  };

  useEffect(() => {
    if (activeTab === 'performance' && affiliate) {
      fetchAffiliateReports();
    }
  }, [activeTab, affiliate]);

  const fetchAffiliateEvents = async (filterType = eventFilter) => {
    setEventsLoading(true);
    try {
      const qs = filterType && filterType !== 'all' ? `?eventType=${encodeURIComponent(filterType)}&limit=200` : '?limit=200';
      const res = await fetch(`/api/affiliates/track-event${qs}`, { credentials: 'include' });
      const data = await res.json();
      if (data.success) {
        setEventsSummary(data.summary || null);
        setTrafficSources(data.trafficSources || []);
        setTopInterests(data.topInterests || []);
        setRecentFeed(data.recentFeed || []);
        setEventJourneys(data.journeys || []);
      }
    } catch (err) {
      console.error('Erro ao carregar eventos de afiliados:', err);
    } finally {
      setEventsLoading(false);
    }
  };

  useEffect(() => {
    if (affiliate && (activeTab === 'overview' || activeTab === 'events')) {
      fetchAffiliateEvents(activeTab === 'events' ? eventFilter : 'all');
    }
  }, [activeTab, eventFilter, affiliate]);

  const handleSaveFreePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingFreePhone(true);
    setFreePhoneError('');
    setFreePhoneSuccess('');
    try {
      const res = await fetch('/api/affiliates/save-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: freePhoneInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFreePhoneError(data.error || 'Erro ao guardar número.');
        return;
      }
      setFreePhoneSuccess(data.message || 'Número verificado com sucesso!');
      setFreePhoneInput('');
      fetchAffiliateData();
    } catch {
      setFreePhoneError('Erro de ligação ao servidor.');
    } finally {
      setSavingFreePhone(false);
    }
  };

  useEffect(() => {
    fetch('/api/admin/affiliates/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.success && d.settings) {
          setAffiliateSettings({
            defaultCommissionRate: d.settings.defaultCommissionRate ?? 30,
            minPayoutAmount: d.settings.minPayoutAmount ?? 1000,
            allowBalanceCredit: d.settings.allowBalanceCredit ?? true,
          });
        }
      })
      .catch(() => {});
  }, []);

  const handleConvertCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    setConvertingCredit(true);
    setCreditError('');
    setCreditSuccess('');
    try {
      const res = await fetch('/api/affiliates/convert-credit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: Number(creditAmount) }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setCreditError(data.error || 'Erro ao converter saldo.');
        return;
      }
      setCreditSuccess(data.message || 'Saldo convertido em crédito!');
      setCreditAmount('');
      fetchAffiliateData();
      setTimeout(() => {
        setShowCreditModal(false);
        setCreditSuccess('');
      }, 1500);
    } catch {
      setCreditError('Erro de ligação ao servidor.');
    } finally {
      setConvertingCredit(false);
    }
  };



  const [joiningAffiliate, setJoiningAffiliate] = useState(false);
  const [copyProduct, setCopyProduct] = useState<'dominios' | 'emails' | 'sites' | 'hospedagem' | 'cursos'>('dominios');
  const [copyChannel, setCopyChannel] = useState<'whatsapp' | 'social' | 'status' | 'email'>('whatsapp');
  const [copyTargetNiche, setCopyTargetNiche] = useState<string>('');
  const [copyVariantIndex, setCopyVariantIndex] = useState(0);
  const [copiedGeneratedCopy, setCopiedGeneratedCopy] = useState(false);

  const handleJoinAffiliate = async () => {
    if (!acceptedAffiliateTerms) {
      setTermsWarning(true);
      return;
    }

    const userId = session?.user?.id || getUserId(session?.user?.id);
    if (!userId) {
      router.push('/login');
      return;
    }

    setJoiningAffiliate(true);
    try {
      const res = await fetch('/api/affiliates/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', '/dashboard/affiliates?skipVerification=true');
        }
        await fetchAffiliateData();
      } else {
        setErrorMessage(data.error || 'Não foi possível entrar no programa de afiliados.');
      }
    } catch {
      setErrorMessage('Erro de ligação ao servidor. Tente novamente.');
    } finally {
      setJoiningAffiliate(false);
    }
  };

  const fetchAffiliateData = useCallback(async () => {
    // Aguardar o NextAuth resolver a sessão antes de qualquer verificação.
    // Enquanto status === 'loading', session.user ainda é undefined - chamar
    // agora causaria um falso "Erro de Autenticação" transitório.
    if (status === 'loading') return;

    try {
      setLoading(true);
      setErrorMessage('');
      setErrorType('unknown');
      
      // Obter userId da sessão NextAuth (prioridade para login Google)
      const userId = session?.user?.id || getUserId(session?.user?.id);
      
      // Só chegamos aqui depois de status !== 'loading':
      // se userId ainda está vazio, o utilizador realmente não está autenticado.
      if (!userId) {
        setAffiliate(null);
        setErrorMessage('Não foi possível identificar sua conta. Por favor, faça login novamente.');
        setErrorType('auth');
        setLoading(false);
        return;
      }
      
      // Fetch dashboard data (sempre com bypassCache para refletir verificações de pagamento na hora)
      const apiUrl = `/api/affiliates/dashboard?userId=${encodeURIComponent(userId)}&bypassCache=true&_t=${Date.now()}`;
      let dashboardRes = await fetch(apiUrl, { cache: 'no-store' });

      // Compatibilidade: servidores ainda em build anterior sem try/catch de NOT_FOUND no bypassCache devolvem 500 para quem ainda não é afiliado
      if (dashboardRes.status === 500) {
        dashboardRes = await fetch(
          `/api/affiliates/dashboard?userId=${encodeURIComponent(userId)}&_t=${Date.now()}`,
          { cache: 'no-store' }
        );
      }
      
      if (!dashboardRes.ok) {
        setAffiliate(null);
        if (dashboardRes.status === 404) {
          setErrorMessage('Afiliado não encontrado. Você pode se registrar como afiliado abaixo.');
          setErrorType('api');
        } else if (dashboardRes.status === 401) {
          setErrorMessage('Erro de autenticação. Por favor, faça login novamente.');
          setErrorType('auth');
        } else if (dashboardRes.status >= 500) {
          setErrorMessage('Erro no servidor. Tente novamente em alguns minutos.');
          setErrorType('network');
        } else {
          setErrorMessage('Erro ao carregar dados do afiliado. Tente novamente.');
          setErrorType('api');
        }
        setLoading(false);
        return;
      }
      
      const dashboardData = await dashboardRes.json();
      
      if (dashboardData.success && dashboardData.affiliate) {
        setAffiliate(dashboardData.affiliate);
        setStats(dashboardData.stats);
        setCommissions(dashboardData.commissions || []);
        setReferredUsers(dashboardData.referredUsers || []);
        if (Array.isArray(dashboardData.materials) && dashboardData.materials.length > 0) {
          setMaterials(dashboardData.materials);
        }

        // Buscar materiais de marketing atualizados (com link do afiliado preenchido)
        const affCode = dashboardData.affiliate.affiliateCode || '';
        fetch(`/api/affiliates/materials?affiliateCode=${encodeURIComponent(affCode)}&t=${Date.now()}`, {
          cache: 'no-store',
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((matData) => {
            if (matData?.success && Array.isArray(matData.materials)) {
              setMaterials(matData.materials);
            }
          })
          .catch(() => {});

        // Verificar se afiliado tem telefone configurado para pagamentos
        const affiliatePhone = dashboardData.affiliate.payoutDetails?.mpesaPhone;
        const isAlreadyActive = dashboardData.affiliate.status === 'active';
        if (isAlreadyActive || affiliatePhone) {
          if (
            typeof window !== 'undefined' &&
            (window.location.search.includes('skipVerification') || window.location.search.includes('verified'))
          ) {
            window.history.replaceState({}, '', '/dashboard/affiliates');
          }
        } else {
          // Afiliado existe mas não tem telefone - precisa fazer verificação
          // Mas permite acesso se estiver em modo skipVerification
          const skipVerification = new URLSearchParams(window.location.search).get('skipVerification') === 'true';
          if (!skipVerification) {
            setAffiliate(null);
            setErrorMessage('Você já é afiliado, mas precisa verificar seu número de telefone para receber comissões. Realize a verificação de 2 MZN abaixo.');
            setErrorType('api');
          } else {
            // Modo skipVerification - permite acesso mas mantém afiliado sem telefone
            setAffiliate(dashboardData.affiliate);
            setStats(dashboardData.stats);
            setCommissions(dashboardData.commissions || []);
            setErrorMessage(''); // Limpa mensagem de erro
          }
        }
      } else {
        setAffiliate(null);
        setErrorMessage('Afiliado não encontrado. Você pode se registrar como afiliado abaixo.');
        setErrorType('api');
      }
      
      // Fetch performance data
      const performanceUrl = `/api/affiliates/performance?userId=${encodeURIComponent(userId)}&period=${performancePeriod}`;
      const perfRes = await fetch(performanceUrl).catch(() => null);
      
      if (perfRes && perfRes.ok) {
        const perfData = await perfRes.json();
        if (perfData.success) {
          setPerformanceData(perfData.data);
        }
      }
      
      setLoading(false);
    } catch (error) {
      console.error('fetchAffiliateData error:', error);
      setAffiliate(null);
      setErrorMessage('Erro ao carregar dados do afiliado. Verifique sua conexão e tente novamente.');
      setErrorType('network');
      setLoading(false);
    }
  }, [session, performancePeriod, status]);

  useEffect(() => {
    // Não disparar enquanto a sessão ainda está a carregar - aguardar resolução.
    if (status === 'loading') return;
    fetchAffiliateData();
  }, [fetchAffiliateData, status]);

  const shareToSocialMedia = (platform: string) => {
    if (!affiliate) return;
    
    const text = 'Ganhe 30% de comissão com o programa de afiliados da WEHOSTHERE!';
    const url = affiliate.affiliateLink;
    
    let shareUrl = '';
    
    switch (platform) {
      case 'facebook':
        shareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
        break;
      case 'twitter':
        shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
        break;
      case 'linkedin':
        shareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;
        break;
      case 'whatsapp':
        shareUrl = `https://wa.me/?text=${encodeURIComponent(text + ' ' + url)}`;
        break;
      default:
        return;
    }
    
    window.open(shareUrl, '_blank', 'width=600,height=400');
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    soundEffects.playCopySound();
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePayout = () => {
    // Valida se os campos necessários estão preenchidos antes de abrir o modal de segurança
    const userId = session?.user?.id || getUserId(session?.user?.id);
    if (!userId) {
      soundEffects.playErrorSound();
      alert('Erro: Usuário não autenticado');
      return;
    }
    setShowReauthPayout(true);
  };

  const executePayout = async () => {
    try {
      const userId = session?.user?.id || getUserId(session?.user?.id);
      if (!userId) {
        soundEffects.playErrorSound();
        alert('Erro: Usuário não autenticado');
        return;
      }
      
      const response = await fetch('/api/affiliates/payout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          payoutMethod,
          payoutDetails,
        }),
      });

      const data = await response.json();

      if (data.success) {
        soundEffects.playSuccessSound();
        alert('Saque solicitado com sucesso!');
        setShowPayoutModal(false);
        fetchAffiliateData();
      } else {
        soundEffects.playErrorSound();
        alert('Erro ao solicitar saque: ' + data.error);
      }
    } catch (error) {
      soundEffects.playErrorSound();
      alert('Erro ao solicitar saque');
      console.error(error);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('pt-MZ');
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active':
        return 'bg-emerald-100 text-emerald-800';
      case 'pending':
        return 'bg-yellow-100 text-yellow-800';
      case 'suspended':
        return 'bg-red-100 text-red-800';
      case 'approved':
        return 'bg-blue-100 text-blue-800';
      case 'paid':
        return 'bg-emerald-100 text-emerald-800';
      case 'rejected':
        return 'bg-red-100 text-red-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  if (loading || status === 'loading') {
    return <PageLoader text="A carregar o Painel de Afiliados..." />;
  }

  if (!affiliate) {
    return (
      <div className="relative overflow-hidden min-h-screen lg:h-screen bg-[#fcfdf9] flex flex-col px-4 sm:px-6 lg:px-8 py-3 sm:py-4">
        <AnimatedMeshGradient />
        <div className="relative z-10 w-full max-w-7xl mx-auto flex-1 flex flex-col justify-between gap-3 sm:gap-4 min-h-0">
          {/* Top navigation */}
          <div className="shrink-0 flex items-center justify-between">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-700 hover:text-slate-900 bg-white/95 backdrop-blur-sm px-3.5 py-1.5 rounded-xl border border-white/80 shadow-sm transition"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Voltar ao Dashboard</span>
            </Link>
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-white/95 backdrop-blur-sm text-slate-800 border border-white/80 shadow-sm">
              <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
              <span>Programa de Afiliados</span>
            </span>
          </div>

          {/* Genuine auth/network alert only */}
          {errorMessage && (errorType === 'auth' || errorType === 'network') && (
            <div className={`shrink-0 p-2.5 sm:p-3 rounded-2xl border text-xs sm:text-sm flex items-center justify-between shadow-xs ${
              errorType === 'auth' ? 'bg-red-50 border-red-200 text-red-700' : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}>
              <span>{errorMessage}</span>
              {errorType === 'auth' ? (
                <Link href="/login" className="underline font-semibold ml-2">Login</Link>
              ) : (
                <button onClick={() => setErrorMessage('')} className="ml-2 font-bold opacity-70 hover:opacity-100">×</button>
              )}
            </div>
          )}

          {/* Hero Split Card */}
          <div className="flex-1 min-h-0 bg-white/95 backdrop-blur-md rounded-3xl shadow-xl border border-white/80 overflow-hidden grid lg:grid-cols-12">
            {/* Left Content */}
            <div className="lg:col-span-7 p-5 sm:p-7 lg:p-9 flex flex-col justify-center gap-4 min-h-0">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
                  <Rocket className="h-3.5 w-3.5" />
                  <span>Programa Oficial de Afiliados</span>
                </div>

                <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-slate-900 tracking-tight leading-tight">
                  Ganhe <span className="text-emerald-600">30%</span> por cada indicação
                </h1>

                <p className="text-sm sm:text-base text-slate-600 max-w-lg">
                  Partilhe o seu link exclusivo e receba comissões via M-Pesa em cada venda.
                </p>

                {/* 3 Benefit Cards */}
                <div className="grid grid-cols-3 gap-2.5 pt-1">
                  <div className="bg-slate-50 rounded-2xl p-3 border border-slate-200/70 text-center">
                    <Percent className="h-4 w-4 mx-auto text-emerald-600 mb-1" />
                    <span className="block text-sm sm:text-base font-black text-slate-900 leading-tight">30%</span>
                    <span className="block text-[11px] text-slate-500">Comissão</span>
                  </div>
                  <div className="bg-slate-50 rounded-2xl p-3 border border-slate-200/70 text-center">
                    <Share2 className="h-4 w-4 mx-auto text-emerald-600 mb-1" />
                    <span className="block text-sm sm:text-base font-black text-slate-900 leading-tight">Link</span>
                    <span className="block text-[11px] text-slate-500">Instantâneo</span>
                  </div>
                  <div className="bg-slate-50 rounded-2xl p-3 border border-slate-200/70 text-center">
                    <Wallet className="h-4 w-4 mx-auto text-emerald-600 mb-1" />
                    <span className="block text-sm sm:text-base font-black text-slate-900 leading-tight">1.000 MT</span>
                    <span className="block text-[11px] text-slate-500">Saque M-Pesa</span>
                  </div>
                </div>

                {/* Verification Notice */}
                <div className="flex items-center gap-2.5 p-2.5 sm:p-3 bg-slate-50 border border-slate-200/80 rounded-2xl text-slate-700">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                  <p className="leading-snug text-xs font-medium">
                    {errorMessage.includes('já é afiliado')
                      ? 'A sua conta de afiliado já está criada - entre no painel para verificar o seu número quando desejar.'
                      : 'Inscrição gratuita - ative a verificação de pagamentos M-Pesa mais tarde dentro do seu painel.'}
                  </p>
                </div>
              </div>

              {/* Terms Acceptance + Actions */}
              <div className="space-y-2 pt-0.5">
                <label
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs cursor-pointer transition select-none ${
                    termsWarning && !acceptedAffiliateTerms
                      ? 'bg-amber-50 border-amber-400 text-amber-900 ring-2 ring-amber-300/60'
                      : acceptedAffiliateTerms
                      ? 'bg-emerald-50/70 border-emerald-200 text-slate-800'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={acceptedAffiliateTerms}
                    onChange={(e) => {
                      setAcceptedAffiliateTerms(e.target.checked);
                      if (e.target.checked) setTermsWarning(false);
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
                  />
                  <span className="leading-snug">
                    Li e aceito os{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setShowTermsModal(true);
                      }}
                      className="font-bold text-emerald-700 hover:text-emerald-800 underline cursor-pointer"
                    >
                      Termos e Condições
                    </button>{' '}
                    do Programa de Afiliados.
                  </span>
                </label>

                {termsWarning && !acceptedAffiliateTerms && (
                  <p className="text-[11px] font-semibold text-amber-700 px-1">
                    Aceite os Termos e Condições acima para continuar.
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleJoinAffiliate}
                  disabled={joiningAffiliate}
                  className={`btn-cta-orbit group w-full flex items-center justify-center gap-2.5 py-3 px-6 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-extrabold rounded-2xl text-sm sm:text-base shadow-md hover:shadow-lg transition-all cursor-pointer disabled:opacity-60 ${
                    !acceptedAffiliateTerms ? 'opacity-80' : ''
                  }`}
                >
                  <Users className="h-5 w-5" />
                  <span>
                    {joiningAffiliate
                      ? 'A entrar no painel...'
                      : errorMessage.includes('já é afiliado')
                      ? 'Entrar no Painel de Afiliado'
                      : 'Tornar-se Afiliado Gratuitamente'}
                  </span>
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                </button>
              </div>
            </div>

            {/* Right Visual Showcase (afiliadobanner0) */}
            <div className="lg:col-span-5 relative min-h-[220px] lg:min-h-0 h-full bg-amber-400 overflow-hidden">
              <img
                src="/afiliadobanner0.jpg"
                alt="Programa de Afiliados WEHOSTHERE"
                className="w-full h-full object-cover object-center"
              />
              <div className="absolute inset-x-4 bottom-4 bg-white/95 backdrop-blur-md rounded-2xl p-3 border border-white/80 shadow-lg flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center shrink-0">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                </div>
                <div>
                  <p className="text-xs font-extrabold text-slate-900">Pagamentos via M-Pesa</p>
                  <p className="text-[11px] text-slate-600">Vendas e saldo em tempo real</p>
                </div>
              </div>
            </div>
          </div>

          {/* Compact Bottom Strip: Coin Banner + 3 Steps + Shorts Video */}
          <div className="shrink-0 grid lg:grid-cols-12 gap-3 sm:gap-4 items-stretch">
            <div className="lg:col-span-3 relative rounded-2xl overflow-hidden shadow-md border border-white/60 h-24 lg:h-[88px]">
              <img
                src="/afiliadobanner1.jpg"
                alt="Comissões em Meticais"
                className="w-full h-full object-cover object-center"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-slate-950/75 via-slate-950/35 to-transparent flex flex-col justify-center px-4 text-white">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  Saque mínimo
                </span>
                <p className="text-sm font-black leading-tight">
                  1.000 MT
                </p>
              </div>
            </div>

            <div className="lg:col-span-6 bg-white/95 backdrop-blur-md rounded-2xl shadow-sm border border-white/80 p-2.5 sm:p-3 grid sm:grid-cols-3 gap-2 items-center">
              <div className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 border border-slate-100">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-600 text-white text-[11px] font-black shrink-0">1</span>
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-slate-900 leading-tight">Crie a conta</h3>
                  <p className="text-[11px] text-slate-500 truncate">Inscrição gratuita</p>
                </div>
              </div>
              <div className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 border border-slate-100">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-600 text-white text-[11px] font-black shrink-0">2</span>
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-slate-900 leading-tight">Partilhe o link</h3>
                  <p className="text-[11px] text-slate-500 truncate">Redes e WhatsApp</p>
                </div>
              </div>
              <div className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 border border-slate-100">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-600 text-white text-[11px] font-black shrink-0">3</span>
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-slate-900 leading-tight">Receba 30%</h3>
                  <p className="text-[11px] text-slate-500 truncate">Direto no M-Pesa</p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowShortsModal(true)}
              className="lg:col-span-3 relative rounded-2xl overflow-hidden shadow-md border border-white/60 h-24 lg:h-[88px] group cursor-pointer text-left"
            >
              <img
                src="https://i.ytimg.com/vi/XjxmWsELfcA/hqdefault.jpg"
                alt="Assistir vídeo rápido do Programa de Afiliados"
                className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-950/55 to-slate-950/35 flex items-center gap-3 px-4 text-white">
                <div className="w-10 h-10 rounded-full bg-emerald-600 group-hover:bg-emerald-500 flex items-center justify-center shrink-0 shadow-lg transition-transform duration-200 group-hover:scale-110">
                  <Play className="h-4 w-4 text-white fill-white ml-0.5" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 block">
                    Vídeo rápido
                  </span>
                  <p className="text-xs sm:text-sm font-extrabold leading-tight truncate">
                    Como funciona
                  </p>
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Modal Termos e Condições de Afiliados */}
        {showTermsModal && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowTermsModal(false)}
          >
            <div
              className="w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-emerald-600" />
                  <h2 className="text-base font-extrabold text-slate-900">
                    Termos e Condições de Afiliados
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTermsModal(false)}
                  aria-label="Fechar termos"
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer transition"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-5 sm:p-6 max-h-[48vh] overflow-y-auto space-y-3 text-xs sm:text-sm text-slate-600 leading-relaxed">
                <div>
                  <h3 className="font-bold text-slate-900">1. Ativação e Verificação</h3>
                  <p>Para participar, é necessária uma verificação única de 2 MZN para validar o seu número M-Pesa/e-Mola.</p>
                </div>
                <div>
                  <h3 className="font-bold text-slate-900">2. Comissões de 30%</h3>
                  <p>O afiliado recebe 30% sobre vendas confirmadas pelo seu link exclusivo. Compras próprias (auto-indicação) não geram comissão.</p>
                </div>
                <div>
                  <h3 className="font-bold text-slate-900">3. Saques</h3>
                  <p>O saque mínimo é de 1.000 MT, pago via M-Pesa para o número verificado na conta.</p>
                </div>
                <div>
                  <h3 className="font-bold text-slate-900">4. Conduta</h3>
                  <p>É proibido spam, promessas enganosas ou uso indevido da marca WEHOSTHERE. Fraudes resultam na suspensão da conta.</p>
                </div>
                <div>
                  <h3 className="font-bold text-slate-900">5. Atualizações</h3>
                  <p>A WEHOSTHERE reserva-se o direito de ajustar regras ou percentuais mediante aviso prévio no painel.</p>
                </div>
              </div>

              <div className="px-5 sm:px-6 pb-4 pt-1">
                <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <h3 className="font-bold text-emerald-950 text-xs sm:text-sm">Comunidade Oficial no WhatsApp</h3>
                    <p className="text-[11px] sm:text-xs text-emerald-800">Entre no grupo para receber dicas, materiais e suporte direto.</p>
                  </div>
                  <a
                    href="https://chat.whatsapp.com/DKHcQmIHQbADfucTKWDGbf"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold text-center shrink-0 transition"
                  >
                    Entrar no WhatsApp →
                  </a>
                </div>
              </div>

              <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowTermsModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAcceptedAffiliateTerms(true);
                    setTermsWarning(false);
                    setShowTermsModal(false);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition cursor-pointer"
                >
                  Li e Aceito os Termos
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal YouTube Shorts */}
        {showShortsModal && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowShortsModal(false)}
          >
            <div
              className="relative w-full max-w-[360px] bg-slate-900 rounded-3xl overflow-hidden shadow-2xl border border-slate-700/80"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setShowShortsModal(false)}
                aria-label="Fechar vídeo"
                className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full bg-slate-900/80 hover:bg-slate-800 text-white flex items-center justify-center border border-white/15 cursor-pointer transition"
              >
                <X className="h-4 w-4" />
              </button>
              <div className="aspect-[9/16] w-full bg-black">
                <iframe
                  src="https://www.youtube.com/embed/XjxmWsELfcA?autoplay=1&rel=0"
                  title="Programa de Afiliados WEHOSTHERE"
                  className="w-full h-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100">
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-4 sm:p-6 lg:p-8 mb-6">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 sm:gap-4">
            <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
              <Link href="/dashboard" className="flex items-center space-x-1.5 sm:space-x-2 px-2.5 py-1.5 sm:px-4 sm:py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl transition text-xs sm:text-sm font-semibold shadow-sm shrink-0">
                <ArrowLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span>Voltar</span>
              </Link>
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 sm:w-11 sm:h-11 lg:w-12 lg:h-12 bg-gradient-to-br from-primary-500 to-primary-600 rounded-xl flex items-center justify-center shrink-0">
                  <Users className="h-4 w-4 sm:h-5 sm:w-5 lg:h-6 lg:w-6 text-white" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg md:text-xl lg:text-2xl font-bold text-gray-900 whitespace-nowrap leading-tight">Programa de Afiliados</h1>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1 text-xs sm:text-sm text-gray-600">
                    <span>Status:</span>
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold ${getStatusColor(affiliate.status)}`}>
                      {affiliate.status === 'active' ? 'Ativo' : affiliate.status}
                    </span>
                    {affiliate.payoutDetails?.mpesaPhone ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold bg-emerald-100 text-emerald-800">
                        ✓ Telefone Verificado
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold bg-amber-100 text-amber-800">
                        ⚠ Telefone não verificado
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
            <button
              onClick={fetchAffiliateData}
              className="flex items-center justify-center space-x-2 px-4 py-2 sm:px-6 sm:py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl transition text-sm font-semibold shadow-sm shrink-0"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Atualizar</span>
            </button>
          </div>
        </div>

        {/* Push Notification Banner */}
        <AffiliatePushBanner />

        {/* Navigation Tabs */}
        <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-2 mb-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <button
              onClick={() => setActiveTab('overview')}
              className={`flex flex-col items-center justify-center space-y-1 px-3 py-2.5 sm:px-4 sm:py-3 rounded-xl transition font-medium cursor-pointer ${
                activeTab === 'overview' 
                  ? 'bg-gradient-to-r from-primary-500 to-primary-600 text-white shadow-md' 
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Home className="h-4 w-4 sm:h-5 sm:w-5" />
              <span className="text-xs sm:text-sm">Visão Geral</span>
            </button>
            <button
              onClick={() => setActiveTab('leads')}
              className={`flex flex-col items-center justify-center space-y-1 px-3 py-2.5 sm:px-4 sm:py-3 rounded-xl transition font-medium cursor-pointer relative ${
                activeTab === 'leads' 
                  ? 'bg-gradient-to-r from-indigo-500 to-indigo-600 text-white shadow-md' 
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <UserCheck className="h-4 w-4 sm:h-5 sm:w-5" />
              <span className="text-xs sm:text-sm flex items-center space-x-1">
                <span>Contas Criadas</span>
                {referredUsers.length > 0 && (
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${activeTab === 'leads' ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-700'}`}>
                    {referredUsers.length}
                  </span>
                )}
              </span>
            </button>
            <button
              onClick={() => setActiveTab('commissions')}
              className={`flex flex-col items-center justify-center space-y-1 px-3 py-2.5 sm:px-4 sm:py-3 rounded-xl transition font-medium cursor-pointer ${
                activeTab === 'commissions' 
                  ? 'bg-gradient-to-r from-primary-500 to-primary-600 text-white shadow-md' 
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <BarChart3 className="h-4 w-4 sm:h-5 sm:w-5" />
              <span className="text-xs sm:text-sm">Comissões</span>
            </button>
            <button
              onClick={() => setActiveTab('performance')}
              className={`flex flex-col items-center justify-center space-y-1 px-3 py-2.5 sm:px-4 sm:py-3 rounded-xl transition font-medium cursor-pointer ${
                activeTab === 'performance' 
                  ? 'bg-gradient-to-r from-primary-500 to-primary-600 text-white shadow-md' 
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <TrendingUp className="h-4 w-4 sm:h-5 sm:w-5" />
              <span className="text-xs sm:text-sm">Performance</span>
            </button>
            <button
              onClick={() => setActiveTab('materials')}
              className={`flex flex-col items-center justify-center space-y-1 px-3 py-2.5 sm:px-4 sm:py-3 rounded-xl transition font-medium cursor-pointer ${
                activeTab === 'materials' 
                  ? 'bg-gradient-to-r from-primary-500 to-primary-600 text-white shadow-md' 
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Gift className="h-4 w-4 sm:h-5 sm:w-5" />
              <span className="text-xs sm:text-sm">Materiais</span>
            </button>
            <button
              onClick={() => setActiveTab('events')}
              className={`flex flex-col items-center justify-center space-y-1 px-3 py-2.5 sm:px-4 sm:py-3 rounded-xl transition font-medium cursor-pointer ${
                activeTab === 'events'
                  ? 'bg-gradient-to-r from-violet-500 to-violet-600 text-white shadow-md'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Activity className="h-4 w-4 sm:h-5 sm:w-5" />
              <span className="text-xs sm:text-sm flex items-center space-x-1">
                <span>Atividade</span>
                {eventsSummary && eventsSummary.uniqueCheckoutVisitors > 0 && (
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${activeTab === 'events' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-700'}`}>
                    {eventsSummary.uniqueCheckoutVisitors}
                  </span>
                )}
              </span>
            </button>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 md:gap-4 mb-6">
          <div className="bg-gradient-to-br from-emerald-500 to-emerald-600 rounded-2xl shadow-lg p-4 text-white">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-emerald-100 text-xs font-medium mb-1">Saldo Disponível</p>
                <p className="text-lg sm:text-2xl font-bold">
                  {stats?.availableBalance.toLocaleString('pt-MZ')} MZN
                </p>
              </div>
              <Wallet className="h-6 w-6 sm:h-8 sm:w-8 text-emerald-200 shrink-0" />
            </div>
          </div>

          <div className="bg-gradient-to-br from-primary-500 to-primary-600 rounded-2xl shadow-lg p-4 text-white">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-primary-100 text-xs font-medium mb-1">Ganhos Totais</p>
                <p className="text-lg sm:text-2xl font-bold">
                  {stats?.totalEarnings.toLocaleString('pt-MZ')} MZN
                </p>
              </div>
              <DollarSign className="h-6 w-6 sm:h-8 sm:w-8 text-primary-200 shrink-0" />
            </div>
          </div>

          <div className="bg-gradient-to-br from-blue-500 to-blue-600 rounded-2xl shadow-lg p-4 text-white">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-blue-100 text-xs font-medium mb-1">Total Cliques</p>
                <p className="text-lg sm:text-2xl font-bold">
                  {stats?.totalClicks || 0}
                </p>
              </div>
              <Eye className="h-6 w-6 sm:h-8 sm:w-8 text-blue-200 shrink-0" />
            </div>
          </div>

          <div className="bg-gradient-to-br from-indigo-500 to-indigo-600 rounded-2xl shadow-lg p-4 text-white">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-indigo-100 text-xs font-medium mb-1">Contas Criadas</p>
                <p className="text-lg sm:text-2xl font-bold">
                  {stats?.totalReferredUsers || referredUsers.length}
                </p>
              </div>
              <UserPlus className="h-6 w-6 sm:h-8 sm:w-8 text-indigo-200 shrink-0" />
            </div>
          </div>

          <div className="bg-gradient-to-br from-purple-500 to-purple-600 rounded-2xl shadow-lg p-4 text-white col-span-2 sm:col-span-1">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-purple-100 text-xs font-medium mb-1">Vendas / Conversões</p>
                <p className="text-lg sm:text-2xl font-bold">
                  {stats?.totalConversions || 0}
                </p>
              </div>
              <Users className="h-6 w-6 sm:h-8 sm:w-8 text-purple-200 shrink-0" />
            </div>
          </div>
        </div>

        {/* Content based on active tab */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* Funil de Atividade dos Cliques */}
            <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-4 sm:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-gray-900 flex items-center gap-2">
                    <Activity className="h-4 w-4 sm:h-5 sm:w-5 text-violet-600 shrink-0" />
                    <span>Ações dos Seus Visitantes</span>
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Veja em tempo real quem entrou na loja, explorou serviços ou chegou ao checkout pelo seu link.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('events')}
                  className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3 py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 text-violet-700 text-xs font-semibold transition cursor-pointer shrink-0"
                >
                  <span>Ver Jornada Completa</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 sm:p-3.5">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] sm:text-xs font-semibold text-sky-800">Entraram na Loja</span>
                    <ShoppingCart className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-sky-600 shrink-0" />
                  </div>
                  <p className="text-lg sm:text-xl font-bold text-sky-950">
                    {eventsSummary?.uniqueStoreVisitors ?? 0}
                    <span className="text-[11px] font-medium text-sky-700 ml-1">pessoas</span>
                  </p>
                  <p className="text-[11px] text-sky-700/80 mt-0.5">
                    {eventsSummary?.storeVisits ?? 0} {(eventsSummary?.storeVisits ?? 0) === 1 ? 'visita' : 'visitas'} à loja
                  </p>
                </div>

                <div className="rounded-xl border border-cyan-200 bg-cyan-50/70 p-3 sm:p-3.5">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] sm:text-xs font-semibold text-cyan-800">Pesq. Domínios</span>
                    <Sparkles className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-cyan-600 shrink-0" />
                  </div>
                  <p className="text-lg sm:text-xl font-bold text-cyan-950">
                    {eventsSummary?.uniqueDomainSearchers ?? 0}
                    <span className="text-[11px] font-medium text-cyan-700 ml-1">pessoas</span>
                  </p>
                  <p className="text-[11px] text-cyan-700/80 mt-0.5">
                    {eventsSummary?.domainSearches ?? 0} {(eventsSummary?.domainSearches ?? 0) === 1 ? 'pesquisa' : 'pesquisas'}
                  </p>
                </div>

                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 sm:p-3.5">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] sm:text-xs font-semibold text-indigo-800">Viram Serviços</span>
                    <Eye className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-indigo-600 shrink-0" />
                  </div>
                  <p className="text-lg sm:text-xl font-bold text-indigo-950">
                    {eventsSummary?.uniqueProductVisitors ?? 0}
                    <span className="text-[11px] font-medium text-indigo-700 ml-1">pessoas</span>
                  </p>
                  <p className="text-[11px] text-indigo-700/80 mt-0.5">
                    {eventsSummary?.productViews ?? 0} {(eventsSummary?.productViews ?? 0) === 1 ? 'visualização' : 'visualizações'}
                  </p>
                </div>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 sm:p-3.5">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] sm:text-xs font-semibold text-emerald-800">No Carrinho</span>
                    <CheckCircle2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-emerald-600 shrink-0" />
                  </div>
                  <p className="text-lg sm:text-xl font-bold text-emerald-950">
                    {eventsSummary?.uniqueCartVisitors ?? 0}
                    <span className="text-[11px] font-medium text-emerald-700 ml-1">pessoas</span>
                  </p>
                  <p className="text-[11px] text-emerald-700/80 mt-0.5">
                    {eventsSummary?.addToCarts ?? 0} {(eventsSummary?.addToCarts ?? 0) === 1 ? 'adição' : 'adições'} ao carrinho
                  </p>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 sm:p-3.5 col-span-2 sm:col-span-1">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] sm:text-xs font-semibold text-amber-800">Foram ao Checkout</span>
                    <CreditCard className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-amber-600 shrink-0" />
                  </div>
                  <p className="text-lg sm:text-xl font-bold text-amber-950">
                    {eventsSummary?.uniqueCheckoutVisitors ?? 0}
                    <span className="text-[11px] font-medium text-amber-700 ml-1">pessoas</span>
                  </p>
                  <p className="text-[11px] text-amber-700/80 mt-0.5">
                    {eventsSummary?.checkoutStarts ?? 0} {(eventsSummary?.checkoutStarts ?? 0) === 1 ? 'vez' : 'vezes'} no checkout
                  </p>
                </div>
              </div>

              {/* Funil Visual com Percentagens + Meta de Saque */}
              {(() => {
                const totalClicksBase = Math.max(stats?.totalClicks || 0, eventsSummary?.linkClicks || 0, eventsSummary?.uniqueSessions || 0);
                const pct = (val: number) => (totalClicksBase > 0 ? Math.min(100, Math.round((val / totalClicksBase) * 100)) : 0);
                const storePct = pct(eventsSummary?.uniqueStoreVisitors ?? 0);
                const checkoutPct = pct(eventsSummary?.uniqueCheckoutVisitors ?? 0);
                const salesPct = pct(stats?.totalConversions || eventsSummary?.purchases || 0);
                const minPayout = affiliateSettings.minPayoutAmount || 1000;
                const availBal = stats?.availableBalance || 0;
                const payoutProgress = Math.min(100, Math.round((availBal / minPayout) * 100));
                const remainingForPayout = Math.max(0, minPayout - availBal);

                return (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mt-4 pt-4 border-t border-gray-100">
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                      <p className="text-xs font-bold text-slate-800 mb-2.5 flex items-center justify-between">
                        <span>Funil de Conversão</span>
                        <span className="text-[11px] font-normal text-slate-500">Base: {totalClicksBase} cliques</span>
                      </p>
                      <div className="space-y-2">
                        {[
                          { label: 'Cliques', value: totalClicksBase, percent: totalClicksBase > 0 ? 100 : 0, color: 'bg-blue-500' },
                          { label: 'Entraram na Loja', value: eventsSummary?.uniqueStoreVisitors ?? 0, percent: storePct, color: 'bg-sky-500' },
                          { label: 'Chegaram ao Checkout', value: eventsSummary?.uniqueCheckoutVisitors ?? 0, percent: checkoutPct, color: 'bg-amber-500' },
                          { label: 'Vendas Concluídas', value: stats?.totalConversions || eventsSummary?.purchases || 0, percent: salesPct, color: 'bg-emerald-500' },
                        ].map((step) => (
                          <div key={step.label}>
                            <div className="flex items-center justify-between text-[11px] mb-0.5">
                              <span className="text-slate-700 font-medium">{step.label}</span>
                              <span className="text-slate-600 font-semibold">{step.value} ({step.percent}%)</span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                              <div className={`h-full rounded-full transition-all duration-500 ${step.color}`} style={{ width: `${step.percent}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-200/80 p-3.5 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <p className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                            <Rocket className="h-3.5 w-3.5 text-emerald-600" />
                            <span>Meta do Próximo Saque</span>
                          </p>
                          <span className="text-xs font-bold text-emerald-700">{payoutProgress}%</span>
                        </div>
                        <p className="text-[11px] text-emerald-800/80">
                          {remainingForPayout === 0
                            ? '🎉 Parabéns! Já atingiu o mínimo e pode solicitar o seu saque.'
                            : `Faltam ${remainingForPayout.toLocaleString('pt-MZ')} MZN para atingir o saque mínimo de ${minPayout.toLocaleString('pt-MZ')} MZN.`}
                        </p>
                      </div>
                      <div className="mt-3">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-900 mb-1">
                          <span>{availBal.toLocaleString('pt-MZ')} MZN</span>
                          <span>{minPayout.toLocaleString('pt-MZ')} MZN</span>
                        </div>
                        <div className="w-full h-2.5 bg-emerald-200/80 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full transition-all duration-500"
                            style={{ width: `${payoutProgress}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Feed Ao Vivo + Origem dos Cliques + Interesses Mais Procurados */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mt-3">
                {/* Feed Ao Vivo */}
                <div className="rounded-xl border border-gray-200 bg-white p-3.5">
                  <div className="flex items-center justify-between mb-2.5">
                    <h4 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      <span>Feed Ao Vivo</span>
                    </h4>
                    <span className="text-[10px] text-gray-400">Últimas ações</span>
                  </div>
                  {recentFeed.length === 0 ? (
                    <p className="text-xs text-gray-400 py-3 text-center">Ainda sem ações recentes.</p>
                  ) : (
                    <div className="space-y-2">
                      {recentFeed.slice(0, 5).map((item) => {
                        const diffMin = Math.max(0, Math.floor((Date.now() - new Date(item.createdAt).getTime()) / 60000));
                        const relTime =
                          diffMin < 1 ? 'agora' :
                          diffMin < 60 ? `há ${diffMin} min` :
                          diffMin < 1440 ? `há ${Math.floor(diffMin / 60)}h` :
                          `há ${Math.floor(diffMin / 1440)}d`;
                        return (
                          <div key={item._id} className="flex items-start justify-between gap-2 text-[11px] pb-1.5 border-b border-gray-100 last:border-0 last:pb-0">
                            <div className="min-w-0">
                              <span className="font-semibold text-gray-900">{item.visitorLabel}</span>{' '}
                              <span className="text-gray-600">{item.actionLabel}</span>
                              {item.productName ? (
                                <span className="text-violet-700 font-medium"> ({item.productName})</span>
                              ) : null}
                            </div>
                            <span className="text-[10px] text-gray-400 whitespace-nowrap shrink-0">{relTime}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Origem dos Cliques */}
                <div className="rounded-xl border border-gray-200 bg-white p-3.5">
                  <div className="flex items-center justify-between mb-2.5">
                    <h4 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                      <Share2 className="h-3.5 w-3.5 text-blue-600" />
                      <span>Origem dos Cliques</span>
                    </h4>
                    <span className="text-[10px] text-gray-400">Canais</span>
                  </div>
                  {trafficSources.length === 0 ? (
                    <p className="text-xs text-gray-400 py-3 text-center">Os canais aparecerão com os próximos cliques.</p>
                  ) : (
                    <div className="space-y-2">
                      {trafficSources.map((src) => (
                        <div key={src.source} className="flex items-center justify-between text-xs pb-1.5 border-b border-gray-100 last:border-0 last:pb-0">
                          <span className="font-semibold text-gray-800">{src.source}</span>
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold">
                              {src.clicks} {src.clicks === 1 ? 'clique' : 'cliques'}
                            </span>
                            {src.checkouts > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold">
                                {src.checkouts} checkout
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Serviços/Produtos Mais Procurados */}
                <div className="rounded-xl border border-gray-200 bg-white p-3.5">
                  <div className="flex items-center justify-between mb-2.5">
                    <h4 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                      <TrendingUp className="h-3.5 w-3.5 text-indigo-600" />
                      <span>Mais Procurados</span>
                    </h4>
                    <span className="text-[10px] text-gray-400">Interesse</span>
                  </div>
                  {topInterests.length === 0 ? (
                    <p className="text-xs text-gray-400 py-3 text-center">Ainda sem dados de interesse registados.</p>
                  ) : (
                    <div className="space-y-2">
                      {topInterests.map((interest) => (
                        <div key={interest.label} className="flex items-center justify-between text-xs pb-1.5 border-b border-gray-100 last:border-0 last:pb-0">
                          <span className="font-medium text-gray-800 truncate pr-2">{interest.label}</span>
                          <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-semibold whitespace-nowrap shrink-0">
                            {interest.count}x ({interest.uniqueVisitors} {interest.uniqueVisitors === 1 ? 'pessoa' : 'pessoas'})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Acesso Rápido: Drive Oficial de Materiais (Copies, VSL & Tutoriais) */}
            <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 rounded-2xl shadow-lg p-4 sm:p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-sm flex items-center justify-center shrink-0">
                  <Download className="h-5 w-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold leading-tight">
                    Drive Completo de Materiais (Copies, VSLs &amp; Tutoriais)
                  </h3>
                  <p className="text-xs text-blue-100 mt-0.5">
                    Aceda a todos os textos prontos, scripts, vídeos VSL e tutoriais exclusivos para vender mais.
                  </p>
                </div>
              </div>
              <a
                href="https://drive.google.com/drive/folders/1lPGXCLYmS4N16uoB6okoWZ1xmx5Gsweq?usp=drive_link"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-white hover:bg-blue-50 text-indigo-700 font-bold text-xs sm:text-sm rounded-xl shadow-sm transition shrink-0"
              >
                <span>Abrir Google Drive</span>
                <ArrowUpRight className="h-4 w-4" />
              </a>
            </div>

            {/* Affiliate Link */}
            <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-8">
              <div className="flex items-center space-x-3 mb-4">
                <div className="w-10 h-10 bg-gradient-to-br from-primary-500 to-primary-600 rounded-lg flex items-center justify-center">
                  <Link2 className="h-5 w-5 text-white" />
                </div>
                <h3 className="text-xl font-bold text-gray-900">Seu Link de Nhonga</h3>
              </div>
              
              {/* Informação sobre recebimento de comissões */}
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-6">
                <div className="flex items-start space-x-3">
                  <div className="flex-shrink-0">
                    <Phone className="h-5 w-5 text-blue-600 mt-0.5" />
                  </div>
                  <div className="flex-1">
                    <h4 className="text-sm font-bold text-blue-900 mb-2 flex items-center gap-1.5">
                      <Wallet className="h-4 w-4 text-blue-600" />
                      Recebimento de Comissões
                    </h4>
                    <p className="text-xs text-blue-800 leading-relaxed">
                      Você receberá suas comissões através do número configurado abaixo.
                      Quando atingir <strong>1.000 MZN</strong> em saldo disponível, poderá solicitar o saque.
                    </p>
                  </div>
                </div>
              </div>
              
              {/* Número de telefone configurado para comissões */}
              <div className="bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-xl p-6 mb-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-3">
                    <div className="w-12 h-12 bg-emerald-600 rounded-xl flex items-center justify-center">
                      <Phone className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-emerald-900">Número para Comissões</h4>
                      <p className="text-xs text-emerald-700">Número M-Pesa configurado para receber pagamentos</p>
                    </div>
                  </div>
                  {affiliate.payoutDetails?.mpesaPhone ? (
                    <div className="text-right">
                      <div className="text-lg font-bold text-emerald-900 font-mono">
                        {affiliate.payoutDetails?.mpesaPhone}
                      </div>
                      <span className="text-xs text-emerald-600">✓ Verificado</span>
                    </div>
                  ) : (
                    <div className="text-right">
                      <div className="text-sm font-medium text-amber-700">
                        Não configurado
                      </div>
                      <span className="text-xs text-amber-600">⚠ Pendente</span>
                    </div>
                  )}
                </div>
                
                {!affiliate.payoutDetails?.mpesaPhone && (affiliate.addedByAdmin || affiliate.status === 'active') && (
                  <form onSubmit={handleSaveFreePhone} className="mt-4 pt-4 border-t border-emerald-200">
                    <p className="text-xs font-semibold text-emerald-900 mb-2">
                      A sua conta foi ativada pelo Administrador - insira o seu número M-Pesa para verificação gratuita (sem taxa):
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="tel"
                        required
                        value={freePhoneInput}
                        onChange={(e) => setFreePhoneInput(e.target.value)}
                        placeholder="Ex: 841234567"
                        className="flex-1 px-3.5 py-2 bg-white border border-emerald-300 rounded-xl text-sm text-gray-900 focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                      />
                      <button
                        type="submit"
                        disabled={savingFreePhone}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-semibold transition disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        {savingFreePhone ? 'A guardar...' : 'Verificar Número (Sem Taxa)'}
                      </button>
                    </div>
                    {freePhoneError && (
                      <p className="text-xs text-red-600 mt-2">{freePhoneError}</p>
                    )}
                    {freePhoneSuccess && (
                      <p className="text-xs text-emerald-700 font-semibold mt-2">{freePhoneSuccess}</p>
                    )}
                  </form>
                )}

                {affiliate.payoutDetails?.mpesaPhone && (
                  <div className="mt-4 pt-4 border-t border-emerald-200">
                    <p className="text-xs text-emerald-700">
                      <strong>⚠️ Nota:</strong> Se quiser mudar este número no futuro, precisará pagar uma taxa de <strong>2 MZN</strong> para o novo número ser verificado (teste de segurança).
                    </p>
                  </div>
                )}
              </div>
              
              {/* Mostrar link apenas se telefone estiver verificado */}
              {affiliate.status === 'active' || affiliate.payoutDetails?.mpesaPhone ? (
                <>
                  {/* Gerador de Links Diretos por Produto + QR Code */}
                  {(() => {
                    const targetLink =
                      selectedServicePath === '/'
                        ? affiliate.affiliateLink
                        : `${affiliate.affiliateLink}?to=${encodeURIComponent(selectedServicePath)}`;
                    return (
                      <>
                        <div className="mb-3 flex flex-col sm:flex-row sm:items-center gap-2">
                          <label className="text-xs font-semibold text-gray-600 shrink-0">
                            Destino do Link:
                          </label>
                          <select
                            value={selectedServicePath}
                            onChange={(e) => setSelectedServicePath(e.target.value)}
                            className="px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-medium text-gray-800 focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                          >
                            <option value="/">Página Inicial (Geral)</option>
                            <option value="/hospedagem">Hospedagem de Sites</option>
                            <option value="/email-corporativo">Email Corporativo</option>
                            <option value="/dominios">Registo de Domínios</option>
                            <option value="/academy">Academia Web (Cursos)</option>
                            <option value="/ai-website-builder">Criador de Sites com IA</option>
                            <option value="/loja-online">Loja Online + M-Pesa</option>
                            <option value="/systems">Sistemas Prontos</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => setShowQrCode((v) => !v)}
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition cursor-pointer"
                          >
                            <span>{showQrCode ? 'Ocultar QR Code' : 'Ver QR Code'}</span>
                          </button>
                        </div>

                        <div className="flex flex-col md:flex-row md:items-center space-y-3 md:space-y-0 md:space-x-3 mb-4">
                          <input
                            type="text"
                            value={targetLink}
                            readOnly
                            className="flex-1 px-5 py-4 bg-gradient-to-r from-gray-50 to-gray-100 border-2 border-gray-200 rounded-xl text-gray-700 font-mono text-sm"
                          />
                          <button
                            onClick={() => copyToClipboard(targetLink)}
                            className="flex items-center justify-center space-x-2 px-6 py-4 bg-gradient-to-r from-primary-500 to-primary-600 text-white rounded-xl hover:from-primary-600 hover:to-primary-700 transition font-semibold shadow-lg cursor-pointer"
                          >
                            {copied ? <CheckCircle2 className="h-5 w-5" /> : <Copy className="h-5 w-5" />}
                            <span>{copied ? 'Copiado!' : 'Copiar'}</span>
                          </button>
                        </div>

                        {showQrCode && (
                          <div className="mb-4 p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row items-center gap-4">
                            <img
                              src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(targetLink)}`}
                              alt="QR Code do Link de Afiliado"
                              className="w-32 h-32 rounded-lg border border-white shadow-sm bg-white p-1"
                            />
                            <div className="text-center sm:text-left">
                              <h4 className="text-sm font-bold text-slate-900">QR Code de Parceiro</h4>
                              <p className="text-xs text-slate-600 mt-1 mb-3">
                                Partilhe este QR Code em cartões de visita, propostas ou WhatsApp. Qualquer leitura regista automaticamente o seu código.
                              </p>
                              <a
                                href={`https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=${encodeURIComponent(targetLink)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                download={`qrcode-${affiliate.affiliateCode}.png`}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Abrir / Baixar QR Code HD</span>
                              </a>
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}
                  
                  {/* Social Media Share Buttons */}
                  <div className="flex flex-wrap items-center gap-2 pt-4 border-t border-gray-200">
                    <span className="text-sm font-medium text-gray-600 w-full md:w-auto">Compartilhar:</span>
                    <button
                      onClick={() => shareToSocialMedia('facebook')}
                      className="flex-1 md:flex-none flex items-center justify-center space-x-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
                      title="Compartilhar no Facebook"
                    >
                      <Facebook className="h-4 w-4" />
                      <span className="text-sm">Facebook</span>
                    </button>
                    <button
                      onClick={() => shareToSocialMedia('twitter')}
                      className="flex-1 md:flex-none flex items-center justify-center space-x-2 px-4 py-2 bg-sky-500 text-white rounded-lg hover:bg-sky-600 transition"
                      title="Compartilhar no Twitter"
                    >
                      <Twitter className="h-4 w-4" />
                      <span className="text-sm">Twitter</span>
                    </button>
                    <button
                      onClick={() => shareToSocialMedia('linkedin')}
                      className="flex-1 md:flex-none flex items-center justify-center space-x-2 px-4 py-2 bg-blue-700 text-white rounded-lg hover:bg-blue-800 transition"
                      title="Compartilhar no LinkedIn"
                    >
                      <Linkedin className="h-4 w-4" />
                      <span className="text-sm">LinkedIn</span>
                    </button>
                    <button
                      onClick={() => shareToSocialMedia('whatsapp')}
                      className="flex-1 md:flex-none flex items-center justify-center space-x-2 px-4 py-2 bg-green-500 text-white rounded-lg hover:bg-green-600 transition"
                      title="Compartilhar no WhatsApp"
                    >
                      <Mail className="h-4 w-4" />
                      <span className="text-sm">WhatsApp</span>
                    </button>
                  </div>
                  <p className="text-gray-600 mt-4 flex items-center space-x-2">
                    <Share2 className="h-4 w-4 text-primary-600" />
                    <span>Compartilhe este link para ganhar 30% de comissão em cada venda!</span>
                  </p>
                </>
              ) : (
                <div className="bg-amber-50 border-2 border-amber-200 rounded-xl p-6 text-center">
                  <svg className="w-12 h-12 text-amber-500 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                  <h4 className="text-lg font-bold text-amber-800 mb-2">Link de Afiliado Indisponível</h4>
                  <p className="text-sm text-amber-700 mb-4">
                    Seu link de afiliado só aparecerá após verificar seu número de telefone com pagamento de 2 MZN.
                  </p>
                  
                  {/* Informação sobre recebimento de comissões */}
                  <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-4 text-left">
                    <div className="flex items-start space-x-3">
                      <div className="flex-shrink-0">
                        <Phone className="h-5 w-5 text-blue-600 mt-0.5" />
                      </div>
                      <div className="flex-1">
                        <h4 className="text-sm font-bold text-blue-900 mb-2 flex items-center gap-1.5">
                          <Wallet className="h-4 w-4 text-blue-600" />
                          Recebimento de Comissões
                        </h4>
                        <p className="text-xs text-blue-800 leading-relaxed">
                          Após verificar seu telefone, você receberá suas comissões através desse número quando atingir <strong>1.000 MZN</strong> em saldo disponível.
                        </p>
                        <p className="text-xs text-blue-700 mt-2 border-t border-blue-200 pt-2 flex items-center gap-1">
                          <strong className="inline-flex items-center gap-1 text-amber-700">
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                            Importante:
                          </strong> Se quiser mudar este número no futuro, precisará pagar uma taxa de <strong>2 MZN</strong> para o novo número ser verificado (teste de segurança).
                        </p>
                      </div>
                    </div>
                  </div>
                  
                  <Link
                    href={`/checkout?service=affiliate_verification&amount=2&duration=1&domain=affiliate&userId=${encodeURIComponent(session?.user?.id || getUserId(session?.user?.id) || '')}`}
                    className="inline-flex items-center space-x-2 px-6 py-3 bg-gradient-to-r from-primary-600 to-primary-700 text-white rounded-xl hover:from-primary-700 hover:to-primary-800 transition font-semibold"
                  >
                    <Users className="h-4 w-4" />
                    <span>Verificar Telefone - 2 MZN</span>
                  </Link>
                </div>
              )}
            </div>

            {/* Payout Button */}
            {/* Payout & Credit Conversion Bar */}
            {stats && stats.availableBalance >= 50 && (
              <div className="bg-gradient-to-r from-emerald-500 to-teal-600 rounded-2xl shadow-xl p-6 sm:p-8 text-white">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div>
                    <h3 className="text-xl font-bold mb-1">
                      {stats.availableBalance >= affiliateSettings.minPayoutAmount
                        ? '🎉 Você tem saldo disponível para saque!'
                        : '💡 Saldo disponível de comissões'}
                    </h3>
                    <p className="text-emerald-100 text-sm">
                      Saldo disponível: <strong>{stats.availableBalance.toLocaleString('pt-MZ')} MZN</strong>
                      {stats.availableBalance < affiliateSettings.minPayoutAmount && (
                        <span> (Saque a partir de {affiliateSettings.minPayoutAmount.toLocaleString('pt-MZ')} MZN ou converta já em crédito!)</span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {affiliateSettings.allowBalanceCredit && (
                      <button
                        type="button"
                        onClick={() => {
                          setCreditError('');
                          setCreditSuccess('');
                          setCreditAmount(String(Math.floor(stats.availableBalance)));
                          setShowCreditModal(true);
                        }}
                        className="flex items-center space-x-2 bg-emerald-950/30 hover:bg-emerald-950/50 border border-white/30 text-white px-5 py-3.5 rounded-xl transition font-semibold cursor-pointer text-sm"
                      >
                        <Sparkles className="h-4 w-4" />
                        <span>Converter em Crédito WeHostHere</span>
                      </button>
                    )}
                    {stats.availableBalance >= affiliateSettings.minPayoutAmount && (
                      <button
                        onClick={() => setShowPayoutModal(true)}
                        className="flex items-center space-x-2 bg-white text-emerald-600 px-6 py-3.5 rounded-xl hover:bg-emerald-50 transition font-semibold shadow-lg cursor-pointer text-sm"
                      >
                        <Wallet className="h-4 w-4" />
                        <span>Solicitar Saque</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Modal: Converter Saldo em Crédito */}
            {showCreditModal && stats && (
              <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
                <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 text-gray-900">
                  <h3 className="text-lg font-bold mb-2">Converter Saldo em Crédito WeHostHere</h3>
                  <p className="text-xs text-gray-600 mb-4">
                    Use o seu saldo de comissões (mínimo 50 MZN) como crédito na sua conta para pagar domínios, hospedagem ou renovações. Saldo disponível: <strong>{stats.availableBalance.toLocaleString('pt-MZ')} MZN</strong>.
                  </p>
                  <form onSubmit={handleConvertCredit} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">Valor a converter (MZN)</label>
                      <input
                        type="number"
                        min={50}
                        max={stats.availableBalance}
                        required
                        value={creditAmount}
                        onChange={(e) => setCreditAmount(e.target.value)}
                        className="w-full px-3.5 py-2 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    {creditError && (
                      <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">{creditError}</div>
                    )}
                    {creditSuccess && (
                      <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-700 font-semibold">{creditSuccess}</div>
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowCreditModal(false)}
                        className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-xl cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={convertingCredit}
                        className="px-4 py-2 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl disabled:opacity-50 cursor-pointer"
                      >
                        {convertingCredit ? 'A converter...' : 'Confirmar Conversão'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB: Leads / Contas Criadas */}
        {activeTab === 'leads' && (
          <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-4 md:p-8">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 bg-gradient-to-br from-indigo-500 to-indigo-600 rounded-xl flex items-center justify-center text-white shadow-md">
                  <UserCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-lg md:text-xl font-bold text-gray-900">Contas Criadas (Leads Indicados)</h3>
                  <p className="text-xs text-gray-500">Utilizadores que criaram conta na plataforma através do seu link</p>
                </div>
              </div>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-3 py-1.5 rounded-xl">
                  {referredUsers.length} {referredUsers.length === 1 ? 'conta vinculada' : 'contas vinculadas'}
                </span>
              </div>
            </div>

            {/* Explanatory Banner */}
            <div className="bg-gradient-to-r from-indigo-50 via-blue-50 to-indigo-50 border border-indigo-100 rounded-xl p-4 mb-6">
              <div className="flex items-start space-x-3">
                <Sparkles className="h-5 w-5 text-indigo-600 shrink-0 mt-0.5" />
                <div className="text-xs text-indigo-900 leading-relaxed">
                  <strong>Como funciona:</strong> Todas as contas criadas pelo seu link ficam vinculadas a si por <strong>30 dias</strong>. Assim que qualquer um destes clientes contratar um plano de hospedagem, domínio, sistema ou site, receberá automaticamente <strong>30% de comissão</strong>!
                </div>
              </div>
            </div>

            {referredUsers.length === 0 ? (
              <div className="text-center py-12 border-2 border-dashed border-gray-200 rounded-2xl p-6">
                <div className="w-16 h-16 bg-indigo-50 text-indigo-500 rounded-2xl flex items-center justify-center mx-auto mb-4">
                  <UserPlus className="h-8 w-8" />
                </div>
                <h4 className="text-base font-bold text-gray-900 mb-1">Nenhuma conta criada ainda</h4>
                <p className="text-xs sm:text-sm text-gray-500 max-w-md mx-auto mb-6">
                  Partilhe o seu link de afiliado no WhatsApp e redes sociais para atrair os seus primeiros utilizadores.
                </p>
                {affiliate?.affiliateLink && (
                  <button
                    onClick={() => copyToClipboard(affiliate.affiliateLink)}
                    className="inline-flex items-center space-x-2 px-5 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-bold text-xs sm:text-sm transition shadow-md cursor-pointer"
                  >
                    {copied ? <CheckCircle2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    <span>{copied ? 'Link Copiado!' : 'Copiar Link de Divulgação'}</span>
                  </button>
                )}
              </div>
            ) : (() => {
              const onlineNowCount = referredUsers.filter((u) => u.isOnline).length;
              const activeWeekCount = referredUsers.filter((u) => (u.visits7d || 0) > 0 || u.isOnline).length;
              const hotUnconvertedCount = referredUsers.filter((u) => u.isHotLead).length;
              const convertedCount = referredUsers.filter((u) => u.hasConverted).length;

              const filteredLeads = referredUsers.filter((u) => {
                if (leadsFilter === 'online') return !!u.isOnline;
                if (leadsFilter === 'hot') return u.temperature === 'hot' || !!u.isHotLead;
                if (leadsFilter === 'unconverted') return !u.hasConverted;
                if (leadsFilter === 'converted') return u.hasConverted;
                return true;
              });

              const formatLastSeen = (iso?: string | null) => {
                if (!iso) return 'Sem registo';
                const diffMin = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
                if (diffMin < 5) return 'Online agora';
                if (diffMin < 60) return `há ${diffMin} min`;
                if (diffMin < 1440) return `há ${Math.floor(diffMin / 60)}h`;
                const days = Math.floor(diffMin / 1440);
                return days === 1 ? 'ontem' : `há ${days} dias`;
              };

              const handleCopyFollowUp = (u: ReferredUser) => {
                const firstName = (u.name || '').split(' ')[0] || 'Olá';
                const affUrl = affiliate?.affiliateLink || (affiliate?.affiliateCode ? `https://www.wehosthere.com/ref/${affiliate.affiliateCode}` : 'https://www.wehosthere.com');
                const areaHint = u.lastArea && u.lastArea !== 'Página Inicial' && u.lastArea !== 'Painel do Cliente'
                  ? ` na secção de ${u.lastArea}`
                  : '';
                const msg = `Olá ${firstName}! Vi que criou a sua conta na WEHOSTHERE e esteve a explorar${areaHint}. Posso ajudar a ativar o seu serviço ou tirar alguma dúvida? Pode concluir diretamente aqui: ${affUrl}`;
                navigator.clipboard.writeText(msg).then(() => {
                  setCopiedFollowUpId(u.id);
                  setTimeout(() => setCopiedFollowUpId((cur) => (cur === u.id ? null : cur)), 2500);
                }).catch(() => {});
              };

              return (
                <div className="space-y-4">
                  {/* Mini-Resumo de Atividade */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                      <p className="text-[11px] font-semibold text-emerald-800 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <span>Online Agora</span>
                      </p>
                      <p className="text-xl font-bold text-emerald-950 mt-0.5">{onlineNowCount}</p>
                    </div>
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                      <p className="text-[11px] font-semibold text-blue-800">Ativos (7 dias)</p>
                      <p className="text-xl font-bold text-blue-950 mt-0.5">{activeWeekCount}</p>
                    </div>
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                      <p className="text-[11px] font-semibold text-amber-800">Quentes sem Compra</p>
                      <p className="text-xl font-bold text-amber-950 mt-0.5">{hotUnconvertedCount}</p>
                    </div>
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3">
                      <p className="text-[11px] font-semibold text-indigo-800">Já Compraram</p>
                      <p className="text-xl font-bold text-indigo-950 mt-0.5">{convertedCount}</p>
                    </div>
                  </div>

                  {/* Filtros Rápidos */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { id: 'all', label: `Todos (${referredUsers.length})` },
                      { id: 'online', label: `Online agora (${onlineNowCount})` },
                      { id: 'hot', label: `Mais ativos (${referredUsers.filter((u) => u.temperature === 'hot' || u.isHotLead).length})` },
                      { id: 'unconverted', label: `Sem compra (${referredUsers.length - convertedCount})` },
                      { id: 'converted', label: `Convertidos (${convertedCount})` },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setLeadsFilter(f.id as any)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                          leadsFilter === f.id
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  {filteredLeads.length === 0 ? (
                    <div className="text-center py-8 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs text-slate-500">
                      Nenhum cliente encontrado neste filtro.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {filteredLeads.map((user) => (
                        <div
                          key={user.id}
                          className={`rounded-xl border p-3.5 sm:p-4 transition ${
                            user.isOnline
                              ? 'border-emerald-300 bg-emerald-50/30'
                              : user.isHotLead
                              ? 'border-amber-200 bg-amber-50/20'
                              : 'border-gray-200 bg-white hover:border-indigo-200'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="relative shrink-0">
                                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500 to-primary-600 text-white font-bold text-xs flex items-center justify-center shadow-xs">
                                  {user.name.charAt(0).toUpperCase()}
                                </div>
                                <span
                                  className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${
                                    user.isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-gray-300'
                                  }`}
                                  title={user.isOnline ? 'Online agora' : 'Offline'}
                                />
                              </div>

                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-bold text-gray-900 truncate">{user.name}</span>
                                  {user.isOnline ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                      Online agora
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-gray-100 text-gray-600">
                                      Visto {formatLastSeen(user.lastSeenAt)}
                                    </span>
                                  )}
                                  {user.temperature === 'hot' && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-orange-800">
                                      🔥 Muito Ativo
                                    </span>
                                  )}
                                  {user.temperature === 'warm' && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-100 text-sky-800">
                                      Ativo
                                    </span>
                                  )}
                                  {user.temperature === 'cold' && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-500">
                                      Inativo
                                    </span>
                                  )}
                                  {user.isHotLead && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                      🎯 Quente para Comprar
                                    </span>
                                  )}
                                </div>

                                <p className="font-mono text-[11px] text-gray-500 truncate mt-0.5">{user.email}</p>

                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[11px] text-gray-600">
                                  <span>
                                    Última área: <strong className="text-gray-800">{user.lastArea || 'Página Inicial'}</strong>
                                  </span>
                                  <span>
                                    Acessos (30d): <strong className="text-indigo-700">{user.visits30d ?? 0}</strong>
                                  </span>
                                  <span>
                                    Plano: <strong className="capitalize text-gray-800">{user.plan === 'none' ? 'Sem Plano' : user.plan}</strong>
                                  </span>
                                  <span className="text-gray-400">
                                    Registo: {new Date(user.createdAt).toLocaleDateString('pt-MZ', { day: '2-digit', month: 'short', year: 'numeric' })}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap sm:flex-col items-center sm:items-end gap-2 shrink-0">
                              {user.hasConverted ? (
                                <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                  <span>🎉 Compra Realizada</span>
                                </span>
                              ) : (
                                <>
                                  <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                                    <span>Aguardando 1ª Compra</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyFollowUp(user)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold transition cursor-pointer"
                                  >
                                    {copiedFollowUpId === user.id ? (
                                      <>
                                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                        <span className="text-emerald-700">Mensagem Copiada!</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3.5 w-3.5" />
                                        <span>Copiar Follow-up</span>
                                      </>
                                    )}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {activeTab === 'materials' && (
          <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-4 md:p-8">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 bg-gradient-to-br from-purple-500 to-purple-600 rounded-lg flex items-center justify-center">
                  <Gift className="h-5 w-5 text-white" />
                </div>
                <h3 className="text-xl font-bold text-gray-900">Materiais de Marketing</h3>
              </div>
              <span className="text-xs md:text-sm text-gray-500 bg-gray-100 px-3 py-1 rounded-full">Use [AFFILIATE_LINK] nos materiais</span>
            </div>
            {/* Banner Principal: Pasta Oficial no Google Drive (Copies, VSL & Tutoriais) */}
            <div className="mb-4 p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Download className="h-5 w-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm sm:text-base font-extrabold leading-tight">
                    Biblioteca Completa no Google Drive - Copies, VSLs &amp; Tutoriais
                  </h4>
                  <p className="text-xs text-blue-100 mt-0.5">
                    Clique para aceder à pasta oficial com materiais de texto, copies prontas, VSLs, criativos e tutoriais passo a passo.
                  </p>
                </div>
              </div>
              <a
                href="https://drive.google.com/drive/folders/1lPGXCLYmS4N16uoB6okoWZ1xmx5Gsweq?usp=drive_link"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-white hover:bg-blue-50 text-indigo-700 text-xs font-bold rounded-full text-center shrink-0 shadow-sm transition"
              >
                <span>Aceder ao Drive</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>

            {/* Banner Permanente: Guia Completo de Serviços, Preços & Comissões */}
            <div className="mb-6 p-4 sm:p-5 rounded-2xl bg-neutral-50 border border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm sm:text-base font-extrabold text-neutral-950">
                  Guia de Serviços, Preços &amp; Comissões (30%)
                </h4>
                <p className="text-xs text-neutral-600 mt-0.5">
                  Consulte os valores oficiais de domínios, hospedagem, sites, VPS e quanto você ganha em cada venda + textos prontos para partilhar.
                </p>
              </div>
              <Link
                href="/dashboard/affiliates/guia"
                className="px-4 py-2.5 bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-bold rounded-full text-center shrink-0 transition"
              >
                Abrir Guia de Serviços →
              </Link>
            </div>

            {/* Gerador Inteligente de Copys com Link de Afiliado */}
            {(() => {
              const baseAffiliateLink =
                affiliate?.affiliateLink ||
                (affiliate?.affiliateCode
                  ? `https://www.wehosthere.com/ref/${affiliate.affiliateCode}`
                  : 'https://www.wehosthere.com/?ref=SEU_CODIGO');

              const productDestMap: Record<typeof copyProduct, string> = {
                dominios: '/dominios',
                emails: '/email-corporativo',
                sites: '/#criacao-sites',
                hospedagem: '/hospedagem',
                cursos: '/academy',
              };

              const destPath = productDestMap[copyProduct];
              const finalAffiliateLink =
                destPath === '/'
                  ? baseAffiliateLink
                  : `${baseAffiliateLink}?to=${encodeURIComponent(destPath)}`;

              const nicheTag = copyTargetNiche.trim()
                ? ` para ${copyTargetNiche.trim()}`
                : '';

              const copyTemplates: Record<
                typeof copyProduct,
                Record<typeof copyChannel, string[]>
              > = {
                dominios: {
                  whatsapp: [
                    `Olá! Sabia que pode registar o domínio oficial da sua empresa${nicheTag} (.co.mz ou .com) em poucos minutos e com pagamento direto via M-Pesa ou Cartão? Garanta já o nome da sua marca antes que outra pessoa registe:\n👉 ${finalAffiliateLink}`,
                    `Bom dia! Para dar mais credibilidade ao seu negócio${nicheTag} em Moçambique, recomendo registar o seu domínio próprio .co.mz ou .com na WEHOSTHERE. A ativação é rápida e o suporte é local:\n👉 ${finalAffiliateLink}`,
                    `Olá! Está a pensar criar o site ou e-mail da sua empresa${nicheTag}? O primeiro passo é garantir o seu domínio .co.mz ou .com. Veja se o nome da sua empresa está disponível aqui:\n👉 ${finalAffiliateLink}`,
                    `Olá! Muitos clientes pesquisam no Google antes de fechar negócio${nicheTag}. Já verificou se o domínio .co.mz ou .com da sua empresa ainda está livre? Consulte e registe em 2 minutos:\n👉 ${finalAffiliateLink}`,
                    `Dica rápida para proteger a sua marca${nicheTag}: registe hoje o seu domínio oficial .co.mz ou .com na WEHOSTHERE com pagamento simples via M-Pesa:\n👉 ${finalAffiliateLink}`,
                  ],
                  social: [
                    `🌐 A sua marca${nicheTag} já tem endereço próprio na internet?\n\nNão deixe que outra pessoa registe o nome da sua empresa! Garanta hoje o seu domínio .co.mz ou .com na WEHOSTHERE com ativação rápida e pagamento via M-Pesa ou Cartão.\n\n👇 Pesquise e registe aqui:\n${finalAffiliateLink}`,
                    `💡 Um domínio .co.mz transmite confiança imediata aos seus clientes${nicheTag} em Moçambique.\n\nRegiste o domínio da sua empresa em minutos na WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                    `🚀 Toda grande empresa${nicheTag} começa com um nome forte na internet!\n\n✅ Domínios .co.mz, .com, .org e .net\n✅ Registo rápido e seguro\n✅ Pagamento local via M-Pesa ou Cartão\n\n👇 Garanta já o seu:\n${finalAffiliateLink}`,
                    `⚠️ Não corra o risco de perder o nome da sua empresa${nicheTag} na web! Verifique agora a disponibilidade do seu domínio .co.mz ou .com na WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                  ],
                  status: [
                    `🔥 Garanta o domínio .co.mz ou .com da sua empresa${nicheTag} hoje mesmo! Pagamento fácil via M-Pesa 👇\n${finalAffiliateLink}`,
                    `🌐 Verifique se o nome da sua empresa${nicheTag} está disponível (.co.mz / .com) clicando aqui:\n${finalAffiliateLink}`,
                    `🚀 Registe o domínio oficial do seu negócio${nicheTag} em minutos na WEHOSTHERE 👇\n${finalAffiliateLink}`,
                    `💼 Proteja o nome da sua marca${nicheTag} na internet (.co.mz e .com):\n${finalAffiliateLink}`,
                  ],
                  email: [
                    `Assunto: Registo do domínio oficial (.co.mz / .com) da sua empresa${nicheTag}\n\nOlá,\n\nPara proteger a identidade da sua marca na internet e transmitir maior credibilidade comercial, recomendo o registo do domínio oficial (.co.mz ou .com) através da plataforma WEHOSTHERE.\n\nPode verificar a disponibilidade e concluir o registo em minutos pelo link abaixo:\n${finalAffiliateLink}\n\nMelhores cumprimentos`,
                    `Assunto: O domínio .co.mz da sua empresa${nicheTag} já está registado?\n\nOlá,\n\nTer um endereço próprio (.co.mz ou .com) valoriza a imagem da sua empresa e permite criar e-mails corporativos e website oficial. Na WEHOSTHERE o processo é imediato e aceita M-Pesa ou Cartão.\n\nVerifique a disponibilidade aqui:\n${finalAffiliateLink}\n\nAtenciosamente`,
                    `Assunto: Garanta a presença digital oficial da sua marca${nicheTag}\n\nOlá,\n\nPartilho consigo o link oficial da WEHOSTHERE onde pode registar o domínio .co.mz ou .com da sua instituição com suporte técnico local 24/7:\n${finalAffiliateLink}\n\nCumprimentos`,
                  ],
                },
                emails: {
                  whatsapp: [
                    `Olá! Reparou que usar @gmail.com em propostas comerciais${nicheTag} pode fazer a sua empresa perder credibilidade? Na WEHOSTHERE consegue criar e-mails profissionais com o nome da sua empresa (ex: info@suaempresa.co.mz) a partir de 550 MT/mês:\n👉 ${finalAffiliateLink}`,
                    `Bom dia! Quer passar uma imagem 100% profissional aos seus clientes${nicheTag}? Ative o E-mail Corporativo da sua empresa (contato@suaempresa.co.mz, comercial@suaempresa.co.mz) com webmail e proteção anti-spam na WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                    `Olá! Sabia que pode ter contas de e-mail profissionais${nicheTag} com o domínio da sua empresa e abrir diretamente no telemóvel ou computador? Veja como ativar na WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                    `Olá! Quando envia uma fatura ou cotação${nicheTag}, o cliente repara logo no seu endereço de e-mail. Crie hoje o seu e-mail @suaempresa.co.mz na WEHOSTHERE com pagamento via M-Pesa:\n👉 ${finalAffiliateLink}`,
                    `Dica profissional${nicheTag}: organize toda a comunicação da sua equipa com e-mails corporativos personalizados (geral@, financeiro@, vendas@) na WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                  ],
                  social: [
                    `📧 A sua empresa${nicheTag} ainda envia orçamentos usando @gmail.com?\n\nPasse mais confiança e feche mais negócios com um E-mail Corporativo próprio (ex: info@suaempresa.co.mz).\n\n✅ Webmail no telemóvel e PC\n✅ Proteção Anti-Spam\n✅ Pagamento via M-Pesa ou Cartão\n\n👇 Ative agora na WEHOSTHERE:\n${finalAffiliateLink}`,
                    `💼 Destaque a sua empresa${nicheTag} em cada mensagem enviada! Crie os seus e-mails corporativos (@suaempresa.co.mz) na WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                    `🚀 Clientes confiam muito mais em empresas${nicheTag} que comunicam com domínio próprio (@suaempresa.co.mz)!\n\nAtive o seu E-mail Corporativo em poucos cliques:\n👇 ${finalAffiliateLink}`,
                    `✨ Dê um passo de profissionalismo no seu negócio${nicheTag}: contas de e-mail corporativo com suporte 24/7 na WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                  ],
                  status: [
                    `📧 Troque o @gmail.com por @suaempresa.co.mz hoje mesmo! E-mail profissional${nicheTag} na WEHOSTHERE 👇\n${finalAffiliateLink}`,
                    `💼 Mais credibilidade para o seu negócio${nicheTag} com E-mail Corporativo profissional:\n${finalAffiliateLink}`,
                    `🚀 Crie e-mails profissionais para a sua equipa${nicheTag} (info@, comercial@) com pagamento via M-Pesa 👇\n${finalAffiliateLink}`,
                  ],
                  email: [
                    `Assunto: E-mail Corporativo Profissional (@suaempresa.co.mz) para a sua equipa${nicheTag}\n\nOlá,\n\nPara reforçar a imagem institucional da sua empresa junto de clientes e parceiros, recomendo a solução de E-mail Corporativo da WEHOSTHERE, com domínio próprio, proteção anti-spam e acesso em qualquer dispositivo.\n\nConsulte os planos e ative aqui:\n${finalAffiliateLink}\n\nMelhores cumprimentos`,
                    `Assunto: Profissionalize a comunicação da sua empresa${nicheTag}\n\nOlá,\n\nSubstituir contas gratuitas (@gmail.com) por e-mails corporativos (@suaempresa.co.mz) aumenta significativamente a taxa de resposta em propostas comerciais. Conheça os planos da WEHOSTHERE:\n${finalAffiliateLink}\n\nAtenciosamente`,
                  ],
                },
                sites: {
                  whatsapp: [
                    `Olá! Precisa de um Website Profissional ou Loja Online${nicheTag} pronta para vender 24h por dia com M-Pesa integrado? Na WEHOSTHERE desenvolvemos sites modernos para empresas, clínicas, escolas, lojas e escritórios:\n👉 ${finalAffiliateLink}`,
                    `Bom dia! Sabia que ter um site profissional${nicheTag} aumenta a confiança dos clientes e atrai novos pedidos todos os dias no Google? Veja os modelos e peça o seu site na WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                    `Olá! Se quer colocar o seu negócio${nicheTag} online com design moderno, rápido no telemóvel e domínio incluído, recomendo a criação de sites da WEHOSTHERE. Confira aqui:\n👉 ${finalAffiliateLink}`,
                    `Olá! Hoje em dia quem não aparece no Google perde clientes para a concorrência${nicheTag}. Veja como ter o site oficial da sua empresa pronto em poucos dias na WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                    `Quer receber pedidos e orçamentos automáticos no WhatsApp através de um site profissional${nicheTag}? Conheça os pacotes de criação de sites da WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                  ],
                  social: [
                    `💻 O seu negócio${nicheTag} merece um Website Profissional que vende por si 24 horas por dia!\n\nNa WEHOSTHERE criamos:\n✅ Sites Institucionais para Empresas\n✅ Lojas Online com M-Pesa\n✅ Landing Pages de Alta Conversão\n\n👇 Simule e peça o seu site agora:\n${finalAffiliateLink}`,
                    `🚀 Transforme visitantes em clientes com um Website Profissional ou Loja Online${nicheTag} na WEHOSTHERE! Veja os pacotes:\n👉 ${finalAffiliateLink}`,
                    `🌍 Seja encontrado no Google por quem procura os seus serviços${nicheTag}!\n\nDesign moderno, adaptado para telemóvel, otimizado para SEO e com botão direto para o seu WhatsApp.\n\n👇 Peça o seu site na WEHOSTHERE:\n${finalAffiliateLink}`,
                    `🔥 Quer vender online em Moçambique com pagamentos automáticos via M-Pesa? Crie a sua Loja Online ou Site Empresarial${nicheTag} na WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                  ],
                  status: [
                    `💻 Precisa de um Site Profissional ou Loja Online com M-Pesa${nicheTag}? Peça já na WEHOSTHERE 👇\n${finalAffiliateLink}`,
                    `🚀 Coloque a sua empresa${nicheTag} no Google com um site moderno e rápido:\n${finalAffiliateLink}`,
                    `🌟 Criação de Websites, Lojas Online e Sistemas${nicheTag} em Moçambique 👇\n${finalAffiliateLink}`,
                  ],
                  email: [
                    `Assunto: Criação de Website Profissional / Loja Online para a sua empresa${nicheTag}\n\nOlá,\n\nPara expandir a presença digital da sua empresa e captar clientes através do Google e redes sociais, recomendo os serviços de Criação de Websites Profissionais da WEHOSTHERE.\n\nPode conhecer os pacotes e solicitar o seu projeto diretamente neste link:\n${finalAffiliateLink}\n\nMelhores cumprimentos`,
                    `Assunto: Proposta de modernização digital e Website Oficial${nicheTag}\n\nOlá,\n\nTer um website rápido, seguro e otimizado para telemóveis é essencial para apresentar o portfólio e serviços da sua empresa. Veja os pacotes chave-na-mão da WEHOSTHERE:\n${finalAffiliateLink}\n\nAtenciosamente`,
                  ],
                },
                hospedagem: {
                  whatsapp: [
                    `Olá! Procura hospedagem de sites rápida, segura e com pagamento fácil em Meticais (M-Pesa) ou Cartão${nicheTag}? Conheça os planos da WEHOSTHERE com cPanel, SSD NVMe e SSL gratuito a partir de 550 MT/mês:\n👉 ${finalAffiliateLink}`,
                    `Bom dia! Se já tem um site ou sistema${nicheTag} e precisa de um servidor rápido com suporte 24/7 e certificado SSL grátis, recomendo a Hospedagem Web da WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                    `Olá! Cansado de servidores lentos ou de dificuldade para pagar alojamento web em moeda estrangeira? Na WEHOSTHERE paga em M-Pesa ou Cartão e tem cPanel + SSL grátis:\n👉 ${finalAffiliateLink}`,
                    `Dica para programadores, agências e empresas${nicheTag}: hospedagem WordPress e cPanel ultra-rápida em Moçambique é na WEHOSTHERE. Confira os planos:\n👉 ${finalAffiliateLink}`,
                  ],
                  social: [
                    `🚀 Hospedagem de Sites de Alta Performance${nicheTag} na WEHOSTHERE!\n\n✅ Discos SSD NVMe ultra-rápidos\n✅ Certificado SSL Gratuito\n✅ Painel cPanel + E-mails incluídos\n✅ Pagamento via M-Pesa ou Cartão\n\n👇 Escolha o seu plano a partir de 550 MT/mês:\n${finalAffiliateLink}`,
                    `⚡ O seu site está lento ou fora do ar? Migre para a WEHOSTHERE e tenha 99.9% de uptime, SSL grátis e suporte técnico sempre disponível!\n\n👉 ${finalAffiliateLink}`,
                    `💻 Alojamento Web profissional em Moçambique sem complicações: ative em minutos com M-Pesa na WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                  ],
                  status: [
                    `🚀 Hospedagem de Sites com SSL Grátis, cPanel e pagamento via M-Pesa a partir de 550 MT/mês 👇\n${finalAffiliateLink}`,
                    `⚡ Servidor rápido e seguro para o seu site ou sistema na WEHOSTHERE 👇\n${finalAffiliateLink}`,
                  ],
                  email: [
                    `Assunto: Alojamento Web de Alta Performance com cPanel e SSL Gratuito${nicheTag}\n\nOlá,\n\nPara alojar o site e os e-mails da sua empresa com máxima velocidade, segurança e suporte técnico dedicado, recomendo os planos de Hospedagem da WEHOSTHERE.\n\nConfira os planos disponíveis aqui:\n${finalAffiliateLink}\n\nMelhores cumprimentos`,
                    `Assunto: Solução de Hospedagem Web e Servidores VPS em Moçambique\n\nOlá,\n\nPartilho os planos de alojamento web da WEHOSTHERE com armazenamento SSD NVMe, certificado SSL gratuito e faturação local simplificada:\n${finalAffiliateLink}\n\nAtenciosamente`,
                  ],
                },
                cursos: {
                  whatsapp: [
                    `Olá! Quer aprender na prática a criar sites, programar e dominar ferramentas digitais com certificado oficial? Conheça os cursos da Academia WEHOSTHERE (pode até pagar em 2 parcelas via M-Pesa):\n👉 ${finalAffiliateLink}`,
                    `Bom dia! Sabia que pode aprender a criar sites profissionais do zero e ganhar dinheiro prestando serviços digitais? Veja os cursos práticos da Academia WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                    `Olá! Se procura formação prática em tecnologia com certificado reconhecido e acesso imediato às aulas, recomendo a Academia WEHOSTHERE:\n👉 ${finalAffiliateLink}`,
                  ],
                  social: [
                    `🎓 Aprenda tecnologia na prática e impulsione a sua carreira na Academia WEHOSTHERE!\n\n✅ Aulas 100% práticas\n✅ Certificado Oficial de Conclusão\n✅ Opção de pagamento parcelado via M-Pesa\n\n👇 Inscreva-se aqui:\n${finalAffiliateLink}`,
                    `💻 Quer dominar Criação de Sites e Marketing Digital em Moçambique? Comece hoje na Academia WEHOSTHERE e receba o seu Certificado Oficial:\n👉 ${finalAffiliateLink}`,
                  ],
                  status: [
                    `🎓 Cursos práticos de tecnologia com Certificado Oficial na Academia WEHOSTHERE 👇\n${finalAffiliateLink}`,
                    `🚀 Aprenda a criar sites e projetos digitais passo a passo (pagamento fácil via M-Pesa):\n${finalAffiliateLink}`,
                  ],
                  email: [
                    `Assunto: Cursos Práticos com Certificado Oficial - Academia WEHOSTHERE\n\nOlá,\n\nRecomendo conhecer os cursos práticos da Academia WEHOSTHERE, com acesso imediato e certificado oficial de conclusão:\n${finalAffiliateLink}\n\nMelhores cumprimentos`,
                  ],
                },
              };

              const variants = copyTemplates[copyProduct][copyChannel] || copyTemplates[copyProduct].whatsapp;
              const safeIndex = copyVariantIndex % variants.length;
              const activeCopyText = variants[safeIndex];

              const handleCopyGenerated = () => {
                copyToClipboard(activeCopyText);
                setCopiedGeneratedCopy(true);
                setTimeout(() => setCopiedGeneratedCopy(false), 2500);
              };

              const handleRequestMoreCopy = () => {
                setCopyVariantIndex((prev) => prev + 1);
                setCopiedGeneratedCopy(false);
              };

              return (
                <div className="mb-6 p-4 rounded-2xl bg-white border border-gray-200 shadow-xs">
                  {/* Top Bar: Title + Product Pills + Channel Select + Mudar Copy */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-extrabold text-gray-900 mr-1.5">
                        ✨ Gerador de Copys:
                      </span>
                      {[
                        { id: 'dominios', label: 'Domínios' },
                        { id: 'emails', label: 'E-mails' },
                        { id: 'sites', label: 'Sites' },
                        { id: 'hospedagem', label: 'Hospedagem' },
                        { id: 'cursos', label: 'Cursos' },
                      ].map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setCopyProduct(item.id as any);
                            setCopyVariantIndex(0);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                            copyProduct === item.id
                              ? 'bg-neutral-900 text-white'
                              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={copyChannel}
                        onChange={(e) => {
                          setCopyChannel(e.target.value as any);
                          setCopyVariantIndex(0);
                        }}
                        aria-label="Formato da copy"
                        className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs font-semibold text-gray-700 focus:outline-none focus:border-gray-400 cursor-pointer"
                      >
                        <option value="whatsapp">Formato: WhatsApp</option>
                        <option value="social">Formato: Redes Sociais</option>
                        <option value="status">Formato: Status / Stories</option>
                        <option value="email">Formato: E-mail</option>
                      </select>

                      <button
                        type="button"
                        onClick={handleRequestMoreCopy}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-lg text-xs font-bold transition cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Outra Copy ({safeIndex + 1}/{variants.length})</span>
                      </button>
                    </div>
                  </div>

                  {/* Copy Box + Inline Actions */}
                  <div className="bg-gray-50 rounded-xl border border-gray-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <pre className="whitespace-pre-wrap font-sans text-xs sm:text-sm text-gray-800 leading-relaxed select-all flex-1">
                      {activeCopyText}
                    </pre>
                    <div className="flex sm:flex-col gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleCopyGenerated}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap"
                      >
                        {copiedGeneratedCopy ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Copiado!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copiar Copy</span>
                          </>
                        )}
                      </button>
                      <a
                        href={`https://wa.me/?text=${encodeURIComponent(activeCopyText)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition whitespace-nowrap"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    </div>
                  </div>
                </div>
              );
            })()}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
              {materials.map((material) => (
                <div key={material._id} className="border-2 border-gray-200 rounded-2xl p-4 md:p-5 hover:shadow-xl transition group">
                  {material.imageUrl && (
                    <a
                      href={material.imageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Abrir imagem em tamanho real"
                      className="block w-full aspect-square bg-gray-50 border border-gray-100 rounded-xl overflow-hidden mb-4 p-2 flex items-center justify-center relative group/img"
                    >
                      <img
                        src={material.imageUrl}
                        alt={material.title}
                        className="w-full h-full object-contain rounded-lg transition-transform duration-300 group-hover/img:scale-[1.03]"
                      />
                      <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-semibold opacity-0 group-hover/img:opacity-100 transition">
                        Ver inteiro
                      </span>
                    </a>
                  )}
                  <h4 className="font-bold text-gray-900 mb-2 text-sm md:text-base">{material.title}</h4>
                  <p className="text-xs md:text-sm text-gray-600 mb-3">{material.description}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 mb-4">
                    <span className="px-3 py-1 bg-gradient-to-r from-purple-100 to-purple-200 text-purple-700 rounded-full font-medium">
                      {{
                        logo: 'Logótipo Oficial',
                        banner: 'Banner',
                        social_media: 'Redes Sociais',
                        story_status: 'Story / Status',
                        whatsapp_script: 'Script WhatsApp',
                        email_template: 'Template E-mail',
                        landing_page: 'Link / Página',
                        video: 'Vídeo / Reels',
                        text_ad: 'Copy Publicitária',
                        brand_kit: 'Kit de Marca',
                      }[material.type as string] || material.type}
                    </span>
                    {material.platform && (
                      <span className="px-3 py-1 bg-gradient-to-r from-blue-100 to-blue-200 text-blue-700 rounded-full font-medium">{material.platform}</span>
                    )}
                  </div>
                  <div className="bg-gradient-to-r from-gray-50 to-gray-100 rounded-xl p-3 text-xs text-gray-600 max-h-24 overflow-y-auto mb-4 whitespace-pre-line">
                    {material.content.length > 180 ? `${material.content.substring(0, 180)}...` : material.content}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      onClick={() => copyToClipboard(material.content)}
                      className="flex-1 flex items-center justify-center space-x-2 px-4 py-2.5 bg-gradient-to-r from-primary-500 to-primary-600 text-white rounded-xl hover:from-primary-600 hover:to-primary-700 transition text-xs sm:text-sm font-semibold shadow-md cursor-pointer"
                    >
                      <Copy className="h-4 w-4" />
                      <span>Copiar Copy / Link</span>
                    </button>
                    {material.imageUrl && (
                      <a
                        href={material.imageUrl}
                        download
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center px-3.5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl transition text-xs sm:text-sm font-semibold border border-gray-200"
                      >
                        Baixar Imagem
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {materials.length === 0 && (
              <div className="text-center py-12">
                <Gift className="h-16 w-16 text-gray-300 mx-auto mb-4" />
                <p className="text-gray-500">Nenhum material disponível ainda</p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'commissions' && (
          <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-4 md:p-8">
            <div className="flex items-center space-x-3 mb-6">
              <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-blue-600 rounded-lg flex items-center justify-center">
                <BarChart3 className="h-5 w-5 text-white" />
              </div>
              <h3 className="text-xl font-bold text-gray-900">Histórico de Comissões</h3>
            </div>
            <div className="overflow-x-auto -mx-4 md:mx-0">
              <table className="w-full min-w-[600px]">
                <thead>
                  <tr className="border-b-2 border-gray-200">
                    <th className="text-left py-3 md:py-4 px-4 text-xs md:text-sm font-bold text-gray-700">Pedido</th>
                    <th className="text-left py-3 md:py-4 px-4 text-xs md:text-sm font-bold text-gray-700">Cliente</th>
                    <th className="text-left py-3 md:py-4 px-4 text-xs md:text-sm font-bold text-gray-700">Valor</th>
                    <th className="text-left py-3 md:py-4 px-4 text-xs md:text-sm font-bold text-gray-700">Comissão</th>
                    <th className="text-left py-3 md:py-4 px-4 text-xs md:text-sm font-bold text-gray-700">Status</th>
                    <th className="text-left py-3 md:py-4 px-4 text-xs md:text-sm font-bold text-gray-700">Data</th>
                  </tr>
                </thead>
                <tbody>
                  {commissions.map((commission) => (
                    <tr key={commission._id} className="border-b border-gray-100 hover:bg-gradient-to-r from-gray-50 to-white transition">
                      <td className="py-3 md:py-4 px-4 text-sm text-gray-900">#{commission.orderId}</td>
                      <td className="py-3 md:py-4 px-4 text-sm text-gray-600">
                        {commission.referredCustomerName || commission.referredCustomerEmail}
                      </td>
                      <td className="py-3 md:py-4 px-4 text-sm text-gray-900">
                        {commission.orderAmount.toLocaleString('pt-MZ')} MZN
                      </td>
                      <td className="py-3 md:py-4 px-4 text-sm font-semibold text-emerald-600">
                        {commission.commissionAmount.toLocaleString('pt-MZ')} MZN
                      </td>
                      <td className="py-3 md:py-4 px-4">
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                          commission.status === 'paid' ? 'bg-emerald-100 text-emerald-800' :
                          commission.status === 'approved' ? 'bg-blue-100 text-blue-800' :
                          commission.status === 'pending' ? 'bg-yellow-100 text-yellow-800' :
                          'bg-red-100 text-red-800'
                        }`}>
                          {commission.status}
                        </span>
                      </td>
                      <td className="py-3 md:py-4 px-4 text-sm text-gray-600">
                        {new Date(commission.createdAt).toLocaleDateString('pt-MZ')}
                      </td>
                    </tr>
                  ))}
                  {commissions.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-gray-500">
                        <div className="flex flex-col items-center">
                          <BarChart3 className="h-12 w-12 text-gray-300 mx-auto mb-3" />
                          <p>Nenhuma comissão ainda</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'performance' && (
          <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-8">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 bg-gradient-to-br from-orange-500 to-orange-600 rounded-lg flex items-center justify-center">
                  <TrendingUp className="h-5 w-5 text-white" />
                </div>
                <h3 className="text-xl font-bold text-gray-900">Performance</h3>
              </div>
              <select
                value={performancePeriod}
                onChange={(e) => {
                  setPerformancePeriod(e.target.value);
                  fetchAffiliateData();
                }}
                className="w-full md:w-auto px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              >
                <option value="7">Últimos 7 dias</option>
                <option value="30">Últimos 30 dias</option>
                <option value="90">Últimos 90 dias</option>
              </select>
            </div>

            {performanceData ? (
              <div className="space-y-8">
                {/* Stats Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
                  <div className="bg-gradient-to-br from-blue-50 to-blue-100 rounded-xl p-4 md:p-6 border border-blue-200">
                    <div className="flex items-center space-x-3 mb-2">
                      <Eye className="h-5 w-5 text-blue-600" />
                      <span className="text-xs md:text-sm font-medium text-blue-800">Total de Cliques</span>
                    </div>
                    <p className="text-2xl md:text-3xl font-bold text-blue-900">{performanceData.totalClicks}</p>
                  </div>
                  <div className="bg-gradient-to-br from-emerald-50 to-emerald-100 rounded-xl p-4 md:p-6 border border-emerald-200">
                    <div className="flex items-center space-x-3 mb-2">
                      <ShoppingCart className="h-5 w-5 text-emerald-600" />
                      <span className="text-xs md:text-sm font-medium text-emerald-800">Conversões</span>
                    </div>
                    <p className="text-2xl md:text-3xl font-bold text-emerald-900">{performanceData.totalConversions}</p>
                  </div>
                  <div className="bg-gradient-to-br from-purple-50 to-purple-100 rounded-xl p-4 md:p-6 border border-purple-200">
                    <div className="flex items-center space-x-3 mb-2">
                      <TrendingUp className="h-5 w-5 text-purple-600" />
                      <span className="text-xs md:text-sm font-medium text-purple-800">Taxa de Conversão</span>
                    </div>
                    <p className="text-2xl md:text-3xl font-bold text-purple-900">{performanceData.conversionRate.toFixed(2)}%</p>
                  </div>
                </div>

                {/* Clicks Chart */}
                <div>
                  <h4 className="text-base md:text-lg font-semibold text-gray-900 mb-4">Cliques por Dia</h4>
                  <div className="h-48 md:h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={Object.entries(performanceData.clicksByDay).map(([date, clicks]) => ({ date, clicks }))}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Line type="monotone" dataKey="clicks" stroke="#3b82f6" strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Commissions Chart */}
                <div>
                  <h4 className="text-base md:text-lg font-semibold text-gray-900 mb-4">Comissões por Mês (MZN)</h4>
                  <div className="h-48 md:h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={Object.entries(performanceData.commissionsByMonth).map(([month, amount]) => ({ month, amount }))}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Bar dataKey="amount" fill="#10b981" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-12">
                <TrendingUp className="h-16 w-16 text-gray-300 mx-auto mb-4" />
                <p className="text-gray-500">Carregando dados de performance...</p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'performance' && (
          <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-6 md:p-8 mt-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <h3 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                  <Mail className="h-5 w-5 text-primary-600" />
                  <span>Relatórios Automáticos por E-mail</span>
                </h3>
                <p className="text-sm text-gray-600 mt-1">
                  Receba automaticamente no seu e-mail o resumo diário, semanal e mensal do seu desempenho e jornada de visitantes.
                </p>
              </div>
            </div>

            {reportFeedback && (
              <div
                className={`p-3 rounded-xl text-sm font-medium border ${
                  reportFeedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-red-50 text-red-800 border-red-200'
                }`}
              >
                {reportFeedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {([
                { key: 'daily', title: 'Relatório Diário', schedule: 'Todos os dias às 08:00' },
                { key: 'weekly', title: 'Relatório Semanal', schedule: 'Todas as segundas-feiras às 08:00' },
                { key: 'monthly', title: 'Relatório Mensal', schedule: 'Todo dia 1 do mês às 08:00' },
              ] as const).map((item) => {
                const summary = reportSummaries?.[item.key];
                const enabled = reportPrefs[item.key];
                return (
                  <div key={item.key} className="border border-gray-200 rounded-xl p-4 bg-slate-50/70 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-bold text-gray-900">{item.title}</h4>
                        <button
                          type="button"
                          onClick={() => toggleReportPref(item.key)}
                          className={`px-3 py-1 rounded-full text-xs font-bold transition ${
                            enabled
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                              : 'bg-gray-200 text-gray-600 hover:bg-gray-300'
                          }`}
                        >
                          {enabled ? 'Ativo' : 'Desativado'}
                        </button>
                      </div>
                      <p className="text-xs text-gray-500 mt-1">{item.schedule}</p>

                      {summary && (
                        <div className="mt-3 pt-3 border-t border-gray-200 grid grid-cols-3 gap-2 text-center">
                          <div>
                            <p className="text-[11px] text-gray-500">Cliques</p>
                            <p className="text-sm font-bold text-gray-900">{summary.clicks}</p>
                          </div>
                          <div>
                            <p className="text-[11px] text-gray-500">Conversões</p>
                            <p className="text-sm font-bold text-gray-900">{summary.conversions}</p>
                          </div>
                          <div>
                            <p className="text-[11px] text-gray-500">Ganhos</p>
                            <p className="text-sm font-bold text-emerald-700">{summary.earnings.toLocaleString('pt-MZ')} MT</p>
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => sendReportNow(item.key)}
                      disabled={sendingReport === item.key}
                      className="w-full py-2 px-3 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:opacity-60 text-white text-xs font-bold transition flex items-center justify-center gap-2"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      <span>{sendingReport === item.key ? 'A enviar...' : 'Enviar Agora por E-mail'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'events' && (
          <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-6 md:p-8 space-y-6">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                  <Activity className="h-6 w-6 text-violet-600" />
                  <span>Monitorização de Eventos e Jornada</span>
                </h2>
                <p className="text-sm text-gray-600 mt-1">
                  Acompanhe em tempo real o percurso anonimizado dos visitantes que chegaram pelo seu link de afiliado.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={eventFilter}
                  onChange={(e) => setEventFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-gray-300 bg-white text-sm text-gray-800 font-medium focus:ring-2 focus:ring-violet-500"
                >
                  <option value="all">Todos os Eventos</option>
                  <option value="link_click">Clique no Link</option>
                  <option value="page_view">Navegação</option>
                  <option value="store_visit">Entrada na Loja</option>
                  <option value="domain_search">Pesquisa de Domínio</option>
                  <option value="product_view">Visualização de Serviço</option>
                  <option value="signup">Registo de Conta</option>
                  <option value="add_to_cart">Adição ao Carrinho</option>
                  <option value="checkout_start">Chegou ao Checkout</option>
                  <option value="purchase_completed">Compra Concluída</option>
                </select>
                <button
                  onClick={() => fetchAffiliateEvents(eventFilter)}
                  disabled={eventsLoading}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-sm font-semibold transition"
                >
                  <RefreshCw className={`h-4 w-4 ${eventsLoading ? 'animate-spin' : ''}`} />
                  <span>Atualizar</span>
                </button>
              </div>
            </div>

            {eventsSummary && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <p className="text-xs text-slate-500 font-medium">Pessoas Únicas</p>
                  <p className="text-xl font-bold text-slate-900 mt-1">{eventsSummary.uniqueSessions}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{eventsSummary.linkClicks} cliques</p>
                </div>
                <div className="bg-sky-50 border border-sky-200 rounded-xl p-3">
                  <p className="text-xs text-sky-700 font-medium">Entraram na Loja</p>
                  <p className="text-xl font-bold text-sky-900 mt-1">{eventsSummary.uniqueStoreVisitors ?? 0}</p>
                  <p className="text-[11px] text-sky-700/80 mt-0.5">{eventsSummary.storeVisits ?? 0} visitas</p>
                </div>
                <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3">
                  <p className="text-xs text-indigo-700 font-medium">Serviços Vistos</p>
                  <p className="text-xl font-bold text-indigo-900 mt-1">{eventsSummary.uniqueProductVisitors ?? 0}</p>
                  <p className="text-[11px] text-indigo-700/80 mt-0.5">{eventsSummary.productViews} visualizações</p>
                </div>
                <div className="bg-violet-50 border border-violet-200 rounded-xl p-3">
                  <p className="text-xs text-violet-700 font-medium">No Carrinho</p>
                  <p className="text-xl font-bold text-violet-900 mt-1">{eventsSummary.uniqueCartVisitors ?? 0}</p>
                  <p className="text-[11px] text-violet-700/80 mt-0.5">{eventsSummary.addToCarts} adições</p>
                </div>
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <p className="text-xs text-amber-700 font-medium">Foram ao Checkout</p>
                  <p className="text-xl font-bold text-amber-900 mt-1">{eventsSummary.uniqueCheckoutVisitors ?? 0}</p>
                  <p className="text-[11px] text-amber-700/80 mt-0.5">{eventsSummary.checkoutStarts} vezes</p>
                </div>
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                  <p className="text-xs text-emerald-700 font-medium">Compras Concluídas</p>
                  <p className="text-xl font-bold text-emerald-900 mt-1">{eventsSummary.purchases}</p>
                  <p className="text-[11px] text-emerald-700/80 mt-0.5">{eventsSummary.signups} contas criadas</p>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>
                Privacidade garantida: todos os visitantes são identificados apenas por códigos de sessão anonimizados (sem exposição de e-mails, telefones ou IPs).
              </span>
            </div>

            {eventsLoading ? (
              <div className="text-center py-12 text-gray-500">
                <RefreshCw className="h-8 w-8 animate-spin mx-auto mb-3 text-violet-500" />
                <p>A carregar jornadas e eventos...</p>
              </div>
            ) : eventJourneys.length === 0 ? (
              <div className="text-center py-12 bg-slate-50 rounded-2xl border border-dashed border-slate-300">
                <Activity className="h-12 w-12 text-slate-300 mx-auto mb-3" />
                <p className="text-slate-700 font-semibold">Nenhum evento registado ainda</p>
                <p className="text-sm text-slate-500 mt-1">
                  Assim que os visitantes clicarem no seu link de afiliado, verá aqui cada etapa da jornada em tempo real.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {eventJourneys.map((journey) => {
                  const isExpanded = expandedSession === journey.sessionId;
                  const eventLabels: Record<string, string> = {
                    link_click: 'Clicou no link de afiliado',
                    page_view: 'Navegou na plataforma',
                    store_visit: 'Entrou na Loja WEHOSTHERE',
                    domain_search: 'Pesquisou um domínio',
                    product_view: 'Visualizou produto/serviço',
                    signup: 'Criou conta na plataforma',
                    add_to_cart: 'Adicionou ao carrinho',
                    checkout_start: 'Chegou ao checkout',
                    purchase_completed: 'Concluiu uma compra',
                    other: 'Outra ação relevante',
                  };
                  return (
                    <div key={journey.sessionId} className="border border-gray-200 rounded-xl overflow-hidden bg-white hover:border-violet-300 transition">
                      <button
                        type="button"
                        onClick={() => setExpandedSession(isExpanded ? null : journey.sessionId)}
                        className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 text-left hover:bg-slate-50 transition"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center font-bold text-xs shrink-0">
                            {journey.eventsCount}x
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-gray-900 text-sm">{journey.visitorLabel}</span>
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-violet-100 text-violet-800">
                                {journey.currentStage}
                              </span>
                              {journey.visitedStore && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-100 text-sky-800">
                                  Loja ✓
                                </span>
                              )}
                              {journey.searchedDomain && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-cyan-100 text-cyan-800">
                                  Domínio ✓
                                </span>
                              )}
                              {journey.reachedCheckout && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                                  Checkout ✓
                                </span>
                              )}
                              {journey.completedPurchase && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                                  Comprou ✓
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-gray-500 mt-0.5">
                              Última página: <span className="font-medium text-gray-700">{journey.lastPage || '/'}</span> • Última atividade: {new Date(journey.lastActivityAt).toLocaleString('pt-MZ')}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-violet-600 shrink-0">
                          {isExpanded ? 'Ocultar jornada ▲' : 'Ver jornada ▼'}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-gray-100 bg-slate-50/70 p-4">
                          <div className="space-y-2.5">
                            {journey.events.map((ev) => (
                              <div key={ev._id} className="flex items-start gap-3 text-sm">
                                <div className="w-2 h-2 rounded-full bg-violet-500 mt-2 shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-semibold text-gray-900">
                                      {eventLabels[ev.eventType] || ev.eventType}
                                      {ev.productName ? ` - ${ev.productName}` : ''}
                                    </span>
                                    <span className="text-xs text-gray-500">
                                      {new Date(ev.createdAt).toLocaleString('pt-MZ')}
                                    </span>
                                  </div>
                                  <p className="text-xs text-gray-600 truncate">
                                    Página: {ev.page || '/'}
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <footer className="bg-white rounded-2xl shadow-xl border border-gray-200 p-8 mt-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
            <div>
              <h4 className="font-bold text-gray-900 mb-4 flex items-center space-x-2">
                <Users className="h-4 w-4 md:h-5 md:w-5 text-primary-600" />
                <span className="text-sm md:text-base">Programa de Afiliados</span>
              </h4>
              <p className="text-gray-600 text-xs md:text-sm">
                Ganhe 30% de comissão em cada venda que você gerar através do seu link de afiliado.
              </p>
            </div>
            <div>
              <h4 className="font-bold text-gray-900 mb-4">Links Rápidos</h4>
              <ul className="space-y-2 text-sm text-gray-600">
                <li className="hover:text-primary-600 cursor-pointer">Termos e Condições</li>
                <li className="hover:text-primary-600 cursor-pointer">Política de Privacidade</li>
                <li className="hover:text-primary-600 cursor-pointer">FAQ</li>
              </ul>
            </div>
            <div>
              <h4 className="font-bold text-gray-900 mb-4">Contato</h4>
              <ul className="space-y-2 text-sm text-gray-600">
                <li className="flex items-center space-x-2">
                  <Mail className="h-4 w-4" />
                  <span>info@wehosthere.com</span>
                </li>
                <li className="flex items-center space-x-2">
                  <Phone className="h-4 w-4" />
                  <span>+258 84 833 5618</span>
                </li>
                <li className="flex items-center space-x-2">
                  <MapPin className="h-4 w-4" />
                  <span>Moçambique</span>
                </li>
              </ul>
            </div>
            <div>
              <h4 className="font-bold text-gray-900 mb-4">Redes Sociais</h4>
              <div className="flex space-x-3">
                <a href="#" className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center hover:bg-primary-100 hover:text-primary-600 transition">
                  <Facebook className="h-5 w-5" />
                </a>
                <a href="#" className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center hover:bg-primary-100 hover:text-primary-600 transition">
                  <Twitter className="h-5 w-5" />
                </a>
                <a href="#" className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center hover:bg-primary-100 hover:text-primary-600 transition">
                  <Instagram className="h-5 w-5" />
                </a>
                <a href="#" className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center hover:bg-primary-100 hover:text-primary-600 transition">
                  <Linkedin className="h-5 w-5" />
                </a>
              </div>
            </div>
          </div>
          <div className="border-t border-gray-200 mt-8 pt-6 text-center text-sm text-gray-500">
            <p>© 2024 WEHOSTHERE. Todos os direitos reservados.</p>
          </div>
        </footer>
      </div>

      {/* Payout Modal */}
      {showPayoutModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full">
            <div className="p-6 border-b border-gray-200">
              <h3 className="text-xl font-bold text-gray-900 flex items-center space-x-2">
                <Wallet className="h-6 w-6 text-primary-600" />
                <span>Solicitar Saque</span>
              </h3>
            </div>
            <div className="p-6 space-y-5">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Método de Pagamento</label>
                <select
                  value={payoutMethod}
                  onChange={(e) => setPayoutMethod(e.target.value as any)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                >
                  <option value="bank_transfer">Transferência Bancária</option>
                  <option value="paypal">PayPal</option>
                  <option value="mpesa">M-Pesa</option>
                </select>
              </div>

              {payoutMethod === 'bank_transfer' && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Nome do Banco</label>
                    <input
                      type="text"
                      value={payoutDetails.bankName}
                      onChange={(e) => setPayoutDetails({ ...payoutDetails, bankName: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Número da Conta</label>
                    <input
                      type="text"
                      value={payoutDetails.accountNumber}
                      onChange={(e) => setPayoutDetails({ ...payoutDetails, accountNumber: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Titular da Conta</label>
                    <input
                      type="text"
                      value={payoutDetails.accountHolder}
                      onChange={(e) => setPayoutDetails({ ...payoutDetails, accountHolder: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                    />
                  </div>
                </>
              )}

              {payoutMethod === 'paypal' && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Email PayPal</label>
                  <input
                    type="email"
                    value={payoutDetails.paypalEmail}
                    onChange={(e) => setPayoutDetails({ ...payoutDetails, paypalEmail: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                  />
                </div>
              )}

              {payoutMethod === 'mpesa' && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Telefone M-Pesa</label>
                  <input
                    type="tel"
                    value={payoutDetails.mpesaPhone}
                    onChange={(e) => setPayoutDetails({ ...payoutDetails, mpesaPhone: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                    placeholder="+258 84 123 4567"
                  />
                </div>
              )}

              <div className="flex space-x-3 pt-4">
                <button
                  onClick={() => setShowPayoutModal(false)}
                  className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition"
                >
                  Cancelar
                </button>
                <button
                  onClick={handlePayout}
                  className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition"
                >
                  Solicitar Saque
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Modal de Reautenticação para Saque de Comissões */}
      <ReauthenticationModal
        isOpen={showReauthPayout}
        onClose={() => setShowReauthPayout(false)}
        userEmail={session?.user?.email || auth.getCurrentUser()?.email || ''}
        onSuccess={executePayout}
        title="Reauthenticate"
        actionDescription="Para autorizar o saque de comissões e a transferência para o seu M-Pesa, insira o código enviado para "
        lang="pt"
      />
    </div>
  );
}
