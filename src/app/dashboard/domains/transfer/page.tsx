'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import {
  ArrowLeft, ArrowRightLeft, Globe, Copy, CheckCircle, Clock, XCircle,
  AlertTriangle, RefreshCw, Send, ShieldCheck, Info
} from 'lucide-react';
import { auth, User } from '@/lib/auth';
import DashboardNav from '@/components/DashboardNav';
import DashboardSidebar from '@/components/DashboardSidebar';
import PageLoader from '@/components/PageLoader';
import Toast from '@/components/Toast';
import ConfirmModal from '@/components/ConfirmModal';
import { soundEffects } from '@/lib/soundEffects';

type TransferStatus = 'requested' | 'in_review' | 'pending_auth' | 'submitted' | 'completed' | 'failed' | 'cancelled';

interface DomainTransfer {
  id: string;
  domain: string;
  years: number;
  currentRegistrar?: string;
  status: TransferStatus;
  timeline: { status: string; note?: string; at: string; by?: string }[];
  adminNotes?: string;
  createdAt?: string;
  completedAt?: string;
}

const STATUS_META: Record<TransferStatus, { label: string; cls: string; icon: any }> = {
  requested: { label: 'Pedido recebido', cls: 'bg-blue-100 text-blue-700 border-blue-200', icon: Clock },
  in_review: { label: 'Em análise', cls: 'bg-amber-100 text-amber-800 border-amber-200', icon: RefreshCw },
  pending_auth: { label: 'A aguardar auth code', cls: 'bg-purple-100 text-purple-700 border-purple-200', icon: ShieldCheck },
  submitted: { label: 'Submetida ao registador', cls: 'bg-indigo-100 text-indigo-700 border-indigo-200', icon: Send },
  completed: { label: 'Concluída', cls: 'bg-emerald-100 text-emerald-700 border-emerald-200', icon: CheckCircle },
  failed: { label: 'Falhou', cls: 'bg-red-100 text-red-700 border-red-200', icon: XCircle },
  cancelled: { label: 'Cancelada', cls: 'bg-gray-100 text-gray-600 border-gray-200', icon: XCircle },
};

