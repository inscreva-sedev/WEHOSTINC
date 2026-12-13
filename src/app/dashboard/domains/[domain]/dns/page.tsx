'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import {
  ArrowLeft, Globe, Plus, RefreshCw, Trash2, Edit3, Check, X,
  Network, AlertTriangle, Clock, Copy, CheckCircle
} from 'lucide-react';
import { auth, User } from '@/lib/auth';
import DashboardNav from '@/components/DashboardNav';
import DashboardSidebar from '@/components/DashboardSidebar';
import PageLoader from '@/components/PageLoader';
import ConfirmModal from '@/components/ConfirmModal';
import Toast from '@/components/Toast';
import { soundEffects } from '@/lib/soundEffects';

interface DnsRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  ttl: number;
  priority?: number;
  fqdn?: string;
}

const TYPE_COLORS: Record<string, string> = {
  A: 'bg-blue-100 text-blue-700',
  AAAA: 'bg-cyan-100 text-cyan-700',
  CNAME: 'bg-purple-100 text-purple-700',
  MX: 'bg-amber-100 text-amber-800',
  TXT: 'bg-gray-100 text-gray-700',
  NS: 'bg-emerald-100 text-emerald-700',
  SRV: 'bg-pink-100 text-pink-700',
  CAA: 'bg-orange-100 text-orange-700',
};

const TYPE_HINTS: Record<string, string> = {
  A: 'Ex: 192.0.2.10',
  AAAA: 'Ex: 2001:db8::1',
  CNAME: 'Ex: www ou app (hostname de destino)',
  MX: 'Ex: 10 mail.dominio.com',
  TXT: 'Texto livre (SPF, verificações, etc.)',
  NS: 'Ex: ns1.outro-provedor.com',
  SRV: 'Ex: 10 5 443 sip.dominio.com',
  CAA: 'Ex: 0 issue "letsencrypt.org"',
};

