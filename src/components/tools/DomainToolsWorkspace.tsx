'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Search,
  Globe,
  Database,
  Cpu,
  Server,
  Activity,
  ShieldCheck,
  Loader2,
  AlertCircle,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Zap,
  Sparkles,
  Mail,
  HardDrive,
  Code2,
  RefreshCw,
  FileDown,
  HeartPulse,
  Radio,
  Bot,
  Network,
  ShieldAlert,
  FileSearch,
  History,
  Lock,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import { downloadDomainToolPdfReport, type AnyDomainToolResult } from '@/lib/domainTools/pdfReport';
import type {
  AiDomainAnalysisResult,
  BlacklistCheckResult,
  CertificateTransparencyResult,
  DomainToolTab,
  DnsPropagationResult,
  DnsRecordType,
  DnssecResult,
  DomainHealthDashboardResult,
  EmailDiagnosticsResult,
  NetworkDiagnosticsResult,
  RdapWhoisResult,
  DnsLookupResult,
  IpLookupResult,
  NameserverLookupResult,
  ReverseDnsResult,
  SeoAndWebsiteAuditResult,
  WebsiteCheckResult,
  SslCheckResult,
  DomainAvailabilityCheckResult,
} from '@/lib/domainTools/types';
import {
  RdapWhoisView,
  DnsLookupView,
  IpLookupView,
  NameserverLookupView,
  WebsiteCheckView,
  SslCheckView,
} from './DomainToolsResults';
import {
  AiDomainAssistantView,
  BlacklistView,
  DnsPropagationView,
  DnssecView,
  DomainHealthView,
  DomainMonitoringPanel,
  EmailDiagnosticsView,
  NetworkDiagnosticsView,
  ReverseDnsView,
  SeoAndWebsiteAuditView,
} from './DomainToolsExpandedViews';
import DeveloperToolsPanel from './DeveloperToolsPanel';

export interface DomainToolsWorkspaceProps {
  initialTool?: DomainToolTab;
  initialQuery?: string;
  pageTitle?: string;
  pageSubtitle?: string;
  lockRouteCanonical?: boolean;
}

type ToolCategoryId =
  | 'popular'
  | 'domain-dns'
  | 'ssl-security'
  | 'email'
  | 'ip-network'
  | 'website-seo'
  | 'ai-monitoring'
  | 'developer'
  | 'all';

const TOOL_CATEGORIES: Array<{ id: ToolCategoryId; label: string }> = [
  { id: 'popular', label: 'Principais' },
  { id: 'domain-dns', label: 'Domínio & DNS' },
  { id: 'ssl-security', label: 'SSL' },
  { id: 'email', label: 'Email' },
  { id: 'ip-network', label: 'IP & Rede' },
  { id: 'website-seo', label: 'Web & SEO' },
  { id: 'ai-monitoring', label: 'IA & Monitor' },
  { id: 'developer', label: 'Dev Tools' },
  { id: 'all', label: 'Todas (17)' },
];

