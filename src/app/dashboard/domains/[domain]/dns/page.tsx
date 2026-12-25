'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import {
  ArrowLeft, Globe, Plus, RefreshCw, Trash2, Edit3, Check, X,
  Network, AlertTriangle, Clock, Copy, CheckCircle, Download, ExternalLink, ShieldCheck,
  Mail, Sparkles, Lock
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

interface PublicDnsRecord {
  host: string;
  type: string;
  value: string;
  ttl: number | null;
  priority?: number | null;
}

const IMPORTABLE_TYPES = new Set(['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV', 'CAA']);

function normalizeNs(ns: string): string {
  return String(ns || '').trim().toLowerCase().replace(/\.+$/, '');
}

function toImportPayload(
  r: PublicDnsRecord,
  zoneDomain: string
): { type: string; name: string; content: string; ttl: number } | null {
  const type = String(r.type || '').toUpperCase();
  if (!IMPORTABLE_TYPES.has(type)) return null;

  const host = normalizeNs(r.host || zoneDomain);
  let name = '@';
  if (host && host !== zoneDomain && host.endsWith(`.${zoneDomain}`)) {
    name = host.slice(0, -(zoneDomain.length + 1));
  }

  let content = String(r.value || '').trim();
  if (!content) return null;

  switch (type) {
    case 'A':
    case 'AAAA':
    case 'TXT':
      break;
    case 'CNAME':
      content = normalizeNs(content);
      break;
    case 'MX': {
      const hostVal = normalizeNs(content);
      const prio = typeof r.priority === 'number' && r.priority >= 0 ? r.priority : 10;
      content = `${prio} ${hostVal}`;
      break;
    }
    case 'SRV': {
      const match = content.match(/^([^:\s]+):(\d+)\s*\(weight\s+(\d+)\)$/i);
      if (!match) return null;
      const prio = typeof r.priority === 'number' && r.priority >= 0 ? r.priority : 0;
      content = `${prio} ${match[3]} ${match[2]} ${normalizeNs(match[1])}`;
      break;
    }
    case 'CAA': {
      const match = content.match(/^(0|128)\s+(issue|issuewild|iodef)\s+(.+)$/i);
      if (!match) return null;
      content = `${match[1]} ${match[2].toLowerCase()} ${match[3].trim()}`;
      break;
    }
    default:
      return null;
  }

  const ttl = Math.min(Math.max(Number(r.ttl) || 3600, 60), 86400);
  return { type, name, content, ttl };
}

function recordDedupKey(r: { type: string; name: string; content: string }): string {
  return `${r.type.toUpperCase()}|${(r.name || '@').toLowerCase()}|${r.content.trim().toLowerCase()}`;
}

const TYPE_COLORS: Record<string, string> = {
  A: 'bg-blue-100 text-blue-700',
  AAAA: 'bg-cyan-100 text-cyan-700',
  CNAME: 'bg-purple-100 text-purple-700',
  MX: 'bg-amber-100 text-amber-800',
  TXT: 'bg-gray-100 text-gray-700',
  NS: 'bg-emerald-100 text-emerald-700',
  SOA: 'bg-slate-100 text-slate-700',
  SRV: 'bg-pink-100 text-pink-700',
  CAA: 'bg-orange-100 text-orange-700',
};

const TYPE_HINTS: Record<string, string> = {
  A: 'Ex: 192.0.2.10',
  AAAA: 'Ex: 2001:db8::1',
  CNAME: 'Ex: cname.vercel-dns.com ou app.dominio.com (hostname de destino)',
  MX: 'Ex: 10 mail.dominio.com',
  TXT: 'Texto livre (SPF, verificações, etc.)',
  NS: 'Ex: ns1.outro-provedor.com',
  SRV: 'Ex: 10 5 443 sip.dominio.com',
  CAA: 'Ex: 0 issue "letsencrypt.org"',
};

interface RecordPayload {
  type: string;
  name: string;
  content: string;
  ttl: number;
}

