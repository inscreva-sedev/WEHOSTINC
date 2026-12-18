'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, ArrowRightLeft, Globe, RefreshCw, Clock, CheckCircle, XCircle,
  AlertTriangle, Send, ShieldCheck, Search, ChevronDown, ChevronUp, KeyRound
} from 'lucide-react';
import PageLoader from '@/components/PageLoader';
import Toast from '@/components/Toast';

interface TransferEvent { status: string; note?: string; at: string; by?: string }

interface DomainTransfer {
  _id: string;
  id: string;
  domain: string;
  years: number;
  currentRegistrar?: string;
  customerEmail: string;
  customerName?: string;
  customerPhone?: string;
  status: string;
  timeline: TransferEvent[];
  adminNotes?: string;
  createdAt?: string;
  completedAt?: string;
  hasAuthCode?: boolean;
  authCode?: string;
}

const STATUSES = ['all', 'requested', 'in_review', 'pending_auth', 'submitted', 'completed', 'failed', 'cancelled'];

const STATUS_META: Record<string, { label: string; cls: string }> = {
  requested: { label: 'Pedido recebido', cls: 'bg-blue-100 text-blue-700' },
  in_review: { label: 'Em análise', cls: 'bg-amber-100 text-amber-800' },
  pending_auth: { label: 'A aguardar auth code', cls: 'bg-purple-100 text-purple-700' },
  submitted: { label: 'Submetida', cls: 'bg-indigo-100 text-indigo-700' },
  completed: { label: 'Concluída', cls: 'bg-emerald-100 text-emerald-700' },
  failed: { label: 'Falhou', cls: 'bg-red-100 text-red-700' },
  cancelled: { label: 'Cancelada', cls: 'bg-gray-100 text-gray-600' },
};