const TOOL_TABS: Array<{
  id: DomainToolTab;
  category: ToolCategoryId;
  label: string;
  shortLabel: string;
  href: string;
  placeholder: string;
  icon: typeof Globe;
  summary: string;
  popular?: boolean;
}> = [
  {
    id: 'health',
    category: 'ai-monitoring',
    label: 'Domain Health Audit',
    shortLabel: 'Health Score',
    href: '/tools/domain-health',
    placeholder: 'Ex.: wehosthere.com',
    icon: HeartPulse,
    summary: 'Auditoria completa (0–100) combinando DNS, SSL, E-mail, HTTP, Security Headers e DNSSEC.',
    popular: true,
  },
  {
    id: 'whois',
    category: 'domain-dns',
    label: 'WHOIS / RDAP',
    shortLabel: 'WHOIS / RDAP',
    href: '/tools/whois-lookup',
    placeholder: 'Ex.: wehosthere.com ou empresa.co.mz',
    icon: Globe,
    summary: 'Registrar, datas de criação e expiração, estados EPP, nameservers e fallback WHOIS.',
    popular: true,
  },
  {
    id: 'dns',
    category: 'domain-dns',
    label: 'DNS Lookup',
    shortLabel: 'DNS Lookup',
    href: '/tools/dns-lookup',
    placeholder: 'Ex.: wehosthere.com',
    icon: Database,
    summary: 'Consulta registos A, AAAA, MX, CNAME, TXT, NS, SOA, CAA e SRV com TTL e prioridade.',
    popular: true,
  },
  {
    id: 'propagation',
    category: 'domain-dns',
    label: 'DNS Propagation',
    shortLabel: 'Propagation',
    href: '/tools',
    placeholder: 'Ex.: wehosthere.com',
    icon: RefreshCw,
    summary: 'Compara registos DNS entre Cloudflare, Google, Quad9, OpenDNS e AdGuard.',
  },
  {
    id: 'nameservers',
    category: 'domain-dns',
    label: 'Nameserver Lookup',
    shortLabel: 'Nameservers',
    href: '/tools/nameserver-lookup',
    placeholder: 'Ex.: google.com',
    icon: Server,
    summary: 'Identifica servidores NS autoritativos, IPs IPv4/IPv6 e estado SOA/NS.',
  },
  {
    id: 'dnssec',
    category: 'domain-dns',
    label: 'DNSSEC Checker',
    shortLabel: 'DNSSEC',
    href: '/tools',
    placeholder: 'Ex.: cloudflare.com',
    icon: Lock,
    summary: 'Valida registos DS/DNSKEY e flag AD criptográfica via DoH.',
  },
  {
    id: 'ssl',
    category: 'ssl-security',
    label: 'SSL & TLS Checker',
    shortLabel: 'SSL / TLS',
    href: '/tools/ssl-checker',
    placeholder: 'Ex.: wehosthere.com',
    icon: ShieldCheck,
    summary: 'Emissor, expiração, cadeia X.509 completa, versões TLS 1.3/1.2/1.1 e SANs.',
    popular: true,
  },
  {
    id: 'email',
    category: 'email',
    label: 'Email Diagnostics',
    shortLabel: 'Email / SPF / DMARC',
    href: '/tools/email-diagnostics',
    placeholder: 'Ex.: wehosthere.com',
    icon: Mail,
    summary: 'Auditoria de MX, SPF, DKIM, DMARC, entregabilidade e handshake SMTP/STARTTLS.',
    popular: true,
  },
  {
    id: 'blacklist',
    category: 'email',
    label: 'Blacklist Checker',
    shortLabel: 'Blacklist DNSBL',
    href: '/tools',
    placeholder: 'Ex.: wehosthere.com ou 1.1.1.1',
    icon: ShieldAlert,
    summary: 'Verifica IP/domínio em listas negras DNSBL (Spamhaus, Barracuda, SpamCop, SORBS).',
  },
  {
    id: 'ip',
    category: 'ip-network',
    label: 'IP & ASN Lookup',
    shortLabel: 'IP Lookup',
    href: '/tools/ip-lookup',
    placeholder: 'Ex.: 1.1.1.1 ou 2606:4700:4700::1111',
    icon: Cpu,
    summary: 'Geolocalização, ISP, organização, ASN, prefixo CIDR e dados públicos RDAP.',
  },
  {
    id: 'reverse-dns',
    category: 'ip-network',
    label: 'Reverse DNS (PTR)',
    shortLabel: 'Reverse DNS',
    href: '/tools',
    placeholder: 'Ex.: 8.8.8.8',
    icon: Server,
    summary: 'Resolve zonas .in-addr.arpa e .ip6.arpa para identificar hostnames PTR.',
  },
  {
    id: 'network',
    category: 'ip-network',
    label: 'Network & Ports',
    shortLabel: 'Ping / Trace / Ports',
    href: '/tools',
    placeholder: 'Ex.: wehosthere.com ou 1.1.1.1',
    icon: Network,
    summary: 'Ping TCP RTT, verificação segura de portas padrão, rota ASN e reputação IP.',
  },
  {
    id: 'website',
    category: 'website-seo',
    label: 'Website Checker',
    shortLabel: 'Website / HTTP',
    href: '/tools',
    placeholder: 'Ex.: https://www.wehosthere.com',
    icon: Activity,
    summary: 'Estado HTTP, código, latência ms e cadeia de redirecionamentos anti-SSRF.',
  },
  {
    id: 'seo',
    category: 'website-seo',
    label: 'SEO & Security Headers',
    shortLabel: 'SEO & Headers',
    href: '/tools',
    placeholder: 'Ex.: wehosthere.com',
    icon: FileSearch,
    summary: 'Security Headers, HSTS, Robots.txt, Sitemap.xml, Meta Tags e Tecnologias.',
  },
  {
    id: 'ai',
    category: 'ai-monitoring',
    label: 'AI Domain Assistant',
    shortLabel: 'AI Assistant',
    href: '/tools',
    placeholder: 'Ex.: wehosthere.com',
    icon: Bot,
    summary: 'Explica falhas reais do diagnóstico e gera registos SPF/DMARC/CAA para copiar.',
    popular: true,
  },
  {
    id: 'monitoring',
    category: 'ai-monitoring',
    label: 'Domain Monitoring',
    shortLabel: 'Monitoring',
    href: '/tools',
    placeholder: 'Ex.: wehosthere.com',
    icon: Radio,
    summary: 'Monitorização contínua de disponibilidade HTTP, SSL e alterações DNS com alertas.',
  },
  {
    id: 'developer',
    category: 'developer',
    label: 'Developer Tools',
    shortLabel: 'Dev Tools',
    href: '/tools/developer-tools',
    placeholder: 'Execução local imediata',
    icon: Code2,
    summary: 'URL, Base64, JSON, JWT, Unix Timestamp, UUID, Hash MD5/SHA-256 e Regex.',
  },
];

const DNS_TYPES: DnsRecordType[] = ['ALL', 'A', 'AAAA', 'MX', 'CNAME', 'TXT', 'NS', 'SOA', 'CAA', 'SRV'];

