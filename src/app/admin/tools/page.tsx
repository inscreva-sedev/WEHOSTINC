'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Wrench,
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  RefreshCw,
  Save,
  Trash2,
  Clock,
  Zap,
  ExternalLink,
  ShieldAlert,
} from 'lucide-react';
import { auth } from '@/lib/auth';
import PageLoader from '@/components/PageLoader';
import Toast from '@/components/Toast';
import type { DomainToolName } from '@/models/DomainToolLog';

interface ToolBreakdown {
  tool: DomainToolName;
  total: number;
  errors: number;
  cached: number;
  avgDurationMs: number;
}

interface LogEntry {
  _id: string;
  tool: DomainToolName;
  query: string;
  normalizedTarget: string;
  success: boolean;
  cached: boolean;
  durationMs: number;
  provider?: string;
  statusCode: number;
  errorMessage?: string;
  ip?: string;
  createdAt: string;
}

interface ToolSettingsState {
  rateLimitMaxRequests: number;
  rateLimitWindowMs: number;
  cacheTtlSeconds: number;
  requestTimeoutMs: number;
  disabledTools: DomainToolName[];
  providers: {
    ianaRdapBootstrapUrl: string;
    rdapFallbackBaseUrl: string;
    dnsResolvers: string[];
    dohPrimaryUrl: string;
    dohSecondaryUrl: string;
    ipPrimaryProvider: 'iana-rdap' | 'ipapi' | 'ipwhois';
    enableWhoisFallback: boolean;
    enableRegistrarCheck: boolean;
  };
}

const ALL_TOOLS: Array<{ id: DomainToolName; label: string }> = [
  { id: 'health', label: 'Domain Health' },
  { id: 'whois', label: 'WHOIS' },
  { id: 'rdap', label: 'RDAP' },
  { id: 'dns', label: 'DNS Lookup' },
  { id: 'propagation', label: 'DNS Propagation' },
  { id: 'reverse-dns', label: 'Reverse DNS (PTR)' },
  { id: 'dnssec', label: 'DNSSEC' },
  { id: 'ip', label: 'IP Lookup' },
  { id: 'nameservers', label: 'Nameservers' },
  { id: 'website', label: 'Website Checker' },
  { id: 'ssl', label: 'SSL Checker' },
  { id: 'ssl-ct', label: 'CT Logs (crt.sh)' },
  { id: 'email', label: 'Email Diagnostics' },
  { id: 'blacklist', label: 'Blacklist DNSBL' },
  { id: 'seo', label: 'SEO & Security Headers' },
  { id: 'network', label: 'Network / Ports / Ping' },
  { id: 'ai', label: 'AI Domain Assistant' },
  { id: 'availability', label: 'Registrar Availability' },
];