export default function DnsZonePage() {
  const router = useRouter();
  const params = useParams();
  const { data: session, status } = useSession();
  const domain = decodeURIComponent(String(params?.domain || '')).toLowerCase();

  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<DnsRecord[]>([]);
  const [zoneStatus, setZoneStatus] = useState<string>('active');
  const [nameservers, setNameservers] = useState<string[]>(['ns1.wehosthere.com', 'ns2.wehosthere.com']);
  const [dnsProvider, setDnsProvider] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<{ title?: string; message: string; type: 'success' | 'error' } | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<DnsRecord | null>(null);
  const [form, setForm] = useState({ type: 'A', name: '@', content: '', ttl: '3600' });
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DnsRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/dns-zones/${encodeURIComponent(domain)}`);
      const data = await res.json();
      if (res.ok && data.success) {
        setRecords(data.records || []);
        setZoneStatus(data.zone?.status || 'active');
        if (Array.isArray(data.nameservers) && data.nameservers.length > 0) setNameservers(data.nameservers);
        setDnsProvider(data.dnsProvider || null);
      } else {
        setToast({ title: 'Erro', message: data.error || 'Não foi possível carregar a zona DNS.', type: 'error' });
      }
    } catch (e) {
      setToast({ title: 'Erro', message: 'Falha de comunicação com o servidor.', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [domain]);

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
    load();
  }, [router, session, status, load]);

  const resetForm = () => {
    setForm({ type: 'A', name: '@', content: '', ttl: '3600' });
    setEditing(null);
    setShowForm(false);
  };

  const startEdit = (r: DnsRecord) => {
    setEditing(r);
    setForm({ type: r.type, name: r.name, content: r.content, ttl: String(r.ttl) });
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const url = editing
        ? `/api/dns-zones/${encodeURIComponent(domain)}/records/${editing.id}`
        : `/api/dns-zones/${encodeURIComponent(domain)}/records`;
      const res = await fetch(url, {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: form.type, name: form.name, content: form.content, ttl: parseInt(form.ttl, 10) || 3600 }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        soundEffects.playErrorSound();
        setToast({ title: 'Erro', message: data.error || 'Falha ao guardar registo.', type: 'error' });
        return;
      }
      soundEffects.playSuccessSound();
      setToast({ title: editing ? 'Registo atualizado' : 'Registo criado', message: `${data.record.type} ${data.record.fqdn || ''}`, type: 'success' });
      resetForm();
      await load();
    } catch {
      setToast({ title: 'Erro', message: 'Falha de comunicação.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/dns-zones/${encodeURIComponent(domain)}/records/${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setToast({ title: 'Erro', message: data.error || 'Falha ao eliminar.', type: 'error' });
        return;
      }
      soundEffects.playDeleteEmailSound();
      setToast({ title: 'Eliminado', message: `Registo ${deleteTarget.type} removido.`, type: 'success' });
      setDeleteTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  };

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await fetch(`/api/dns-zones/${encodeURIComponent(domain)}/sync`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        soundEffects.playSuccessSound();
        setToast({ title: 'Sincronizado', message: `Zona publicada em ${data.provider}.`, type: 'success' });
      } else {
        setToast({ title: 'Sync falhou', message: data.error || 'Não foi possível sincronizar.', type: 'error' });
      }
    } catch {
      setToast({ title: 'Erro', message: 'Falha de comunicação.', type: 'error' });
    } finally {
      setSyncing(false);
    }
  };

  const copyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    soundEffects.playCopySound();
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (loading) return <PageLoader text="A carregar zona DNS..." />;
  if (!user) return null;

  const needsPriority = form.type === 'MX' || form.type === 'SRV';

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
            <div>
              <Link href="/dashboard/domains" className="inline-flex items-center text-xs font-semibold text-gray-500 hover:text-primary-600 mb-2">
                <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Voltar aos domínios
              </Link>
              <h1 className="text-xl sm:text-2xl font-black text-gray-900 flex items-center gap-2">
                <Network className="h-6 w-6 text-primary-600" />
                Zona DNS — {domain}
              </h1>
              <p className="text-xs sm:text-sm text-gray-500 mt-1">
                Gerir registos DNS do domínio. As alterações aplicam-se quando a zona estiver ativa nos nameservers da WEHOSTHERE.
              </p>
            </div>

            {zoneStatus === 'suspended' && (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                <p className="text-sm text-red-800">Esta zona DNS está suspensa. Contacte o suporte para reativar.</p>
              </div>
            )}

            {/* Form */}
            {showForm && (
              <form onSubmit={handleSave} className="bg-white rounded-2xl border border-primary-200 shadow-sm p-5 space-y-4">
                <h2 className="text-sm font-bold text-gray-900">{editing ? 'Editar registo' : 'Novo registo DNS'}</h2>
                <div className="grid sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 mb-1">Tipo</label>
                    <select
                      value={form.type}
                      onChange={e => setForm(f => ({ ...f, type: e.target.value }))}
                      className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm bg-white"
                    >
                      {Object.keys(TYPE_COLORS).map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 mb-1">Nome (@ = raiz)</label>
                    <input
                      value={form.name}
                      onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                      placeholder="@ ou www"
                      className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-gray-600 mb-1">Conteúdo / Valor</label>
                    <input
                      value={form.content}
                      onChange={e => setForm(f => ({ ...f, content: e.target.value }))}
                      placeholder={TYPE_HINTS[form.type] || ''}
                      className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 mb-1">TTL (segundos)</label>
                    <select
                      value={form.ttl}
                      onChange={e => setForm(f => ({ ...f, ttl: e.target.value }))}
                      className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm bg-white"
                    >
                      {['300', '600', '1800', '3600', '7200', '21600', '43200', '86400'].map(v => <option key={v} value={v}>{v}</option>)}
                    </select>
                  </div>
                </div>
                <p className="text-[11px] text-gray-400">💡 {TYPE_HINTS[form.type]}</p>
                <div className="flex gap-2">
                  <button type="submit" disabled={saving} className="inline-flex items-center gap-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-60 text-white text-sm font-bold px-4 py-2 rounded-lg transition">
                    {saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    {editing ? 'Guardar alterações' : 'Adicionar registo'}
                  </button>
                  <button type="button" onClick={resetForm} className="inline-flex items-center gap-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-bold px-4 py-2 rounded-lg transition">
                    <X className="h-4 w-4" /> Cancelar
                  </button>
                </div>
              </form>
            )}

            {/* Records table */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="flex items-center justify-between p-4 border-b border-gray-100">
                <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  <Globe className="h-4 w-4 text-primary-600" /> Registos DNS ({records.length})
                </h2>
                {zoneStatus === 'active' && (
                  <div className="flex items-center gap-2">
                    {dnsProvider && (
                      <button
                        onClick={handleSync}
                        disabled={syncing}
                        className="inline-flex items-center gap-1.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-bold px-3 py-2 rounded-lg transition disabled:opacity-60"
                        title={`Publicar zona em ${dnsProvider}`}
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> {syncing ? 'A sincronizar...' : 'Sincronizar'}
                      </button>
                    )}
                    {!showForm && (
                      <button
                        onClick={() => { setShowForm(true); setEditing(null); }}
                        className="inline-flex items-center gap-1.5 bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold px-3 py-2 rounded-lg transition"
                      >
                        <Plus className="h-3.5 w-3.5" /> Adicionar
                      </button>
                    )}
                  </div>
                )}
              </div>

              {records.length === 0 ? (
                <div className="p-10 text-center">
                  <Network className="h-10 w-10 text-gray-300 mx-auto mb-2" />
                  <p className="text-sm text-gray-500 mb-1">Nenhum registo DNS ainda.</p>
                  <p className="text-xs text-gray-400">Adicione registos A, CNAME, MX, TXT para configurar o domínio.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs min-w-[640px]">
                    <thead className="bg-gray-50 text-gray-500 uppercase text-[10px]">
                      <tr>
                        <th className="text-left px-4 py-2.5 font-bold">Tipo</th>
                        <th className="text-left px-4 py-2.5 font-bold">Nome</th>
                        <th className="text-left px-4 py-2.5 font-bold">Conteúdo</th>
                        <th className="text-left px-4 py-2.5 font-bold">TTL</th>
                        <th className="text-right px-4 py-2.5 font-bold">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {records.map(r => (
                        <tr key={r.id} className="hover:bg-gray-50/60">
                          <td className="px-4 py-3">
                            <span className={`inline-block px-2 py-0.5 rounded font-bold text-[10px] ${TYPE_COLORS[r.type] || 'bg-gray-100 text-gray-600'}`}>{r.type}</span>
                          </td>
                          <td className="px-4 py-3 font-mono text-gray-800">
                            <button onClick={() => copyText(r.name === '@' ? domain : `${r.name}.${domain}`, r.id + 'n')} className="hover:text-primary-600 inline-flex items-center gap-1">
                              {r.name === '@' ? <span className="text-primary-600 font-bold">@</span> : r.name}
                              {copiedId === r.id + 'n' ? <CheckCircle className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3 text-gray-300" />}
                            </button>
                          </td>
                          <td className="px-4 py-3 font-mono text-gray-700 max-w-[280px] truncate" title={r.content}>{r.content}</td>
                          <td className="px-4 py-3 text-gray-500 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" />{r.ttl}s</span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button onClick={() => startEdit(r)} className="p-1.5 text-gray-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition" title="Editar">
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button onClick={() => setDeleteTarget(r)} className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition" title="Eliminar">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Info nameservers */}
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 text-xs text-blue-900">
              <p className="font-bold mb-1">Nameservers da zona{dnsProvider ? ` (${dnsProvider})` : ''}</p>
              <p className="mb-2">Configure estes nameservers no registador do domínio:</p>
              <div className="flex flex-wrap gap-2">
                {nameservers.map(ns => (
                  <code key={ns} className="bg-blue-100 px-2 py-1 rounded font-mono">{ns}</code>
                ))}
              </div>
              <p className="mt-2 text-blue-700">A propagação pode demorar até 48h. Enquanto o domínio não apontar para estes nameservers, os registos não têm efeito público.</p>
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={!!deleteTarget}
        title="Eliminar Registo DNS"
        message={`Eliminar o registo ${deleteTarget?.type} ${deleteTarget?.name === '@' ? domain : `${deleteTarget?.name}.${domain}`}? Esta alteração pode afetar o funcionamento do domínio.`}
        confirmText={deleting ? 'A eliminar...' : 'Sim, Eliminar'}
        cancelText="Cancelar"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {toast && <Toast {...toast} onClose={() => setToast(null)} />}
    </div>
  );
}