const PDF_SUPPORTED_TOOLS = new Set<DomainToolTab>([
  'health',
  'whois',
  'dns',
  'ip',
  'nameservers',
  'website',
  'ssl',
]);

const SEARCH_BAR_TOOLS = new Set<DomainToolTab>([
  'health',
  'whois',
  'dns',
  'propagation',
  'dnssec',
  'ip',
  'reverse-dns',
  'nameservers',
  'website',
  'ssl',
  'email',
  'blacklist',
  'seo',
  'network',
  'ai',
]);

function extractCandidateDomain(input: string, activeTool: DomainToolTab): string | null {
  if (activeTool === 'ip' || activeTool === 'reverse-dns' || activeTool === 'developer') return null;
  const trimmed = input.trim();
  if (!trimmed || /^(\d{1,3}\.){3}\d{1,3}$/.test(trimmed) || (trimmed.includes(':') && !trimmed.includes('http'))) {
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const u = new URL(trimmed);
        return u.hostname.replace(/^www\./i, '').toLowerCase();
      } catch {
        return null;
      }
    }
    return null;
  }
  const clean = trimmed
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split('?')[0]
    .replace(/^www\./i, '')
    .toLowerCase();
  return clean.includes('.') ? clean : null;
}

export default function DomainToolsWorkspace({
  initialTool = 'health',
  initialQuery = '',
  pageTitle = 'WeHostHere Domain Tools',
  pageSubtitle = 'Consulte domínios, DNS, SSL/TLS, e-mail e segurança em tempo real.',
  lockRouteCanonical = false,
}: DomainToolsWorkspaceProps) {
  const router = useRouter();
  const [activeCategory, setActiveCategory] = useState<ToolCategoryId>('popular');
  const [showAllCatalog, setShowAllCatalog] = useState(false);
  const [toolFilter, setToolFilter] = useState('');
  const [activeTool, setActiveTool] = useState<DomainToolTab>(initialTool);
  const [query, setQuery] = useState<string>(initialQuery);
  const [dnsType, setDnsType] = useState<DnsRecordType>('ALL');
  const [whoisMode, setWhoisMode] = useState<'auto' | 'whois'>('auto');
  const [dkimSelector, setDkimSelector] = useState('');
  const [aiQuestion, setAiQuestion] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<any>(null);
  const [resultTool, setResultTool] = useState<DomainToolTab | null>(null);
  const [meta, setMeta] = useState<{ cached: boolean; durationMs: number } | null>(null);
  const [searchedInput, setSearchedInput] = useState<string>(initialQuery);

  // Auxiliary fetches (CT logs + AI explanation from Health tab)
  const [ctData, setCtData] = useState<CertificateTransparencyResult | null>(null);
  const [ctLoading, setCtLoading] = useState(false);
  const [aiFromHealth, setAiFromHealth] = useState<AiDomainAnalysisResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  // Recent queries history
  const [history, setHistory] = useState<Array<{ tool: DomainToolTab; query: string }>>([]);

  // Commercial availability + PDF state
  const [availLoading, setAvailLoading] = useState(false);
  const [availError, setAvailError] = useState<string | null>(null);
  const [availResult, setAvailResult] = useState<DomainAvailabilityCheckResult | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const currentTab = TOOL_TABS.find((t) => t.id === activeTool) || TOOL_TABS[0];

  const pushHistory = (tool: DomainToolTab, q: string) => {
    try {
      setHistory((prev) => {
        const next = [{ tool, query: q }, ...prev.filter((h) => !(h.tool === tool && h.query === q))].slice(0, 8);
        localStorage.setItem('wehosthere_tools_history', JSON.stringify(next));
        return next;
      });
    } catch {}
  };

  useEffect(() => {
    try {
      const saved = localStorage.getItem('wehosthere_tools_history');
      if (saved) setHistory(JSON.parse(saved));
    } catch {}
  }, []);

  const runSearch = useCallback(
    async (
      targetTool: DomainToolTab,
      rawTarget: string,
      overrideDnsType?: DnsRecordType,
      overrideWhoisMode?: 'auto' | 'whois'
    ) => {
      if (targetTool === 'developer' || targetTool === 'monitoring') {
        return;
      }

      const cleaned = rawTarget.trim();
      if (!cleaned) {
        setError('Introduza um domínio, endereço IP ou URL para iniciar a consulta.');
        return;
      }

      setLoading(true);
      setError(null);
      setAvailResult(null);
      setAvailError(null);
      setCtData(null);
      setAiFromHealth(null);
      setSearchedInput(cleaned);

      try {
        let endpoint = `/api/tools/${targetTool}`;
        const body: Record<string, any> = { query: cleaned };

        if (targetTool === 'dns' || targetTool === 'propagation') {
          body.type = overrideDnsType || (targetTool === 'propagation' && dnsType === 'ALL' ? 'A' : dnsType);
        } else if (targetTool === 'whois') {
          const mode = overrideWhoisMode || whoisMode;
          endpoint = mode === 'whois' ? '/api/tools/whois' : '/api/tools/rdap';
          body.type = mode;
        } else if (targetTool === 'email' && dkimSelector.trim()) {
          body.type = dkimSelector.trim();
        } else if (targetTool === 'ai') {
          endpoint = '/api/tools/ai-assistant';
          body.domain = cleaned;
          if (aiQuestion.trim()) body.question = aiQuestion.trim();
        }

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const rawText = await res.text();
        let json: any = null;
        try {
          json = rawText ? JSON.parse(rawText) : null;
        } catch {
          json = null;
        }

        if (!res.ok || !json?.success) {
          setResult(null);
          setResultTool(null);
          setMeta(null);
          setError(json?.error || `O servidor respondeu com estado HTTP ${res.status}. Tente novamente.`);
          return;
        }

        setResult(json.data);
        setResultTool(targetTool);
        setMeta({ cached: Boolean(json.cached), durationMs: Number(json.durationMs || 0) });
        pushHistory(targetTool, cleaned);

        if (!lockRouteCanonical && typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          params.set('tool', targetTool);
          params.set('q', cleaned);
          window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
        }
      } catch {
        setResult(null);
        setResultTool(null);
        setError('Erro de ligação ao consultar os serviços do servidor. Tente novamente.');
      } finally {
        setLoading(false);
      }
    },
    [dnsType, whoisMode, dkimSelector, aiQuestion, lockRouteCanonical]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const urlTool = sp.get('tool') as DomainToolTab | null;
    const urlQuery = sp.get('q');

    const effectiveTool = urlTool && TOOL_TABS.some((t) => t.id === urlTool) ? urlTool : initialTool;
    if (urlTool && TOOL_TABS.some((t) => t.id === urlTool)) {
      setActiveTool(urlTool);
    }
    if (urlQuery && urlQuery.trim() && SEARCH_BAR_TOOLS.has(effectiveTool)) {
      setQuery(urlQuery.trim());
      runSearch(effectiveTool, urlQuery.trim());
    } else if (initialQuery.trim() && SEARCH_BAR_TOOLS.has(effectiveTool)) {
      runSearch(effectiveTool, initialQuery.trim());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(activeTool, query);
  };

  const handleTabSwitch = (newTool: DomainToolTab) => {
    setActiveTool(newTool);
    setError(null);
    setAiFromHealth(null);
    setCtData(null);

    if (newTool === 'developer' || newTool === 'monitoring') {
      setResult(null);
      setResultTool(null);
      return;
    }

    if (query.trim()) {
      const isIpQuery =
        /^(\d{1,3}\.){3}\d{1,3}$/.test(query.trim()) ||
        (query.includes(':') && !query.includes('http'));
      const ipOnlyTool = newTool === 'ip' || newTool === 'reverse-dns';
      const domainOrIpTool = newTool === 'blacklist' || newTool === 'network';

      if (domainOrIpTool || (ipOnlyTool && isIpQuery) || (!ipOnlyTool && !isIpQuery)) {
        runSearch(newTool, query.trim());
      } else {
        setResult(null);
        setResultTool(null);
        setMeta(null);
      }
    } else {
      setResult(null);
      setResultTool(null);
    }
  };

  const handleLoadCtLogs = async () => {
    const dom = extractCandidateDomain(searchedInput || query, activeTool);
    if (!dom) return;
    setCtLoading(true);
    try {
      const res = await fetch('/api/tools/ssl-ct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: dom }),
      });
      const json = await res.json();
      if (json?.success) setCtData(json.data);
    } finally {
      setCtLoading(false);
    }
  };

  const handleExplainHealthWithAi = async () => {
    if (!result || resultTool !== 'health') return;
    setAiLoading(true);
    try {
      const res = await fetch('/api/tools/ai-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: (result as DomainHealthDashboardResult).domain,
          healthSnapshot: result,
        }),
      });
      const json = await res.json();
      if (json?.success) setAiFromHealth(json.data);
    } finally {
      setAiLoading(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!result || !resultTool || !PDF_SUPPORTED_TOOLS.has(resultTool) || downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      await downloadDomainToolPdfReport(
        { tool: resultTool, data: result } as AnyDomainToolResult,
        meta
      );
    } catch {
      setError('Não foi possível gerar o relatório PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleCheckCommercialAvailability = async (domainToCheck: string) => {
    setAvailLoading(true);
    setAvailError(null);
    try {
      const res = await fetch('/api/tools/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: domainToCheck }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setAvailError(json?.error || 'Não foi possível confirmar a disponibilidade no registrar.');
      } else {
        setAvailResult(json.data);
      }
    } catch {
      setAvailError('Falha ao contactar a API de verificação comercial.');
    } finally {
      setAvailLoading(false);
    }
  };

  const filteredTools = TOOL_TABS.filter((tab) => {
    const term = toolFilter.trim().toLowerCase();
    if (term) {
      return (
        tab.label.toLowerCase().includes(term) ||
        tab.shortLabel.toLowerCase().includes(term) ||
        tab.summary.toLowerCase().includes(term)
      );
    }
    if (activeCategory === 'all') return true;
    if (activeCategory === 'popular') return Boolean(tab.popular) || tab.id === activeTool;
    return tab.category === activeCategory || tab.id === activeTool;
  });

  const candidateDomain = extractCandidateDomain(
    (result && (result.domain || result.hostname)) || searchedInput || query,
    resultTool || activeTool
  );

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950 text-gray-900 dark:text-slate-100 flex flex-col transition-colors duration-300">
      <Navbar />

      {/* Hero Section */}
      <section className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-primary-950 to-slate-900 text-white py-8 sm:py-11 border-b border-white/10">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(59,130,246,0.22),transparent_55%)] pointer-events-none" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-blue-200 mb-3">
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>Diagnóstico Técnico WeHostHere</span>
          </div>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight">{pageTitle}</h1>
          <p className="mt-2 text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">{pageSubtitle}</p>

          {/* Unified Diagnostic Search Box */}
          <form
            onSubmit={handleSubmit}
            className="mt-6 bg-white dark:bg-slate-900 p-2.5 sm:p-3 rounded-2xl shadow-2xl border border-white/20 dark:border-slate-700"
          >
            <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center">
              <div className="md:w-52 shrink-0">
                <select
                  aria-label="Tipo de ferramenta"
                  value={activeTool}
                  onChange={(e) => handleTabSwitch(e.target.value as DomainToolTab)}
                  className="w-full h-12 px-3.5 rounded-xl bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white text-sm font-semibold outline-none focus:ring-2 focus:ring-primary-500 cursor-pointer"
                >
                  {TOOL_TABS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 sm:w-5 sm:h-5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  disabled={activeTool === 'developer' || activeTool === 'monitoring'}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={currentTab.placeholder}
                  aria-label="Domínio, URL ou endereço IP"
                  className="w-full h-12 pl-10 pr-4 rounded-xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-slate-500 text-sm sm:text-base outline-none focus:ring-2 focus:ring-primary-500 disabled:opacity-60"
                />
              </div>

              <button
                type="submit"
                disabled={loading || activeTool === 'developer' || activeTool === 'monitoring'}
                className="h-12 px-6 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:opacity-60 text-white font-bold text-sm shadow-lg transition flex items-center justify-center gap-2 cursor-pointer shrink-0"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>A analisar...</span>
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" />
                    <span>Search</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  const target = query.trim() || 'wehosthere.com';
                  setQuery(target);
                  setActiveTool('health');
                  runSearch('health', target);
                }}
                className="h-12 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm shadow transition flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                title="Executar auditoria completa (DNS, SSL, Email, HTTP, Headers, DNSSEC)"
              >
                <HeartPulse className="w-4 h-4" />
                <span>Quick Audit</span>
              </button>
            </div>

            {/* Secondary contextual controls */}
            <div className="mt-2.5 pt-2.5 border-t border-gray-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500 dark:text-slate-400">
                <span>Exemplos:</span>
                {['wehosthere.com', 'google.com', '1.1.1.1'].map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => {
                      const nextTool: DomainToolTab =
                        ex === '1.1.1.1'
                          ? activeTool === 'reverse-dns' || activeTool === 'network' || activeTool === 'blacklist'
                            ? activeTool
                            : 'ip'
                          : activeTool === 'ip' || activeTool === 'reverse-dns' || activeTool === 'developer'
                            ? 'health'
                            : activeTool;
                      setActiveTool(nextTool);
                      setQuery(ex);
                      runSearch(nextTool, ex);
                    }}
                    className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-slate-800 hover:bg-primary-50 dark:hover:bg-primary-950/60 text-gray-700 dark:text-slate-300 font-mono transition cursor-pointer"
                  >
                    {ex}
                  </button>
                ))}
              </div>

              {activeTool === 'whois' && (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-gray-500 dark:text-slate-400">Protocolo:</span>
                  <button
                    type="button"
                    onClick={() => {
                      setWhoisMode('auto');
                      if (query.trim()) runSearch('whois', query, undefined, 'auto');
                    }}
                    className={`px-2.5 py-0.5 rounded-md font-semibold cursor-pointer ${
                      whoisMode === 'auto' ? 'bg-primary-600 text-white' : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-300'
                    }`}
                  >
                    RDAP (Principal)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWhoisMode('whois');
                      if (query.trim()) runSearch('whois', query, undefined, 'whois');
                    }}
                    className={`px-2.5 py-0.5 rounded-md font-semibold cursor-pointer ${
                      whoisMode === 'whois' ? 'bg-primary-600 text-white' : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-300'
                    }`}
                  >
                    WHOIS Direto
                  </button>
                </div>
              )}

              {activeTool === 'email' && (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-gray-500 dark:text-slate-400">Seletor DKIM opcional:</span>
                  <input
                    type="text"
                    value={dkimSelector}
                    onChange={(e) => setDkimSelector(e.target.value)}
                    placeholder="ex.: google"
                    className="px-2 py-0.5 w-28 rounded bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 font-mono text-gray-900 dark:text-white"
                  />
                </div>
              )}

              {activeTool === 'ai' && (
                <div className="flex items-center gap-1.5 text-xs flex-1 max-w-md">
                  <input
                    type="text"
                    value={aiQuestion}
                    onChange={(e) => setAiQuestion(e.target.value)}
                    placeholder="Pergunta específica (opcional, ex.: porque o SPF falha?)"
                    className="px-2.5 py-0.5 w-full rounded bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white"
                  />
                </div>
              )}
            </div>
          </form>
        </div>
      </section>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-7 space-y-7">
        {/* Categories + Search Tools Filter */}
        <section className="space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {TOOL_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition cursor-pointer ${
                    activeCategory === cat.id
                      ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 border-gray-900 dark:border-white'
                      : 'bg-white dark:bg-slate-900 text-gray-600 dark:text-slate-300 border-gray-200 dark:border-slate-800 hover:border-gray-400'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-52 shrink-0">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={toolFilter}
                onChange={(e) => setToolFilter(e.target.value)}
                placeholder="Buscar ferramenta..."
                className="w-full pl-8 pr-3 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 text-xs outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
          </div>

          {/* Filtered Tool Cards / Selector Grid */}
          <div className="flex flex-wrap gap-2">
            {filteredTools.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTool === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabSwitch(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    isActive
                      ? 'bg-primary-600 text-white border-primary-600 shadow-sm'
                      : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-300 border-gray-200 dark:border-slate-800 hover:border-primary-400'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* DNS / Propagation Type Pills */}
        {(activeTool === 'dns' || activeTool === 'propagation') && (
          <div className="flex flex-wrap items-center gap-2 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 px-1">
              Tipo DNS:
            </span>
            {DNS_TYPES.filter((t) => (activeTool === 'propagation' ? t !== 'ALL' : true)).map((typeOption) => (
              <button
                key={typeOption}
                type="button"
                onClick={() => {
                  setDnsType(typeOption);
                  if (query.trim()) runSearch(activeTool, query, typeOption);
                }}
                className={`px-3 py-1 rounded-lg font-mono text-xs font-bold transition cursor-pointer ${
                  dnsType === typeOption
                    ? 'bg-primary-600 text-white shadow-sm'
                    : 'bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 hover:bg-gray-200 dark:hover:bg-slate-700'
                }`}
              >
                {typeOption}
              </button>
            ))}
          </div>
        )}

        {/* Recent History */}
        {history.length > 0 && activeTool !== 'developer' && activeTool !== 'monitoring' && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1 font-semibold">
              <History className="w-3.5 h-3.5" /> Recentes:
            </span>
            {history.slice(0, 3).map((h, i) => (
              <button
                key={`${h.tool}-${h.query}-${i}`}
                type="button"
                onClick={() => {
                  setActiveTool(h.tool);
                  setQuery(h.query);
                  runSearch(h.tool, h.query);
                }}
                className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 hover:border-primary-400 font-mono text-[11px] cursor-pointer"
              >
                {h.tool}: {h.query}
              </button>
            ))}
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 flex flex-col items-center justify-center text-center gap-3">
            <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
            <div>
              <p className="font-bold text-gray-900 dark:text-white">A executar {currentTab.label}...</p>
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                A validar segurança de rede e a consultar dados reais em tempo real.
              </p>
            </div>
          </div>
        )}

        {/* Error Banner */}
        {!loading && error && (
          <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-rose-900 dark:text-rose-200">Não foi possível concluir a consulta</h3>
              <p className="text-xs sm:text-sm text-rose-700 dark:text-rose-300 mt-1">{error}</p>
            </div>
          </div>
        )}

        {/* Developer Tools Mode */}
        {activeTool === 'developer' && (
          <section className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 shadow-sm">
            <DeveloperToolsPanel />
          </section>
        )}

        {/* Monitoring Mode */}
        {activeTool === 'monitoring' && (
          <section className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 shadow-sm">
            <DomainMonitoringPanel />
          </section>
        )}

        {/* Results Panel */}
        {!loading && result && resultTool && activeTool !== 'developer' && activeTool !== 'monitoring' && (
          <section className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 shadow-sm space-y-5">
            {meta && (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-100 dark:border-slate-800 text-xs text-gray-500 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      meta.cached
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                    }`}
                  >
                    {meta.cached ? 'Cache Hit' : 'Tempo Real'}
                  </span>
                  <span className="font-mono">{meta.durationMs} ms</span>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {(resultTool === 'ssl' || resultTool === 'network') && candidateDomain && (
                    <button
                      type="button"
                      disabled={ctLoading}
                      onClick={handleLoadCtLogs}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-slate-200 font-semibold hover:bg-gray-100 transition cursor-pointer"
                    >
                      {ctLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                      <span>Logs CT (crt.sh)</span>
                    </button>
                  )}

                  {PDF_SUPPORTED_TOOLS.has(resultTool) && (
                    <button
                      type="button"
                      disabled={downloadingPdf}
                      onClick={handleDownloadPdf}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-700 disabled:opacity-60 text-white font-semibold transition cursor-pointer shadow-sm"
                    >
                      {downloadingPdf ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>A gerar PDF...</span>
                        </>
                      ) : (
                        <>
                          <FileDown className="w-3.5 h-3.5" />
                          <span>Baixar Relatório PDF</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => runSearch(activeTool, query)}
                    className="inline-flex items-center gap-1 text-primary-600 dark:text-primary-400 hover:underline font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Atualizar</span>
                  </button>
                </div>
              </div>
            )}

            {resultTool === 'health' && (
              <DomainHealthView
                data={result as DomainHealthDashboardResult}
                onExplainWithAi={handleExplainHealthWithAi}
                aiLoading={aiLoading}
              />
            )}
            {aiFromHealth && resultTool === 'health' && <AiDomainAssistantView data={aiFromHealth} />}

            {resultTool === 'whois' && <RdapWhoisView data={result as RdapWhoisResult} />}
            {resultTool === 'dns' && <DnsLookupView data={result as DnsLookupResult} />}
            {resultTool === 'propagation' && <DnsPropagationView data={result as DnsPropagationResult} />}
            {resultTool === 'dnssec' && <DnssecView data={result as DnssecResult} />}
            {resultTool === 'ip' && <IpLookupView data={result as IpLookupResult} />}
            {resultTool === 'reverse-dns' && <ReverseDnsView data={result as ReverseDnsResult} />}
            {resultTool === 'nameservers' && <NameserverLookupView data={result as NameserverLookupResult} />}
            {resultTool === 'website' && <WebsiteCheckView data={result as WebsiteCheckResult} />}
            {resultTool === 'ssl' && <SslCheckView data={result as SslCheckResult} />}
            {resultTool === 'email' && <EmailDiagnosticsView data={result as EmailDiagnosticsResult} />}
            {resultTool === 'blacklist' && <BlacklistView data={result as BlacklistCheckResult} />}
            {resultTool === 'seo' && <SeoAndWebsiteAuditView data={result as SeoAndWebsiteAuditResult} />}
            {resultTool === 'network' && (
              <NetworkDiagnosticsView data={result as NetworkDiagnosticsResult} ctData={ctData} />
            )}
            {resultTool === 'ssl' && ctData && (
              <NetworkDiagnosticsView
                data={{
                  target: candidateDomain || '',
                  resolvedIp: (result as SslCheckResult).resolvedIp || '',
                  ipVersion: 4,
                  ping: { port: 443, samplesMs: [], minMs: null, avgMs: null, maxMs: null, jitterMs: null, packetLossPercent: 0 },
                  ports: [],
                  trace: { method: 'asn-hop-summary', asn: null, isp: null, country: null, hops: [], note: 'Certificate Transparency Snapshot' },
                  reputation: { isPublic: true, riskLevel: 'low', listedOnBlacklists: 0, reverseDns: [], notes: [] },
                  checkedAt: ctData.checkedAt,
                }}
                ctData={ctData}
              />
            )}
            {resultTool === 'ai' && <AiDomainAssistantView data={result as AiDomainAnalysisResult} />}
          </section>
        )}

        {/* Contextual Commercial CTA */}
        {candidateDomain && (
          <section className="p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-primary-600 to-indigo-700 text-white shadow-xl">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="space-y-2 max-w-2xl">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary-100">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span>Disponibilidade Comercial via Registrar</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-extrabold leading-tight">
                  Queres registar este domínio? Encontra e regista o teu próximo domínio com a WeHostHere.
                </h2>
                <p className="text-xs sm:text-sm text-primary-100">
                  Consultas técnicas de diagnóstico não substituem a confirmação comercial antes do registo de{' '}
                  <strong className="font-mono text-white">{candidateDomain}</strong>.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  disabled={availLoading}
                  onClick={() => handleCheckCommercialAvailability(candidateDomain)}
                  className="px-5 py-3 rounded-xl bg-white text-primary-700 hover:bg-primary-50 font-bold text-sm shadow-lg transition flex items-center gap-2 cursor-pointer"
                >
                  {availLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
                  <span>{availLoading ? 'A confirmar...' : 'Confirmar Disponibilidade'}</span>
                </button>
                <Link
                  href="/dominios"
                  className="px-4 py-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-semibold text-sm transition"
                >
                  Ver Extensões
                </Link>
              </div>
            </div>

            {availError && (
              <div className="mt-4 p-3 rounded-xl bg-rose-950/60 border border-rose-400/40 text-xs text-rose-100">
                {availError}
              </div>
            )}

            {availResult && (
              <div className="mt-4 p-4 rounded-2xl bg-white/10 backdrop-blur border border-white/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  {availResult.isAvailable ? (
                    <CheckCircle2 className="w-6 h-6 text-emerald-300 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-6 h-6 text-amber-300 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-bold text-sm sm:text-base">
                      <span className="font-mono">{availResult.domain}</span> -{' '}
                      {availResult.isAvailable ? 'Disponível para registo!' : 'Já se encontra ocupado'}
                    </p>
                    <p className="text-xs text-primary-100 mt-0.5">
                      Fonte: {availResult.provider} ({availResult.verificationSource}) • {availResult.authoritativeNote}
                    </p>
                  </div>
                </div>

                {availResult.isAvailable ? (
                  <button
                    type="button"
                    onClick={() => router.push(availResult.checkoutUrl)}
                    className="px-5 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold text-xs sm:text-sm transition flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <span>Registar por {availResult.priceMzn.toLocaleString('pt-MZ')} MT/ano</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <Link
                    href="/#contacto"
                    className="px-4 py-2.5 rounded-xl bg-white text-primary-700 hover:bg-primary-50 font-bold text-xs sm:text-sm transition shrink-0"
                  >
                    Transferir ou Solicitar Ajuda
                  </Link>
                )}
              </div>
            )}
          </section>
        )}

        {/* Services Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <Link href="/dominios" className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 hover:border-primary-400 transition group">
            <Globe className="w-6 h-6 text-primary-600 dark:text-primary-400 mb-2" />
            <h3 className="font-bold text-sm text-gray-900 dark:text-white group-hover:text-primary-600">Registar um domínio</h3>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">.co.mz, .com, .org.mz e .net</p>
          </Link>
          <Link href="/#contacto" className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 hover:border-primary-400 transition group">
            <RefreshCw className="w-6 h-6 text-indigo-600 dark:text-indigo-400 mb-2" />
            <h3 className="font-bold text-sm text-gray-900 dark:text-white group-hover:text-primary-600">Transferir um domínio</h3>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">Migração assistida sem downtime</p>
          </Link>
          <Link href="/hospedagem" className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 hover:border-primary-400 transition group">
            <HardDrive className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mb-2" />
            <h3 className="font-bold text-sm text-gray-900 dark:text-white group-hover:text-primary-600">Comprar hospedagem</h3>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">SSD rápido e SSL gratuito 24/7</p>
          </Link>
          <Link href="/site-quote" className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 hover:border-primary-400 transition group">
            <Code2 className="w-6 h-6 text-amber-600 dark:text-amber-400 mb-2" />
            <h3 className="font-bold text-sm text-gray-900 dark:text-white group-hover:text-primary-600">Criar website profissional</h3>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">Sites sob medida com cotação online</p>
          </Link>
          <Link href="/email-corporativo" className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 hover:border-primary-400 transition group">
            <Mail className="w-6 h-6 text-sky-600 dark:text-sky-400 mb-2" />
            <h3 className="font-bold text-sm text-gray-900 dark:text-white group-hover:text-primary-600">Contratar email corporativo</h3>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">Webmail profissional @suaempresa</p>
          </Link>
        </section>

        {/* Directory of All Tools (Collapsed by default to keep UI clean) */}
        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAllCatalog((prev) => !prev)}
            className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-gray-50 dark:hover:bg-slate-800/60 transition cursor-pointer"
          >
            <div>
              <h2 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white">
                Catálogo das 17 Ferramentas WeHostHere
              </h2>
              <p className="text-xs text-gray-500 dark:text-slate-400">
                Clique para ver todas as ferramentas e descrições rápidas.
              </p>
            </div>
            <ArrowRight
              className={`w-4 h-4 text-gray-500 transition-transform ${showAllCatalog ? 'rotate-90' : ''}`}
            />
          </button>

          {showAllCatalog && (
            <div className="px-5 pb-5 pt-2 border-t border-gray-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {TOOL_TABS.map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => {
                      handleTabSwitch(tool.id);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="text-left p-3.5 rounded-2xl bg-gray-50 dark:bg-slate-800/60 border border-gray-200/80 dark:border-slate-700/80 hover:border-primary-400 transition flex flex-col justify-between gap-1.5 cursor-pointer"
                  >
                    <span className="flex items-center gap-2 text-primary-600 dark:text-primary-400 font-bold text-xs sm:text-sm">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{tool.label}</span>
                    </span>
                    <p className="text-xs text-gray-600 dark:text-slate-300 leading-snug">{tool.summary}</p>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-950 py-6 text-center text-xs text-gray-500 dark:text-slate-400">
        <div className="max-w-6xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <p>© {new Date().getFullYear()} WEHOSTHERE - Domain Tools &amp; Infraestrutura Web.</p>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/tools/domain-health" className="hover:text-primary-600">Domain Health</Link>
            <Link href="/tools/whois-lookup" className="hover:text-primary-600">WHOIS Lookup</Link>
            <Link href="/tools/dns-lookup" className="hover:text-primary-600">DNS Lookup</Link>
            <Link href="/tools/email-diagnostics" className="hover:text-primary-600">Email Diagnostics</Link>
            <Link href="/tools/ssl-checker" className="hover:text-primary-600">SSL Checker</Link>
            <Link href="/tools/developer-tools" className="hover:text-primary-600">Dev Tools</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