export default function AdminDomainToolsPage() {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ title: string; message: string; type: 'success' | 'error' } | null>(null);

  const [toolFilter, setToolFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const [stats, setStats] = useState<{
    totalQueries: number;
    last24hQueries: number;
    successCount: number;
    errorCount: number;
    cachedCount: number;
    cacheHitRate: number;
    errorRate: number;
    avgLatencyMs: number;
    byTool: ToolBreakdown[];
  } | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [recentErrors, setRecentErrors] = useState<LogEntry[]>([]);
  const [settings, setSettings] = useState<ToolSettingsState | null>(null);
  const [resolversText, setResolversText] = useState('1.1.1.1, 8.8.8.8');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        tool: toolFilter,
        status: statusFilter,
        limit: '60',
      });
      const res = await fetch(`/api/admin/tools?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setToast({
          title: 'Erro ao carregar telemetria',
          message: json?.error || 'Não foi possível carregar dados administrativos.',
          type: 'error',
        });
        return;
      }
      setStats(json.stats);
      setLogs(json.logs || []);
      setRecentErrors(json.recentErrors || []);
      if (json.settings) {
        setSettings(json.settings);
        setResolversText((json.settings.providers?.dnsResolvers || ['1.1.1.1', '8.8.8.8']).join(', '));
      }
    } catch {
      setToast({
        title: 'Erro de Rede',
        message: 'Falha ao consultar /api/admin/tools.',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [toolFilter, statusFilter]);

  useEffect(() => {
    const user = auth.getCurrentUser();
    if (!user || !auth.isAdminUser(user)) {
      router.push('/login');
      return;
    }
    setAuthorized(true);
    loadData();
  }, [router, loadData]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const payload: ToolSettingsState = {
        ...settings,
        providers: {
          ...settings.providers,
          dnsResolvers: resolversText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        },
      };
      const res = await fetch('/api/admin/tools', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setToast({ title: 'Erro', message: json?.error || 'Falha ao guardar configurações.', type: 'error' });
      } else {
        setToast({ title: 'Guardado', message: 'Configurações do Domain Tools atualizadas.', type: 'success' });
        if (json.settings) setSettings(json.settings);
      }
    } catch {
      setToast({ title: 'Erro', message: 'Falha de comunicação com o servidor.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleClearCache = async () => {
    try {
      const res = await fetch('/api/admin/tools', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'clear_cache' }),
      });
      const json = await res.json();
      if (res.ok && json?.success) {
        setToast({ title: 'Cache Limpa', message: 'Cache em memória limpa com sucesso.', type: 'success' });
      }
    } catch {
      setToast({ title: 'Erro', message: 'Não foi possível limpar a cache.', type: 'error' });
    }
  };

  const toggleDisabledTool = (toolId: DomainToolName) => {
    if (!settings) return;
    const exists = settings.disabledTools.includes(toolId);
    setSettings({
      ...settings,
      disabledTools: exists
        ? settings.disabledTools.filter((t) => t !== toolId)
        : [...settings.disabledTools, toolId],
    });
  };

  if (!authorized || (loading && !stats)) {
    return <PageLoader text="A carregar gestão do Domain Tools..." />;
  }

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 pb-14">
      {toast && (
        <Toast
          title={toast.title}
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      {/* Header */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="p-2 rounded-xl border border-gray-200 hover:bg-gray-100 text-gray-600 transition"
              title="Voltar ao Admin"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-gray-900 flex items-center gap-2">
                <Wrench className="w-5 h-5 text-cyan-600" />
                <span>Admin - Domain Tools &amp; Diagnóstico Web</span>
              </h1>
              <p className="text-xs text-gray-500">
                Estatísticas de uso, monitorização de erros das APIs, limites e provedores externos
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/tools"
              target="_blank"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-gray-700 transition"
            >
              <span>Abrir /tools</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={handleClearCache}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-800 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpar Cache</span>
            </button>
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* KPI Cards */}
        <section className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <div className="p-4 rounded-2xl bg-white border border-gray-200 shadow-sm">
            <p className="text-xs font-semibold text-gray-500">Total de Consultas</p>
            <p className="text-2xl font-extrabold text-gray-900 mt-1">{stats?.totalQueries ?? 0}</p>
          </div>
          <div className="p-4 rounded-2xl bg-white border border-gray-200 shadow-sm">
            <p className="text-xs font-semibold text-gray-500">Últimas 24h</p>
            <p className="text-2xl font-extrabold text-primary-600 mt-1">{stats?.last24hQueries ?? 0}</p>
          </div>
          <div className="p-4 rounded-2xl bg-white border border-gray-200 shadow-sm">
            <p className="text-xs font-semibold text-gray-500">Taxa de Cache Hit</p>
            <p className="text-2xl font-extrabold text-emerald-600 mt-1">{stats?.cacheHitRate ?? 0}%</p>
          </div>
          <div className="p-4 rounded-2xl bg-white border border-gray-200 shadow-sm">
            <p className="text-xs font-semibold text-gray-500">Taxa de Erros</p>
            <p className="text-2xl font-extrabold text-rose-600 mt-1">{stats?.errorRate ?? 0}%</p>
          </div>
          <div className="p-4 rounded-2xl bg-white border border-gray-200 shadow-sm col-span-2 md:col-span-1">
            <p className="text-xs font-semibold text-gray-500">Latência Média (Live)</p>
            <p className="text-2xl font-extrabold text-indigo-600 mt-1">{stats?.avgLatencyMs ?? 0} ms</p>
          </div>
        </section>

        {/* Breakdown & Errors Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Consumo por Ferramenta */}
          <div className="p-5 rounded-2xl bg-white border border-gray-200 shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-primary-600" />
              <h2 className="font-bold text-gray-900">Consumo &amp; Desempenho por Ferramenta</h2>
            </div>
            {!stats || stats.byTool.length === 0 ? (
              <p className="text-xs text-gray-500">Ainda sem consultas registadas.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-gray-200 text-gray-500 uppercase text-[11px]">
                      <th className="py-2 pr-3">Ferramenta</th>
                      <th className="py-2 px-3">Consultas</th>
                      <th className="py-2 px-3">Cache Hits</th>
                      <th className="py-2 px-3">Erros</th>
                      <th className="py-2 pl-3 text-right">Latência Média</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {stats.byTool.map((row) => (
                      <tr key={row.tool}>
                        <td className="py-2.5 pr-3 font-bold uppercase text-gray-900">{row.tool}</td>
                        <td className="py-2.5 px-3 font-mono">{row.total}</td>
                        <td className="py-2.5 px-3 font-mono text-emerald-700">{row.cached}</td>
                        <td className="py-2.5 px-3 font-mono text-rose-600">{row.errors}</td>
                        <td className="py-2.5 pl-3 font-mono text-right">{row.avgDurationMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Monitorização de Erros das APIs */}
          <div className="p-5 rounded-2xl bg-white border border-gray-200 shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-rose-600" />
              <h2 className="font-bold text-gray-900">Monitorização de Erros das APIs</h2>
            </div>
            {recentErrors.length === 0 ? (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Nenhum erro recente registado nas APIs do Domain Tools.</span>
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {recentErrors.map((errLog) => (
                  <div
                    key={errLog._id}
                    className="p-3 rounded-xl bg-rose-50/60 border border-rose-200 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold uppercase text-rose-800">
                        {errLog.tool} • HTTP {errLog.statusCode}
                      </span>
                      <span className="font-mono text-[11px] text-gray-500">
                        {new Date(errLog.createdAt).toLocaleString('pt-MZ')}
                      </span>
                    </div>
                    <p className="font-mono text-gray-900 truncate">Alvo: {errLog.normalizedTarget}</p>
                    <p className="text-rose-700">{errLog.errorMessage || 'Erro desconhecido'}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Configurações de Limites e Provedores */}
        {settings && (
          <form
            onSubmit={handleSaveSettings}
            className="p-5 sm:p-6 rounded-2xl bg-white border border-gray-200 shadow-sm space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
              <div>
                <h2 className="font-bold text-gray-900 flex items-center gap-2">
                  <Zap className="w-5 h-5 text-amber-500" />
                  <span>Limites de Utilização, Cache &amp; Provedores Externos</span>
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Configure rate limits, TTL de cache em memória, timeouts e provedores de consulta.
                </p>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'A guardar...' : 'Guardar Configurações'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Máx. Requisições / Janela
                </label>
                <input
                  type="number"
                  min={5}
                  max={500}
                  value={settings.rateLimitMaxRequests}
                  onChange={(e) =>
                    setSettings({ ...settings, rateLimitMaxRequests: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Janela Rate Limit (ms)
                </label>
                <input
                  type="number"
                  min={10000}
                  max={3600000}
                  step={1000}
                  value={settings.rateLimitWindowMs}
                  onChange={(e) =>
                    setSettings({ ...settings, rateLimitWindowMs: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Cache TTL (segundos)
                </label>
                <input
                  type="number"
                  min={0}
                  max={86400}
                  value={settings.cacheTtlSeconds}
                  onChange={(e) =>
                    setSettings({ ...settings, cacheTtlSeconds: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Timeout das APIs (ms)
                </label>
                <input
                  type="number"
                  min={2000}
                  max={25000}
                  step={500}
                  value={settings.requestTimeoutMs}
                  onChange={(e) =>
                    setSettings({ ...settings, requestTimeoutMs: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  URL Bootstrap RDAP IANA
                </label>
                <input
                  type="url"
                  value={settings.providers.ianaRdapBootstrapUrl}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      providers: { ...settings.providers, ianaRdapBootstrapUrl: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  RDAP Fallback URL
                </label>
                <input
                  type="url"
                  value={settings.providers.rdapFallbackBaseUrl}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      providers: { ...settings.providers, rdapFallbackBaseUrl: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Resolvedores DNS (separados por vírgula)
                </label>
                <input
                  type="text"
                  value={resolversText}
                  onChange={(e) => setResolversText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  DoH Primário
                </label>
                <input
                  type="url"
                  value={settings.providers.dohPrimaryUrl}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      providers: { ...settings.providers, dohPrimaryUrl: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  DoH Secundário
                </label>
                <input
                  type="url"
                  value={settings.providers.dohSecondaryUrl}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      providers: { ...settings.providers, dohSecondaryUrl: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Provedor Primário de IP
                </label>
                <select
                  value={settings.providers.ipPrimaryProvider}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      providers: {
                        ...settings.providers,
                        ipPrimaryProvider: e.target.value as 'iana-rdap' | 'ipapi' | 'ipwhois',
                      },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm bg-white"
                >
                  <option value="iana-rdap">RDAP / IANA RIR + Geo</option>
                  <option value="ipapi">ipapi.co</option>
                  <option value="ipwhois">ipwho.is</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.providers.enableWhoisFallback}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      providers: { ...settings.providers, enableWhoisFallback: e.target.checked },
                    })
                  }
                  className="rounded border-gray-300 text-primary-600"
                />
                <span>Ativar fallback automático WHOIS (porta 43) quando RDAP não estiver disponível</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.providers.enableRegistrarCheck}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      providers: { ...settings.providers, enableRegistrarCheck: e.target.checked },
                    })
                  }
                  className="rounded border-gray-300 text-primary-600"
                />
                <span>Confirmar disponibilidade comercial via API do Registrar antes do checkout</span>
              </label>
            </div>

            <div>
              <p className="text-xs font-bold text-gray-700 mb-2">
                Estado das Ferramentas (desmarque ou marque para pausar uma ferramenta pública):
              </p>
              <div className="flex flex-wrap gap-2">
                {ALL_TOOLS.map((t) => {
                  const isDisabled = settings.disabledTools.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleDisabledTool(t.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        isDisabled
                          ? 'bg-rose-50 text-rose-700 border-rose-300'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-300'
                      }`}
                    >
                      {isDisabled ? `Pausada: ${t.label}` : `Ativa: ${t.label}`}
                    </button>
                  );
                })}
              </div>
            </div>
          </form>
        )}

        {/* Pesquisas Realizadas */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white border border-gray-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-gray-900 flex items-center gap-2">
              <Database className="w-5 h-5 text-indigo-600" />
              <span>Pesquisas Realizadas ({logs.length})</span>
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={toolFilter}
                onChange={(e) => setToolFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-semibold bg-white"
              >
                <option value="all">Todas as ferramentas</option>
                {ALL_TOOLS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-semibold bg-white"
              >
                <option value="all">Todos os estados</option>
                <option value="success">Sucesso</option>
                <option value="error">Com erro</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-gray-500 uppercase text-[11px]">
                  <th className="py-2.5 pr-3">Ferramenta</th>
                  <th className="py-2.5 px-3">Alvo Consultado</th>
                  <th className="py-2.5 px-3">Provedor</th>
                  <th className="py-2.5 px-3">Estado</th>
                  <th className="py-2.5 px-3">Cache / Latência</th>
                  <th className="py-2.5 px-3">IP Visitante</th>
                  <th className="py-2.5 pl-3 text-right">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-gray-400">
                      Nenhuma pesquisa registada com os filtros selecionados.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log._id} className="hover:bg-gray-50">
                      <td className="py-2.5 pr-3 font-bold uppercase text-primary-700">{log.tool}</td>
                      <td className="py-2.5 px-3 font-mono text-gray-900">{log.normalizedTarget}</td>
                      <td className="py-2.5 px-3 text-gray-600">{log.provider || '-'}</td>
                      <td className="py-2.5 px-3">
                        {log.success ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3 h-3" />
                            OK ({log.statusCode})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold">
                            <AlertTriangle className="w-3 h-3" />
                            Erro ({log.statusCode})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-gray-600">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {log.durationMs} ms {log.cached ? '• HIT' : ''}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-gray-500">{log.ip || '-'}</td>
                      <td className="py-2.5 pl-3 text-right font-mono text-gray-500">
                        {new Date(log.createdAt).toLocaleString('pt-MZ')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