function normalizeMigaduRecord(raw: any, zoneDomain: string): RecordPayload | null {
  if (!raw) return null;
  const rawType = String(raw.type || '').toUpperCase();
  const rawHost = normalizeNs(raw.name || '@');
  let name = '@';
  if (rawHost && rawHost !== '@' && rawHost !== zoneDomain) {
    name = rawHost.endsWith(`.${zoneDomain}`)
      ? rawHost.slice(0, -(zoneDomain.length + 1))
      : rawHost;
  }
  const value = String(raw.value || '').trim();
  if (!value) return null;
  const ttl = Math.min(Math.max(Number(raw.ttl) || 3600, 60), 86400);

  if (rawType === 'MX') {
    const prio = typeof raw.priority === 'number' && raw.priority >= 0 ? raw.priority : 10;
    return { type: 'MX', name, content: `${prio} ${normalizeNs(value)}`, ttl };
  }
  if (rawType === 'SPF' || rawType === 'DMARC' || rawType === 'TXT') {
    return { type: 'TXT', name, content: value, ttl };
  }
  if (rawType === 'DKIM') {
    const cleanVal = normalizeNs(value);
    if (cleanVal.includes('._domainkey.migadu.com')) {
      return { type: 'CNAME', name, content: cleanVal, ttl };
    }
    return { type: 'TXT', name, content: value, ttl };
  }
  if (rawType === 'CNAME') {
    return { type: 'CNAME', name, content: normalizeNs(value), ttl };
  }
  return null;
}

function buildMigaduFallbackRecords(zoneDomain: string): RecordPayload[] {
  return [
    { type: 'MX', name: '@', content: '10 aspmx1.migadu.com', ttl: 3600 },
    { type: 'MX', name: '@', content: '20 aspmx2.migadu.com', ttl: 3600 },
    { type: 'TXT', name: '@', content: 'v=spf1 include:spf.migadu.com ~all', ttl: 3600 },
    { type: 'TXT', name: '_dmarc', content: `v=DMARC1; p=none; rua=mailto:dmarc@${zoneDomain}`, ttl: 3600 },
    { type: 'CNAME', name: 'key1._domainkey', content: `key1.${zoneDomain}._domainkey.migadu.com`, ttl: 3600 },
    { type: 'CNAME', name: 'key2._domainkey', content: `key2.${zoneDomain}._domainkey.migadu.com`, ttl: 3600 },
    { type: 'CNAME', name: 'key3._domainkey', content: `key3.${zoneDomain}._domainkey.migadu.com`, ttl: 3600 },
    { type: 'SRV', name: '_autodiscover._tcp', content: '0 1 443 autodiscover.migadu.com', ttl: 3600 },
    { type: 'SRV', name: '_imaps._tcp', content: '0 1 993 imap.migadu.com', ttl: 3600 },
    { type: 'SRV', name: '_submissions._tcp', content: '0 1 465 smtp.migadu.com', ttl: 3600 },
    { type: 'CNAME', name: 'autoconfig', content: 'autoconfig.migadu.com', ttl: 3600 },
  ];
}