export default function DomainTransferPage() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [transfers, setTransfers] = useState<DomainTransfer[]>([]);
  const [toast, setToast] = useState<{ title?: string; message: string; type: 'success' | 'error' } | null>(null);

  const [form, setForm] = useState({ domain: '', currentRegistrar: '', years: '1', authCode: '', customerPhone: '' });
  const [showAuthCode, setShowAuthCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<DomainTransfer | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (status === 'loading') return;

    let currentUser: User | null = null;
    if (status === 'authenticated' && session?.user) {
      currentUser = {
        id: (session.user as any)?.id || session.user.email || '',
        name: session.user.name || '',
        email: session.user.email || '',
        plan: (session.user as any)?.plan || 'none',
        status: (session.user as any)?.status || 'active',
        role: (session.user as any)?.role || 'user',
        avatar: session.user.image || undefined,
        createdAt: (session.user as any)?.createdAt || new Date().toISOString(),
      };
    }
    if (!currentUser) currentUser = auth.getCurrentUser();
    if (!currentUser) { router.push('/login'); return; }
    if (auth.isAdminUser(currentUser) && !auth.isClientViewActive()) { router.push('/admin'); return; }

    setUser(currentUser);
    loadTransfers();
    setLoading(false);
  }, [router, session, status]);

  const loadTransfers = async () => {
    try {
      const res = await fetch('/api/domain-transfers');
      const data = await res.json();
      if (data.success) setTransfers(data.transfers || []);
    } catch (e) {
      console.error('Erro ao carregar transferências:', e);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/domain-transfers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: form.domain,
          currentRegistrar: form.currentRegistrar,
          years: parseInt(form.years, 10) || 1,
          authCode: form.authCode || undefined,
          customerPhone: form.customerPhone || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        soundEffects.playErrorSound();
        setToast({ title: 'Pedido não criado', message: data.error || 'Erro ao criar pedido.', type: 'error' });
        return;
      }
      soundEffects.playSuccessSound();
      setToast({ title: 'Pedido recebido', message: `Transferência de ${form.domain} registada. A nossa equipa irá contactá-lo.`, type: 'success' });
      setForm({ domain: '', currentRegistrar: '', years: '1', authCode: '', customerPhone: '' });
      setShowAuthCode(false);
      await loadTransfers();
    } catch (err) {
      setToast({ title: 'Erro', message: 'Falha de comunicação com o servidor.', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    try {
      const res = await fetch(`/api/domain-transfers/${cancelTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        soundEffects.playErrorSound();
        setToast({ title: 'Erro', message: data.error || 'Não foi possível cancelar.', type: 'error' });
        return;
      }
      soundEffects.playDeleteEmailSound();
      setToast({ title: 'Cancelado', message: `Pedido de ${cancelTarget.domain} cancelado.`, type: 'success' });
      setCancelTarget(null);
      await loadTransfers();
    } finally {
      setCancelling(false);
    }
  };

  if (loading) return <PageLoader text="A carregar transferências..." />;
  if (!user) return null;

  return (
    <div className="min-h-screen bg-gray-50">
      <DashboardNav userName={user.name} userAvatar={user.avatar} onLogout={() => { auth.logout(); router.push('/'); }} />

      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
        <div className="grid lg:grid-cols-4 gap-4 sm:gap-6 lg:gap-8">
          <div className="hidden lg:block lg:col-span-1">
            <DashboardSidebar />
          </div>

          <div className="lg:col-span-3 space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <Link href="/dashboard/domains" className="inline-flex items-center text-xs font-semibold text-gray-500 hover:text-primary-600 mb-2">
                  <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Voltar aos domínios
                </Link>
                <h1 className="text-xl sm:text-2xl font-black text-gray-900 flex items-center gap-2">
                  <ArrowRightLeft className="h-6 w-6 text-primary-600" />
                  Transferir Domínio para a WEHOSTHERE
                </h1>
                <p className="text-xs sm:text-sm text-gray-500 mt-1">
                  Traga o seu domínio de outro registador. A nossa equipa trata de todo o processo junto do registador atual.
                </p>
              </div>
            </div>

            {/* Info box */}
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 sm:p-5">
              <div className="flex items-start space-x-3">
                <Info className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" />
                <div className="text-xs sm:text-sm text-blue-900 space-y-1.5">
                  <p className="font-bold">Como funciona a transferência:</p>
                  <ol className="list-decimal list-inside space-y-1 text-blue-800">
                    <li>Crie o pedido abaixo com o domínio e o registador atual.</li>
                    <li>A nossa equipa analisa o pedido e contacta-o para o pagamento e o <strong>código de autorização (EPP/auth code)</strong>.</li>
                    <li>Submetemos a transferência no registador e acompanhamos até à conclusão (pode demorar 5-7 dias).</li>
                  </ol>
                  <p className="text-blue-700 pt-1">⚠️ O domínio não pode estar registado há menos de 60 dias nem ter transferência nos últimos 60 dias.</p>
                </div>
              </div>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <Globe className="h-5 w-5 text-primary-600" /> Novo pedido de transferência
              </h2>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Domínio a transferir *</label>
                  <input
                    type="text"
                    required
                    value={form.domain}
                    onChange={e => setForm(f => ({ ...f, domain: e.target.value }))}
                    placeholder="ex: minhacompanhia.co.mz"
                    className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Registador atual</label>
                  <input
                    type="text"
                    value={form.currentRegistrar}
                    onChange={e => setForm(f => ({ ...f, currentRegistrar: e.target.value }))}
                    placeholder="ex: GoDaddy, Namecheap, Zambezia..."
                    className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Telefone de contacto</label>
                  <input
                    type="tel"
                    value={form.customerPhone}
                    onChange={e => setForm(f => ({ ...f, customerPhone: e.target.value }))}
                    placeholder="ex: +258 84 000 0000"
                    className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Anos de renovação</label>
                  <select
                    value={form.years}
                    onChange={e => setForm(f => ({ ...f, years: e.target.value }))}
                    className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 bg-white"
                  >
                    {[1, 2, 3, 4, 5].map(y => <option key={y} value={y}>{y} ano{y > 1 ? 's' : ''}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowAuthCode(v => !v)}
                  className="text-xs font-semibold text-primary-600 hover:text-primary-800"
                >
                  {showAuthCode ? '▾ Ocultar código de autorização' : '▸ Já tem o código de autorização (EPP)?'}
                </button>
                {showAuthCode && (
                  <div className="mt-2">
                    <input
                      type="password"
                      value={form.authCode}
                      onChange={e => setForm(f => ({ ...f, authCode: e.target.value }))}
                      placeholder="Código EPP / auth code (opcional - pode ser fornecido depois)"
                      className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                    />
                    <p className="text-[11px] text-gray-400 mt-1">O código é guardado de forma cifrada e só é visível à nossa equipa.</p>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-60 text-white font-bold text-sm px-6 py-2.5 rounded-xl transition"
              >
                {submitting ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {submitting ? 'A enviar...' : 'Solicitar Transferência'}
              </button>
            </form>

            {/* Lista de transferências */}
            <div>
              <h2 className="text-base font-bold text-gray-900 mb-3">Os meus pedidos de transferência</h2>
              {transfers.length === 0 ? (
                <div className="bg-white rounded-2xl border border-dashed border-gray-300 p-8 text-center">
                  <ArrowRightLeft className="h-10 w-10 text-gray-300 mx-auto mb-2" />
                  <p className="text-sm text-gray-500">Ainda não tem pedidos de transferência.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {transfers.map(t => {
                    const meta = STATUS_META[t.status] || STATUS_META.requested;
                    const Icon = meta.icon;
                    const cancellable = ['requested', 'in_review'].includes(t.status);
                    return (
                      <div key={t.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 bg-primary-50 border border-primary-100 rounded-xl flex items-center justify-center shrink-0">
                              <Globe className="h-5 w-5 text-primary-600" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-extrabold text-gray-900 text-sm truncate">{t.domain}</span>
                                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${meta.cls}`}>
                                  <Icon className="h-3 w-3" /> {meta.label}
                                </span>
                              </div>
                              <p className="text-[11px] text-gray-400 mt-0.5">
                                {t.years} ano{t.years > 1 ? 's' : ''}{t.currentRegistrar ? ` • de ${t.currentRegistrar}` : ''} • {t.id}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {cancellable && (
                              <button
                                onClick={() => setCancelTarget(t)}
                                className="text-xs font-bold text-red-600 hover:text-red-800 bg-red-50 px-3 py-1.5 rounded-lg border border-red-200 transition"
                              >
                                Cancelar
                              </button>
                            )}
                          </div>
                        </div>

                        {t.timeline && t.timeline.length > 0 && (
                          <div className="mt-3 pt-3 border-t border-gray-100 space-y-1.5">
                            {t.timeline.slice(-3).reverse().map((ev, i) => (
                              <div key={i} className="flex items-start gap-2 text-[11px] text-gray-500">
                                <Clock className="h-3 w-3 mt-0.5 shrink-0 text-gray-400" />
                                <span>
                                  <strong className="text-gray-700">{STATUS_META[ev.status as TransferStatus]?.label || ev.status}</strong>
                                  {ev.note ? ` - ${ev.note}` : ''}
                                  <span className="text-gray-400"> • {new Date(ev.at).toLocaleString('pt-MZ')}</span>
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={!!cancelTarget}
        title="Cancelar Transferência"
        message={`Cancelar o pedido de transferência de "${cancelTarget?.domain}"? Esta ação não pode ser revertida.`}
        confirmText={cancelling ? 'A cancelar...' : 'Sim, Cancelar'}
        cancelText="Voltar"
        variant="danger"
        onConfirm={handleCancel}
        onCancel={() => setCancelTarget(null)}
      />

      {toast && <Toast {...toast} onClose={() => setToast(null)} />}
    </div>
  );
}