export default function AdminDomainTransfersPage() {
  const [loading, setLoading] = useState(true);
  const [transfers, setTransfers] = useState<DomainTransfer[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [detail, setDetail] = useState<DomainTransfer | null>(null);
  const [statusDraft, setStatusDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ title?: string; message: string; type: 'success' | 'error' } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/domain-transfers?all=1');
      const data = await res.json();
      if (data.success) setTransfers(data.transfers || []);
    } catch (e) {
      console.error('Erro ao carregar transferências:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openDetail = async (t: DomainTransfer) => {
    if (expanded === t.id) { setExpanded(null); setDetail(null); return; }
    setExpanded(t.id);
    setStatusDraft(t.status);
    setNoteDraft('');
    try {
      const res = await fetch(`/api/domain-transfers/${t.id}`);
      const data = await res.json();
      if (data.success) setDetail(data.transfer);
    } catch {}
  };

  const saveStatus = async (t: DomainTransfer) => {
    if (saving || !statusDraft) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/domain-transfers/${t.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_status', status: statusDraft, note: noteDraft || undefined }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setToast({ title: 'Erro', message: data.error || 'Falha ao atualizar.', type: 'error' });
        return;
      }
      setToast({ title: 'Atualizado', message: `${t.domain} → ${STATUS_META[statusDraft]?.label || statusDraft}`, type: 'success' });
      setNoteDraft('');
      await load();
      const res2 = await fetch(`/api/domain-transfers/${t.id}`);
      const data2 = await res2.json();
      if (data2.success) setDetail(data2.transfer);
    } finally {
      setSaving(false);
    }
  };

  const filtered = transfers.filter(t => {
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return t.domain.toLowerCase().includes(q) || t.customerEmail.toLowerCase().includes(q) || (t.customerName || '').toLowerCase().includes(q);
    }
    return true;
  });

  const counts = transfers.reduce((acc, t) => { acc[t.status] = (acc[t.status] || 0) + 1; return acc; }, {} as Record<string, number>);

  if (loading) return <PageLoader text="A carregar transferências..." />;

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6">
        <div className="mb-6">
          <Link href="/admin" className="inline-flex items-center text-xs font-semibold text-gray-500 hover:text-primary-600 mb-2">
            <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Voltar ao admin
          </Link>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
            <ArrowRightLeft className="h-6 w-6 text-primary-600" /> Transferências de Domínio
          </h1>
          <p className="text-sm text-gray-500 mt-1">Gerir pedidos de transferência de domínios para a WEHOSTHERE.</p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          {[
            { key: 'requested', label: 'Novos pedidos', icon: Clock },
            { key: 'in_review', label: 'Em análise', icon: RefreshCw },
            { key: 'pending_auth', label: 'A aguardar auth', icon: ShieldCheck },
            { key: 'completed', label: 'Concluídas', icon: CheckCircle },
          ].map(s => (
            <button
              key={s.key}
              onClick={() => setStatusFilter(statusFilter === s.key ? 'all' : s.key)}
              className={`bg-white rounded-xl border p-3 text-left transition ${statusFilter === s.key ? 'border-primary-500 ring-1 ring-primary-500' : 'border-gray-200 hover:border-gray-300'}`}
            >
              <div className="flex items-center gap-2 text-gray-500 text-[11px] font-bold uppercase">
                <s.icon className="h-3.5 w-3.5" /> {s.label}
              </div>
              <div className="text-xl font-black text-gray-900 mt-1">{counts[s.key] || 0}</div>
            </button>
          ))}
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Pesquisar domínio, cliente ou email..."
              className="w-full border border-gray-300 rounded-xl pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-500"
          >
            {STATUSES.map(s => <option key={s} value={s}>{s === 'all' ? 'Todos os estados' : (STATUS_META[s]?.label || s)}</option>)}
          </select>
          <button onClick={load} className="inline-flex items-center gap-2 bg-white border border-gray-300 rounded-xl px-4 py-2.5 text-sm font-bold text-gray-700 hover:bg-gray-50">
            <RefreshCw className="h-4 w-4" /> Atualizar
          </button>
        </div>

        {/* List */}
        <div className="space-y-3">
          {filtered.length === 0 && (
            <div className="bg-white rounded-2xl border border-dashed border-gray-300 p-10 text-center">
              <ArrowRightLeft className="h-10 w-10 text-gray-300 mx-auto mb-2" />
              <p className="text-sm text-gray-500">Nenhum pedido de transferência encontrado.</p>
            </div>
          )}
          {filtered.map(t => {
            const meta = STATUS_META[t.status] || STATUS_META.requested;
            const isOpen = expanded === t.id;
            return (
              <div key={t.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                <button onClick={() => openDetail(t)} className="w-full text-left p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50/50 transition">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 bg-primary-50 border border-primary-100 rounded-xl flex items-center justify-center shrink-0">
                      <Globe className="h-5 w-5 text-primary-600" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-gray-900">{t.domain}</span>
                        <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${meta.cls}`}>{meta.label}</span>
                      </div>
                      <p className="text-[11px] text-gray-400 mt-0.5">
                        {t.customerName || t.customerEmail} • {t.customerEmail}
                        {t.currentRegistrar ? ` • de ${t.currentRegistrar}` : ''} • {t.years} ano{t.years > 1 ? 's' : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[11px] text-gray-400">{t.createdAt ? new Date(t.createdAt).toLocaleDateString('pt-MZ') : ''}</span>
                    {isOpen ? <ChevronUp className="h-4 w-4 text-gray-400" /> : <ChevronDown className="h-4 w-4 text-gray-400" />}
                  </div>
                </button>

                {isOpen && (
                  <div className="border-t border-gray-100 p-4 sm:p-5 bg-gray-50/50 space-y-4">
                    <div className="grid sm:grid-cols-2 gap-4 text-xs">
                      <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-1.5">
                        <p className="font-bold text-gray-700">Cliente</p>
                        <p className="text-gray-600">{detail?.customerName || '-'}</p>
                        <p className="text-gray-600">{detail?.customerEmail}</p>
                        {detail?.customerPhone && <p className="text-gray-600">📞 {detail.customerPhone}</p>}
                        <p className="text-gray-400">Pedido: {t.id}</p>
                      </div>
                      <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-1.5">
                        <p className="font-bold text-gray-700">Auth Code (EPP)</p>
                        {detail?.authCode ? (
                          <div className="flex items-center gap-2">
                            <code className="bg-gray-100 px-2 py-1 rounded font-mono text-gray-800 break-all">{detail.authCode}</code>
                            <button
                              onClick={() => { navigator.clipboard.writeText(detail.authCode!); setToast({ message: 'Auth code copiado', type: 'success' }); }}
                              className="text-primary-600 hover:text-primary-800 font-bold shrink-0"
                            >Copiar</button>
                          </div>
                        ) : detail?.hasAuthCode || t.hasAuthCode ? (
                          <p className="text-gray-500">Disponível no detalhe (recarregue)</p>
                        ) : (
                          <p className="text-amber-600 flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" /> Não fornecido pelo cliente</p>
                        )}
                      </div>
                    </div>

                    {/* Timeline */}
                    <div>
                      <p className="text-xs font-bold text-gray-700 mb-2">Histórico</p>
                      <div className="space-y-1.5">
                        {(detail?.timeline || t.timeline || []).slice().reverse().map((ev, i) => (
                          <div key={i} className="flex items-start gap-2 text-[11px] text-gray-500">
                            <Clock className="h-3 w-3 mt-0.5 shrink-0 text-gray-400" />
                            <span>
                              <strong className="text-gray-700">{STATUS_META[ev.status]?.label || ev.status}</strong>
                              {ev.note ? ` - ${ev.note}` : ''}
                              <span className="text-gray-400"> • {new Date(ev.at).toLocaleString('pt-MZ')} {ev.by ? `• ${ev.by}` : ''}</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Update status */}
                    <div className="bg-white rounded-xl border border-gray-200 p-3">
                      <p className="text-xs font-bold text-gray-700 mb-2 flex items-center gap-1"><Send className="h-3.5 w-3.5" /> Atualizar estado</p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <select
                          value={statusDraft}
                          onChange={e => setStatusDraft(e.target.value)}
                          className="border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white flex-1"
                        >
                          {STATUSES.filter(s => s !== 'all').map(s => <option key={s} value={s}>{STATUS_META[s]?.label || s}</option>)}
                        </select>
                        <input
                          value={noteDraft}
                          onChange={e => setNoteDraft(e.target.value)}
                          placeholder="Nota interna (opcional, visível no histórico)"
                          className="border border-gray-300 rounded-lg px-3 py-2 text-sm flex-2 min-w-0"
                        />
                        <button
                          onClick={() => saveStatus(t)}
                          disabled={saving || statusDraft === t.status}
                          className="bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-bold px-4 py-2 rounded-lg transition whitespace-nowrap"
                        >
                          {saving ? 'A salvar...' : 'Guardar'}
                        </button>
                      </div>
                      {detail?.adminNotes && <p className="text-[11px] text-gray-400 mt-2">Notas admin: {detail.adminNotes}</p>}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {toast && <Toast {...toast} onClose={() => setToast(null)} />}
    </div>
  );
}