export default function DnsZonePage() {
  const router = useRouter();
  const params = useParams();
  const { data: session, status } = useSession();
  const domain = decodeURIComponent(String(params?.domain || '')).toLowerCase();

  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<DnsRecord[]>([]);
  const [zoneStatus, setZoneStatus] = useState<string>('active');
  const [nameservers, setNameservers] = useState<string[]>(['ns1.desec.io', 'ns2.desec.org']);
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

  const [publicRecords, setPublicRecords] = useState<PublicDnsRecord[]>([]);
  const [publicProvider, setPublicProvider] = useState<string | null>(null);
  const [publicLoading, setPublicLoading] = useState(false);
  const [publicError, setPublicError] = useState<string | null>(null);
  const [publicCheckedAt, setPublicCheckedAt] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [applyingPreset, setApplyingPreset] = useState<string | null>(null);

  const loadPublicDns = useCallback(async () => {
    if (!domain) return;
    setPublicLoading(true);
    setPublicError(null);
    try {
      const res = await fetch(`/api/tools/dns?domain=${encodeURIComponent(domain)}&type=ALL`);
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setPublicRecords(Array.isArray(json.data.records) ? json.data.records : []);
        setPublicProvider(json.data.provider || null);
        setPublicCheckedAt(json.data.checkedAt || new Date().toISOString());
      } else {
        setPublicError(json.error || 'Não foi possível consultar o DNS público.');
      }
    } catch {
      setPublicError('Falha ao consultar o DNS público.');
    } finally {
      setPublicLoading(false);
    }
  }, [domain]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/dns-zones/${encodeURIComponent(domain)}`, { cache: 'no-store' });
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
    loadPublicDns();
  }, [router, session, status, load, loadPublicDns]);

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
      if (data.dnsSync && data.dnsSync.synced === false && !data.dnsSync.skipped) {
        setToast({
          title: editing ? 'Guardado (sync pendente)' : 'Criado (sync pendente)',
          message: `${data.record.type} ${data.record.fqdn || ''} guardado na BD, mas falhou ao publicar: ${data.dnsSync.error || 'erro de sincronização'}.`,
          type: 'error',
        });
      } else {
        setToast({ title: editing ? 'Registo atualizado' : 'Registo criado', message: `${data.record.type} ${data.record.fqdn || ''}`, type: 'success' });
      }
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
      if (data.dnsSync && data.dnsSync.synced === false && !data.dnsSync.skipped) {
        setToast({
          title: 'Eliminado (sync pendente)',
          message: `Registo ${deleteTarget.type} removido da BD, mas falhou ao publicar: ${data.dnsSync.error || 'erro de sincronização'}.`,
          type: 'error',
        });
      } else {
        setToast({ title: 'Eliminado', message: `Registo ${deleteTarget.type} removido.`, type: 'success' });
      }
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

  const applyRecordsBatch = async (
    candidates: RecordPayload[],
    options?: { label?: string; extraNote?: string }
  ) => {
    const existingKeys = new Set(records.map(r => recordDedupKey(r)));
    const seenBatch = new Set<string>();
    const toCreate = candidates.filter(p => {
      const key = recordDedupKey(p);
      if (existingKeys.has(key) || seenBatch.has(key)) return false;
      seenBatch.add(key);
      return true;
    });

    if (toCreate.length === 0) {
      setToast({
        title: 'Nada para adicionar',
        message: 'Todos estes registos já existem nesta zona.',
        type: 'success',
      });
      return;
    }

    let imported = 0;
    let failed = 0;
    for (const rec of toCreate) {
      try {
        const res = await fetch(`/api/dns-zones/${encodeURIComponent(domain)}/records?skipSync=1`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...rec, skipSync: true }),
        });
        const data = await res.json();
        if (res.ok && data.success) imported += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }

    let syncError: string | null = null;
    if (imported > 0) {
      if (dnsProvider) {
        try {
          const syncRes = await fetch(`/api/dns-zones/${encodeURIComponent(domain)}/sync`, { method: 'POST' });
          const syncData = await syncRes.json();
          if (!syncRes.ok || !syncData.success) {
            syncError = syncData.error || 'Falha ao sincronizar com o provider DNS';
          }
        } catch {
          syncError = 'Falha de comunicação ao sincronizar com o provider DNS';
        }
      }
      soundEffects.playSuccessSound();
      await load();
    } else {
      soundEffects.playErrorSound();
    }

    const skipped = candidates.length - toCreate.length;
    const parts = [`${imported} adicionado${imported === 1 ? '' : 's'}`];
    if (skipped > 0) parts.push(`${skipped} já existiam`);
    if (failed > 0) parts.push(`${failed} falharam`);
    if (syncError) parts.push(`sync pendente: ${syncError}`);
    else if (imported > 0 && dnsProvider) parts.push(`sincronizado em ${dnsProvider}`);
    if (options?.extraNote) parts.push(options.extraNote);

    setToast({
      title: syncError
        ? `${options?.label || 'Operação'} (sync pendente)`
        : imported > 0
          ? `${options?.label || 'Registos adicionados'}`
          : 'Falha ao adicionar registos',
      message: parts.join(', ') + '.',
      type: imported > 0 && !syncError ? 'success' : 'error',
    });
  };

  const handleImportPublic = async () => {
    if (importing || applyingPreset || zoneStatus !== 'active') return;
    const candidates = publicRecords
      .map(r => toImportPayload(r, domain))
      .filter((p): p is RecordPayload => p !== null);

    setImporting(true);
    try {
      await applyRecordsBatch(candidates, { label: 'Importação concluída' });
    } finally {
      setImporting(false);
    }
  };

  const handleApplyMigaduPreset = async () => {
    if (importing || applyingPreset || zoneStatus !== 'active') return;
    setApplyingPreset('migadu');
    try {
      let candidates: RecordPayload[] = [];
      let usedRealApi = false;
      try {
        const res = await fetch(`/api/email-providers/migadu/domains/${encodeURIComponent(domain)}/records`);
        const json = await res.json();
        if (res.ok && json.success && Array.isArray(json.dnsRecords) && json.dnsRecords.length > 0) {
          candidates = json.dnsRecords
            .map((r: any) => normalizeMigaduRecord(r, domain))
            .filter((p: RecordPayload | null): p is RecordPayload => p !== null);
          usedRealApi = candidates.length > 0;
        }
      } catch {
        // Fallback para modelo padrão Migadu
      }

      if (candidates.length === 0) {
        candidates = buildMigaduFallbackRecords(domain);
      }

      await applyRecordsBatch(candidates, {
        label: usedRealApi ? 'E-mail Migadu aplicado' : 'Modelo Migadu aplicado',
        extraNote: usedRealApi
          ? undefined
          : 'se ativar o e-mail no Migadu, adicione também o TXT hosted-email-verify',
      });
    } finally {
      setApplyingPreset(null);
    }
  };

  const handleApplySecurityPreset = async () => {
    if (importing || applyingPreset || zoneStatus !== 'active') return;
    const hasDmarc = records.some(r => r.type === 'TXT' && r.name === '_dmarc');
    const hasCaa = records.some(r => r.type === 'CAA' && r.name === '@');
    const candidates: RecordPayload[] = [];
    if (!hasDmarc) {
      candidates.push({
        type: 'TXT',
        name: '_dmarc',
        content: `v=DMARC1; p=quarantine; pct=100; rua=mailto:dmarc@${domain}`,
        ttl: 3600,
      });
    }
    if (!hasCaa) {
      candidates.push({
        type: 'CAA',
        name: '@',
        content: '0 issue "letsencrypt.org"',
        ttl: 3600,
      });
    }
    if (candidates.length === 0) {
      setToast({
        title: 'Já configurado',
        message: 'Esta zona já tem registos DMARC e CAA.',
        type: 'success',
      });
      return;
    }

    setApplyingPreset('security');
    try {
      await applyRecordsBatch(candidates, { label: 'Segurança aplicada' });
    } finally {
      setApplyingPreset(null);
    }
  };

  const handleApplyWwwPreset = async () => {
    if (importing || applyingPreset || zoneStatus !== 'active') return;
    const hasWww = records.some(r => r.name === 'www' && (r.type === 'CNAME' || r.type === 'A' || r.type === 'AAAA'));
    if (hasWww) {
      setToast({
        title: 'Já configurado',
        message: 'Já existe um registo para www nesta zona.',
        type: 'success',
      });
      return;
    }

    setApplyingPreset('www');
    try {
      await applyRecordsBatch(
        [{ type: 'CNAME', name: 'www', content: domain, ttl: 3600 }],
        { label: 'Subdomínio www criado' }
      );
    } finally {
      setApplyingPreset(null);
    }
  };

  const handlePrefillWebA = () => {
    setEditing(null);
    setForm({ type: 'A', name: '@', content: '', ttl: '3600' });
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const copyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    soundEffects.playCopySound();
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (loading) return <PageLoader text="A carregar zona DNS..." />;
  if (!user) return null;

  const publicNs = Array.from(
    new Set(
      publicRecords
        .filter(r => r.type === 'NS')
        .map(r => normalizeNs(r.value))
        .filter(Boolean)
    )
  );
  const targetNs = nameservers.map(normalizeNs).filter(Boolean);
  const matchedNsCount = publicNs.filter(ns => targetNs.includes(ns)).length;
  const delegationStatus: 'loading' | 'delegated' | 'partial' | 'external' | 'unknown' =
    publicLoading && publicNs.length === 0
      ? 'loading'
      : publicNs.length === 0
        ? 'unknown'
        : matchedNsCount === publicNs.length && matchedNsCount > 0
          ? 'delegated'
          : matchedNsCount > 0
            ? 'partial'
            : 'external';

  const existingRecordKeys = new Set(records.map(r => recordDedupKey(r)));
  const importableCount = publicRecords
    .map(r => toImportPayload(r, domain))
    .filter((p): p is { type: string; name: string; content: string; ttl: number } => {
      return p !== null && !existingRecordKeys.has(recordDedupKey(p));
    }).length;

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
                Zona DNS - {domain}
              </h1>
              <p className="text-xs sm:text-sm text-gray-500 mt-1">
                Gerir registos DNS do domínio. As alterações aplicam-se quando a zona estiver ativa nos nameservers da WEHOSTHERE.
              </p>
            </div>

            {/* Delegation status banner */}
            <div className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              delegationStatus === 'delegated'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : delegationStatus === 'partial' || delegationStatus === 'external'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-gray-50 border-gray-200 text-gray-700'
            }`}>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {delegationStatus === 'delegated' ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full">
                      <ShieldCheck className="h-3.5 w-3.5" /> Delegado à WeHostHere
                    </span>
                  ) : delegationStatus === 'partial' ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-amber-100 text-amber-800 px-2.5 py-1 rounded-full">
                      <AlertTriangle className="h-3.5 w-3.5" /> Delegação parcial
                    </span>
                  ) : delegationStatus === 'external' ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-amber-100 text-amber-800 px-2.5 py-1 rounded-full">
                      <ExternalLink className="h-3.5 w-3.5" /> Gerido noutro provedor
                    </span>
                  ) : delegationStatus === 'loading' ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-gray-200 text-gray-700 px-2.5 py-1 rounded-full">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" /> A verificar nameservers atuais...
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-gray-200 text-gray-700 px-2.5 py-1 rounded-full">
                      <Globe className="h-3.5 w-3.5" /> Nameservers não detetados
                    </span>
                  )}
                  {publicCheckedAt && (
                    <span className="text-[11px] opacity-75">
                      Verificado às {new Date(publicCheckedAt).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                </div>
                {publicNs.length > 0 ? (
                  <p className="text-xs">
                    <span className="font-semibold">NS ativos agora:</span>{' '}
                    {publicNs.map(ns => (
                      <code key={ns} className="inline-block bg-white/70 border border-current/15 px-1.5 py-0.5 rounded font-mono text-[11px] mr-1 mt-0.5">
                        {ns}
                      </code>
                    ))}
                  </p>
                ) : !publicLoading ? (
                  <p className="text-xs opacity-80">
                    {publicError || 'Não foi possível detetar os nameservers públicos deste domínio neste momento.'}
                  </p>
                ) : null}
                {delegationStatus === 'external' && (
                  <p className="text-[11px] opacity-90">
                    Os registos abaixo na tabela &quot;Registos DNS&quot; só ficam ativos na internet quando mudar os nameservers no registador para os NS da zona. Pode importar os registos públicos atuais antes da migração.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => { load(); loadPublicDns(); }}
                disabled={publicLoading}
                className="self-start sm:self-center inline-flex items-center gap-1.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 text-xs font-bold px-3 py-2 rounded-lg transition disabled:opacity-60 shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${publicLoading ? 'animate-spin' : ''}`} />
                Verificar DNS
              </button>
            </div>

            {zoneStatus === 'suspended' && (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                <p className="text-sm text-red-800">Esta zona DNS está suspensa. Contacte o suporte para reativar.</p>
              </div>
            )}

            {(delegationStatus === 'delegated' || delegationStatus === 'partial') && records.length === 0 && zoneStatus === 'active' && (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                <div className="text-xs text-red-900 space-y-1">
                  <p className="font-bold">Atenção: o domínio já aponta para os nossos nameservers, mas esta zona ainda está vazia.</p>
                  <p className="text-red-800">Adicione os registos do site e e-mail (ou use os modelos rápidos abaixo) e clique em <strong>Sincronizar</strong> para que tudo funcione normalmente.</p>
                </div>
              </div>
            )}

            {zoneStatus === 'active' && (
              <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5 space-y-3">
                <div>
                  <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-primary-600" />
                    Sugestões Rápidas (1 clique)
                  </h2>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Aplique modelos prontos sem duplicar registos existentes. Todas as alterações são sincronizadas em lote no final.
                  </p>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <button
                    type="button"
                    onClick={handlePrefillWebA}
                    disabled={importing || !!applyingPreset}
                    className="text-left p-3 rounded-xl border border-gray-200 hover:border-primary-300 hover:bg-primary-50/40 transition disabled:opacity-60"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900">
                      <Globe className="h-3.5 w-3.5 text-blue-600" />
                      Site (A @)
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1">Preencher registo A raiz com o IP do servidor</p>
                  </button>

                  <button
                    type="button"
                    onClick={handleApplyWwwPreset}
                    disabled={importing || !!applyingPreset}
                    className="text-left p-3 rounded-xl border border-gray-200 hover:border-primary-300 hover:bg-primary-50/40 transition disabled:opacity-60"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900">
                      {applyingPreset === 'www' ? <RefreshCw className="h-3.5 w-3.5 animate-spin text-purple-600" /> : <Network className="h-3.5 w-3.5 text-purple-600" />}
                      Subdomínio www
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1">CNAME www apontando para {domain}</p>
                  </button>

                  <button
                    type="button"
                    onClick={handleApplyMigaduPreset}
                    disabled={importing || !!applyingPreset}
                    className="text-left p-3 rounded-xl border border-gray-200 hover:border-primary-300 hover:bg-primary-50/40 transition disabled:opacity-60"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900">
                      {applyingPreset === 'migadu' ? <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-600" /> : <Mail className="h-3.5 w-3.5 text-amber-600" />}
                      E-mail (Migadu)
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1">MX, SPF, DKIM e DMARC (usa API se disponível)</p>
                  </button>

                  <button
                    type="button"
                    onClick={handleApplySecurityPreset}
                    disabled={importing || !!applyingPreset}
                    className="text-left p-3 rounded-xl border border-gray-200 hover:border-primary-300 hover:bg-primary-50/40 transition disabled:opacity-60"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900">
                      {applyingPreset === 'security' ? <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-600" /> : <Lock className="h-3.5 w-3.5 text-emerald-600" />}
                      Segurança &amp; SSL
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1">DMARC quarentena + CAA Let&apos;s Encrypt</p>
                  </button>
                </div>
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
                      {Object.keys(TYPE_COLORS).filter(t => t !== 'SOA').map(t => <option key={t} value={t}>{t}</option>)}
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

            {/* Public live DNS records (read-only) */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-4 border-b border-gray-100">
                <div>
                  <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                    <ExternalLink className="h-4 w-4 text-gray-500" />
                    DNS Público Atual ({publicRecords.length})
                    <span className="text-[10px] font-semibold bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">
                      Somente leitura
                    </span>
                  </h2>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Registos ativos neste momento na internet{publicProvider ? ` (via ${publicProvider})` : ''}, mesmo que o domínio esteja noutro provedor.
                  </p>
                </div>
                {zoneStatus === 'active' && publicRecords.length > 0 && (
                  <button
                    type="button"
                    onClick={handleImportPublic}
                    disabled={importing || importableCount === 0}
                    className="self-start sm:self-center inline-flex items-center gap-1.5 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-xs font-bold px-3 py-2 rounded-lg transition shrink-0"
                    title="Copiar registos públicos compatíveis (A, AAAA, CNAME, MX, TXT, SRV, CAA) para esta zona"
                  >
                    {importing ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                    {importing
                      ? 'A importar...'
                      : importableCount > 0
                        ? `Importar (${importableCount})`
                        : 'Já importado'}
                  </button>
                )}
              </div>

              {publicLoading && publicRecords.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
                  <RefreshCw className="h-4 w-4 animate-spin text-gray-400" /> A consultar DNS público de {domain}...
                </div>
              ) : publicError && publicRecords.length === 0 ? (
                <div className="p-6 text-center text-xs text-red-600">{publicError}</div>
              ) : publicRecords.length === 0 ? (
                <div className="p-6 text-center text-xs text-gray-400">
                  Nenhum registo DNS público encontrado para {domain}.
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs min-w-[640px]">
                      <thead className="bg-gray-50 text-gray-500 uppercase text-[10px]">
                        <tr>
                          <th className="text-left px-4 py-2.5 font-bold">Tipo</th>
                          <th className="text-left px-4 py-2.5 font-bold">Host</th>
                          <th className="text-left px-4 py-2.5 font-bold">Valor</th>
                          <th className="text-left px-4 py-2.5 font-bold">TTL</th>
                          <th className="text-right px-4 py-2.5 font-bold">Importação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {publicRecords.map((r, idx) => {
                          const payload = toImportPayload(r, domain);
                          const alreadyAdded = payload ? existingRecordKeys.has(recordDedupKey(payload)) : false;
                          return (
                            <tr key={`${r.type}-${r.host}-${idx}`} className="hover:bg-gray-50/60">
                              <td className="px-4 py-2.5">
                                <span className={`inline-block px-2 py-0.5 rounded font-bold text-[10px] ${TYPE_COLORS[r.type] || 'bg-gray-100 text-gray-600'}`}>
                                  {r.type}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-gray-700">{r.host}</td>
                              <td className="px-4 py-2.5 font-mono text-gray-700 max-w-[300px] truncate" title={r.priority != null ? `${r.priority} ${r.value}` : r.value}>
                                {r.type === 'MX' && r.priority != null ? `${r.priority} ${r.value}` : r.value}
                              </td>
                              <td className="px-4 py-2.5 text-gray-500 whitespace-nowrap">
                                {r.ttl != null ? `${r.ttl}s` : '-'}
                              </td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                {!payload ? (
                                  <span className="text-[10px] text-gray-400">Gerido pela zona</span>
                                ) : alreadyAdded ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                                    <CheckCircle className="h-3 w-3" /> Na zona
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-semibold text-primary-600">Pronto a importar</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="px-4 py-2.5 bg-gray-50 border-t border-gray-100 text-[11px] text-gray-500 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <span>A consulta pública lista registos do domínio raiz (@). Subdomínios específicos (ex.: www, mail, sub.dominio) devem ser adicionados manualmente se não aparecerem.</span>
                    <Link href={`/tools/dns-lookup?domain=${encodeURIComponent(domain)}`} className="text-primary-600 hover:underline font-semibold shrink-0">
                      Abrir DNS Lookup completo
                    </Link>
                  </div>
                </>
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
