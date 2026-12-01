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
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import type {
  DomainToolTab,
  DnsRecordType,
  RdapWhoisResult,
  DnsLookupResult,
  IpLookupResult,
  NameserverLookupResult,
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

export interface DomainToolsWorkspaceProps {
  initialTool?: DomainToolTab;
  initialQuery?: string;
  pageTitle?: string;
  pageSubtitle?: string;
  lockRouteCanonical?: boolean;
}

const TOOL_TABS: Array<{
  id: DomainToolTab;
  label: string;
  shortLabel: string;
  href: string;
  placeholder: string;
  sample: string;
  icon: typeof Globe;
  summary: string;
}> = [
  {
    id: 'whois',
    label: 'WHOIS / RDAP',
    shortLabel: 'WHOIS / RDAP',
    href: '/tools/whois-lookup',
    placeholder: 'Ex.: wehosthere.com ou empresa.co.mz',
    sample: 'wehosthere.com',
    icon: Globe,
    summary: 'Consulta o registrar, datas de criação/expiração, estados EPP, nameservers e servidor RDAP/WHOIS.',
  },
  {
    id: 'dns',
    label: 'DNS Lookup',
    shortLabel: 'DNS',
    href: '/tools/dns-lookup',
    placeholder: 'Ex.: wehosthere.com',
    sample: 'wehosthere.com',
    icon: Database,
    summary: 'Inspeciona registos A, AAAA, MX, CNAME, TXT, NS, SOA, CAA e SRV em tempo real.',
  },
  {
    id: 'ip',
    label: 'IP Lookup',
    shortLabel: 'IP',
    href: '/tools/ip-lookup',
    placeholder: 'Ex.: 1.1.1.1 ou 2606:4700:4700::1111',
    sample: '1.1.1.1',
    icon: Cpu,
    summary: 'Identifica país, região, organização, ISP, ASN, prefixo de rede CIDR e dados RIR públicos.',
  },
  {
    id: 'nameservers',
    label: 'Nameservers',
    shortLabel: 'Nameservers',
    href: '/tools/nameserver-lookup',
    placeholder: 'Ex.: google.com',
    sample: 'google.com',
    icon: Server,
    summary: 'Lista os servidores DNS autoritativos, endereços IP resolvidos e estado de resposta SOA/NS.',
  },
  {
    id: 'website',
    label: 'Website Checker',
    shortLabel: 'Website',
    href: '/tools',
    placeholder: 'Ex.: https://www.wehosthere.com',
    sample: 'https://www.wehosthere.com',
    icon: Activity,
    summary: 'Verifica acessibilidade HTTP/HTTPS, código de resposta, latência e redirecionamentos finais.',
  },
  {
    id: 'ssl',
    label: 'SSL Checker',
    shortLabel: 'SSL',
    href: '/tools/ssl-checker',
    placeholder: 'Ex.: wehosthere.com',
    sample: 'wehosthere.com',
    icon: ShieldCheck,
    summary: 'Analisa o certificado SSL/TLS via ligação direta: emissor, validade, SANs e dias restantes.',
  },
];

const DNS_TYPES: DnsRecordType[] = ['ALL', 'A', 'AAAA', 'MX', 'CNAME', 'TXT', 'NS', 'SOA', 'CAA', 'SRV'];

const TOOL_DEEP_GUIDES: Record<
  DomainToolTab,
  { heading: string; details: string; faqs: Array<{ q: string; a: string }> }
> = {
  whois: {
    heading: 'Guia Técnico: WHOIS & RDAP Lookup',
    details:
      'O protocolo RDAP (Registration Data Access Protocol) é o sucessor moderno e estruturado do WHOIS tradicional, utilizando os servidores oficiais listados pela IANA. Quando uma extensão nacional (ccTLD) como .co.mz ainda não disponibiliza RDAP público, a plataforma alterna automaticamente para consulta WHOIS direta via porta 43.',
    faqs: [
      {
        q: 'Qual a diferença entre WHOIS/RDAP e disponibilidade comercial?',
        a: 'O WHOIS/RDAP mostra dados de registo atuais, mas alguns domínios podem estar reservados ou em quarentena no registry. Utilize sempre o botão Confirmar Disponibilidade antes da compra.',
      },
      {
        q: 'Porque alguns contactos aparecem como Redactados?',
        a: 'Por conformidade com o GDPR e serviços de Privacidade WHOIS, registrars ocultam e-mails e telefones pessoais na saída pública.',
      },
    ],
  },
  dns: {
    heading: 'Guia Técnico: DNS Lookup',
    details:
      'A ferramenta DNS Lookup consulta diretamente resolvedores públicos (1.1.1.1 / 8.8.8.8) com redundância via DNS-over-HTTPS (DoH) para verificar se o apontamento de servidores (A/AAAA), e-mail corporativo (MX), validações SPF/DKIM/DMARC (TXT) e CNAME já propagaram.',
    faqs: [
      {
        q: 'Quanto tempo demora a propagação DNS?',
        a: 'Depende do TTL definido no registo anterior (geralmente entre 5 minutos e 24 horas após atualização de zona).',
      },
      {
        q: 'Que registos devo conferir para e-mail funcionar?',
        a: 'Confirme os registos MX (destino e prioridade), SPF em TXT e DKIM/DMARC para máxima entregabilidade.',
      },
    ],
  },
  ip: {
    heading: 'Guia Técnico: IPv4 & IPv6 Lookup',
    details:
      'Cruzamos os registos públicos dos RIRs (AFRINIC, ARIN, RIPE NCC, APNIC, LACNIC) via RDAP com dados de encaminhamento ASN e geolocalização para identificar proprietário da rede, ISP, prefixo CIDR e contacto Abuse.',
    faqs: [
      {
        q: 'Funciona para endereços IPv6?',
        a: 'Sim. Basta colar qualquer endereço IPv4 ou IPv6 público (ou entre parênteses retos) no campo de pesquisa.',
      },
      {
        q: 'Porque IPs como 192.168.x.x mostram Rede Privada?',
        a: 'São endereços locais definidos pelo RFC 1918 que não são roteados na Internet pública.',
      },
    ],
  },
  nameservers: {
    heading: 'Guia Técnico: Nameserver Lookup',
    details:
      'Além de listar os nameservers (NS) configurados no domínio, a ferramenta resolve o IPv4/IPv6 de cada servidor de nomes e envia uma sonda DNS direta para confirmar se responde autoritativamente com SOA/NS.',
    faqs: [
      {
        q: 'Porque alterar os Nameservers é importante?',
        a: 'Os Nameservers definem qual servidor ou serviço Cloud passa a controlar toda a zona DNS do domínio.',
      },
    ],
  },
  website: {
    heading: 'Guia Técnico: Website & HTTP Checker',
    details:
      'Realiza uma ligação HTTP/HTTPS real a partir do servidor WEHOSTHERE com proteção anti-SSRF em cada salto, medindo tempo total de resposta, cadeia completa de redirecionamentos (301/302/307), código de estado final e cabeçalho do servidor.',
    faqs: [
      {
        q: 'Porque endereços localhost ou 127.0.0.1 são bloqueados?',
        a: 'Por segurança (prevenção de SSRF), todas as verificações HTTP e SSL bloqueiam IPs internos, loopback, link-local e redes privadas.',
      },
    ],
  },
  ssl: {
    heading: 'Guia Técnico: SSL / TLS Certificate Checker',
    details:
      'Inspeciona o handshake TLS diretamente na porta 443 do IP público do servidor para validar cadeia de confiança, emissor (Certificate Authority), protocolo negociado, lista de domínios SAN cobertos e contagem exata de dias até à expiração.',
    faqs: [
      {
        q: 'A ferramenta deteta certificados expirados ou autoassinados?',
        a: 'Sim. Mesmo quando o certificado está expirado ou o hostname não consta nos SANs, exibimos os dados reais e sinalizamos o motivo exato da falha.',
      },
    ],
  },
};

function extractCandidateDomain(input: string, activeTool: DomainToolTab): string | null {
  if (activeTool === 'ip') return null;
  const trimmed = input.trim();
  if (!trimmed || /^(\d{1,3}\.){3}\d{1,3}$/.test(trimmed) || trimmed.includes(':')) {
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
  initialTool = 'whois',
  initialQuery = '',
  pageTitle = 'WeHostHere Domain Tools',
  pageSubtitle = 'Plataforma profissional de consulta WHOIS/RDAP, registos DNS, endereços IP, Nameservers, estado HTTP e certificados SSL/TLS.',
  lockRouteCanonical = false,
}: DomainToolsWorkspaceProps) {
  const router = useRouter();
  const [activeTool, setActiveTool] = useState<DomainToolTab>(initialTool);
  const [query, setQuery] = useState<string>(initialQuery);
  const [dnsType, setDnsType] = useState<DnsRecordType>('ALL');
  const [whoisMode, setWhoisMode] = useState<'auto' | 'whois'>('auto');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<any>(null);
  const [resultTool, setResultTool] = useState<DomainToolTab | null>(null);
  const [meta, setMeta] = useState<{ cached: boolean; durationMs: number } | null>(null);
  const [searchedInput, setSearchedInput] = useState<string>(initialQuery);

  // Commercial availability state
  const [availLoading, setAvailLoading] = useState(false);
  const [availError, setAvailError] = useState<string | null>(null);
  const [availResult, setAvailResult] = useState<DomainAvailabilityCheckResult | null>(null);

  const currentTab = TOOL_TABS.find((t) => t.id === activeTool) || TOOL_TABS[0];

  const runSearch = useCallback(
    async (
      targetTool: DomainToolTab,
      rawTarget: string,
      overrideDnsType?: DnsRecordType,
      overrideWhoisMode?: 'auto' | 'whois'
    ) => {
      const cleaned = rawTarget.trim();
      if (!cleaned) {
        setError('Introduza um domínio, endereço IP ou URL para iniciar a consulta.');
        return;
      }

      setLoading(true);
      setError(null);
      setAvailResult(null);
      setAvailError(null);
      setSearchedInput(cleaned);

      try {
        let endpoint = `/api/tools/${targetTool}`;
        const body: Record<string, string> = { query: cleaned };

        if (targetTool === 'dns') {
          body.type = overrideDnsType || dnsType;
        } else if (targetTool === 'whois') {
          const mode = overrideWhoisMode || whoisMode;
          endpoint = mode === 'whois' ? '/api/tools/whois' : '/api/tools/rdap';
          body.type = mode;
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
    [dnsType, whoisMode, lockRouteCanonical]
  );

  // Check URL parameters on initial client mount if rendered at `/tools?tool=dns&q=wehosthere.com`
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const urlTool = sp.get('tool') as DomainToolTab | null;
    const urlQuery = sp.get('q');

    const effectiveTool = urlTool && TOOL_TABS.some((t) => t.id === urlTool) ? urlTool : initialTool;
    if (urlTool && TOOL_TABS.some((t) => t.id === urlTool)) {
      setActiveTool(urlTool);
    }
    if (urlQuery && urlQuery.trim()) {
      setQuery(urlQuery.trim());
      runSearch(effectiveTool, urlQuery.trim());
    } else if (initialQuery.trim()) {
      runSearch(effectiveTool, initialQuery.trim());
    }
    // Run once on mount for deep-linked searches
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(activeTool, query);
  };

  const handleTabSwitch = (newTool: DomainToolTab) => {
    setActiveTool(newTool);
    setError(null);
    if (query.trim()) {
      const isIpQuery = /^(\d{1,3}\.){3}\d{1,3}$/.test(query.trim()) || (query.includes(':') && !query.includes('http'));
      if ((newTool === 'ip' && isIpQuery) || (newTool !== 'ip' && !isIpQuery)) {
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

  const candidateDomain =
    extractCandidateDomain(
      (result && (result.domain || result.hostname)) || searchedInput || query,
      resultTool || activeTool
    );

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950 text-gray-900 dark:text-slate-100 flex flex-col transition-colors duration-300">
      <Navbar />

      {/* Hero Section */}
      <section className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-primary-950 to-slate-900 text-white py-12 sm:py-16 border-b border-white/10">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(59,130,246,0.22),transparent_55%)] pointer-events-none" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-blue-200 mb-4">
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>Infraestrutura Própria • RDAP / WHOIS / DNS / IP / HTTP / TLS</span>
          </div>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight">{pageTitle}</h1>
          <p className="mt-3 text-sm sm:text-base lg:text-lg text-slate-300 max-w-3xl leading-relaxed">
            {pageSubtitle}
          </p>

          {/* Unified Search Box */}
          <form
            onSubmit={handleSubmit}
            className="mt-7 bg-white dark:bg-slate-900 p-2.5 sm:p-3 rounded-2xl shadow-2xl border border-white/20 dark:border-slate-700"
          >
            <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center">
              <div className="md:w-48 shrink-0">
                <label htmlFor="tool-selector" className="sr-only">
                  Tipo de consulta
                </label>
                <select
                  id="tool-selector"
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
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={currentTab.placeholder}
                  aria-label="Domínio, URL ou endereço IP"
                  className="w-full h-12 pl-10 pr-4 rounded-xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-slate-500 text-sm sm:text-base outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="h-12 px-6 sm:px-8 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:opacity-60 text-white font-bold text-sm sm:text-base shadow-lg hover:shadow-primary-600/30 transition flex items-center justify-center gap-2 cursor-pointer shrink-0"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>A consultar...</span>
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" />
                    <span>Search</span>
                  </>
                )}
              </button>
            </div>

            {/* Secondary quick controls & examples */}
            <div className="mt-2.5 pt-2.5 border-t border-gray-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500 dark:text-slate-400">
                <span>Exemplos:</span>
                {['wehosthere.com', 'google.com', '1.1.1.1'].map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => {
                      const nextTool: DomainToolTab = ex === '1.1.1.1' ? 'ip' : activeTool === 'ip' ? 'whois' : activeTool;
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
                    className={`px-2.5 py-0.5 rounded-md font-semibold transition cursor-pointer ${
                      whoisMode === 'auto'
                        ? 'bg-primary-600 text-white'
                        : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-300'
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
                    className={`px-2.5 py-0.5 rounded-md font-semibold transition cursor-pointer ${
                      whoisMode === 'whois'
                        ? 'bg-primary-600 text-white'
                        : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-300'
                    }`}
                  >
                    WHOIS Direto
                  </button>
                </div>
              )}
            </div>
          </form>
        </div>
      </section>

      {/* Main Content Container */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Tabs Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {TOOL_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTool === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabSwitch(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap border transition cursor-pointer ${
                  isActive
                    ? 'bg-primary-600 text-white border-primary-600 shadow-md'
                    : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-300 border-gray-200 dark:border-slate-800 hover:border-primary-400 dark:hover:border-primary-600'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* DNS Record Type Filter Bar */}
        {activeTool === 'dns' && (
          <div className="flex flex-wrap items-center gap-2 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 px-1">
              Tipo DNS:
            </span>
            {DNS_TYPES.map((typeOption) => (
              <button
                key={typeOption}
                type="button"
                onClick={() => {
                  setDnsType(typeOption);
                  if (query.trim()) {
                    runSearch('dns', query, typeOption);
                  }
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

        {/* Loading Banner */}
        {loading && (
          <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 flex flex-col items-center justify-center text-center gap-3">
            <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
            <div>
              <p className="font-bold text-gray-900 dark:text-white">
                A consultar {currentTab.label}...
              </p>
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                A obter dados autoritativos diretamente dos registos públicos.
              </p>
            </div>
          </div>
        )}

        {/* Error Message */}
        {!loading && error && (
          <div className="p-4 sm:p-5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-rose-900 dark:text-rose-200">
                Não foi possível concluir a consulta
              </h3>
              <p className="text-xs sm:text-sm text-rose-700 dark:text-rose-300 mt-1">{error}</p>
            </div>
          </div>
        )}

        {/* Results Panel */}
        {!loading && result && resultTool && (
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
                    {meta.cached ? 'Cache Hit' : 'Consulta em Tempo Real'}
                  </span>
                  <span className="font-mono">{meta.durationMs} ms</span>
                </div>
                <button
                  type="button"
                  onClick={() => runSearch(activeTool, query)}
                  className="inline-flex items-center gap-1 text-primary-600 dark:text-primary-400 hover:underline font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Atualizar consulta</span>
                </button>
              </div>
            )}

            {resultTool === 'whois' && <RdapWhoisView data={result as RdapWhoisResult} />}
            {resultTool === 'dns' && <DnsLookupView data={result as DnsLookupResult} />}
            {resultTool === 'ip' && <IpLookupView data={result as IpLookupResult} />}
            {resultTool === 'nameservers' && <NameserverLookupView data={result as NameserverLookupResult} />}
            {resultTool === 'website' && <WebsiteCheckView data={result as WebsiteCheckResult} />}
            {resultTool === 'ssl' && <SslCheckView data={result as SslCheckResult} />}
          </section>
        )}

        {/* Contextual Commercial CTA for Queried Domains */}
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
                  Nota: consultas WHOIS/RDAP mostram registos técnicos atuais, não substituindo a confirmação comercial no registrar antes da compra de{' '}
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
                  {availLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>A confirmar disponibilidade...</span>
                    </>
                  ) : (
                    <>
                      <Globe className="w-4 h-4" />
                      <span>Confirmar Disponibilidade</span>
                    </>
                  )}
                </button>
                <Link
                  href={`/dominios`}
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
                      <span className="font-mono">{availResult.domain}</span> —{' '}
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

        {/* Services Commercial CTAs */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">
                Soluções WeHostHere para a Tua Presença Digital
              </h2>
              <p className="text-xs sm:text-sm text-gray-600 dark:text-slate-400">
                Da infraestrutura DNS ao lançamento completo do teu website com pagamento local via M-Pesa, e-Mola ou Cartão.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <Link
              href="/dominios"
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 hover:border-primary-400 dark:hover:border-primary-600 transition group"
            >
              <Globe className="w-6 h-6 text-primary-600 dark:text-primary-400 mb-2.5" />
              <h3 className="font-bold text-sm text-gray-900 dark:text-white group-hover:text-primary-600">
                Registar um domínio
              </h3>
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">.co.mz, .com, .org.mz e .net</p>
            </Link>

            <Link
              href="/#contacto"
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 hover:border-primary-400 dark:hover:border-primary-600 transition group"
            >
              <RefreshCw className="w-6 h-6 text-indigo-600 dark:text-indigo-400 mb-2.5" />
              <h3 className="font-bold text-sm text-gray-900 dark:text-white group-hover:text-primary-600">
                Transferir um domínio
              </h3>
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">Migração assistida sem downtime</p>
            </Link>

            <Link
              href="/hospedagem"
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 hover:border-primary-400 dark:hover:border-primary-600 transition group"
            >
              <HardDrive className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mb-2.5" />
              <h3 className="font-bold text-sm text-gray-900 dark:text-white group-hover:text-primary-600">
                Comprar hospedagem
              </h3>
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">SSD rápido e SSL gratuito 24/7</p>
            </Link>

            <Link
              href="/site-quote"
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 hover:border-primary-400 dark:hover:border-primary-600 transition group"
            >
              <Code2 className="w-6 h-6 text-amber-600 dark:text-amber-400 mb-2.5" />
              <h3 className="font-bold text-sm text-gray-900 dark:text-white group-hover:text-primary-600">
                Criar website profissional
              </h3>
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">Sites sob medida com cotação online</p>
            </Link>

            <Link
              href="/email-corporativo"
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 hover:border-primary-400 dark:hover:border-primary-600 transition group"
            >
              <Mail className="w-6 h-6 text-sky-600 dark:text-sky-400 mb-2.5" />
              <h3 className="font-bold text-sm text-gray-900 dark:text-white group-hover:text-primary-600">
                Contratar email corporativo
              </h3>
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">Webmail profissional @suaempresa</p>
            </Link>
          </div>
        </section>

        {/* Tool-specific Deep Guide & FAQ */}
        <section className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 space-y-4">
          <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white">
            {TOOL_DEEP_GUIDES[activeTool].heading}
          </h2>
          <p className="text-xs sm:text-sm text-gray-600 dark:text-slate-300 leading-relaxed">
            {TOOL_DEEP_GUIDES[activeTool].details}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {TOOL_DEEP_GUIDES[activeTool].faqs.map((faq) => (
              <div
                key={faq.q}
                className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800/70 border border-gray-200/80 dark:border-slate-700/80"
              >
                <h3 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white">{faq.q}</h3>
                <p className="text-xs text-gray-600 dark:text-slate-300 mt-1.5 leading-relaxed">{faq.a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Explanatory Guide for Each Tool + Dedicated SEO Links */}
        <section className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 space-y-5">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">
              Como Funciona Cada Ferramenta de Diagnóstico
            </h2>
            <p className="text-xs sm:text-sm text-gray-600 dark:text-slate-400 mt-1">
              Acede diretamente às páginas especializadas ou explora qualquer uma das ferramentas acima sem recarregar a página.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {TOOL_TABS.map((tool) => {
              const Icon = tool.icon;
              return (
                <Link
                  key={tool.id}
                  href={tool.href}
                  className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800/60 border border-gray-200/80 dark:border-slate-700/80 hover:border-primary-400 dark:hover:border-primary-600 transition flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2 text-primary-600 dark:text-primary-400 font-bold text-sm">
                      <Icon className="w-4 h-4" />
                      <span>{tool.label}</span>
                    </div>
                    <p className="text-xs text-gray-600 dark:text-slate-300 mt-2 leading-relaxed">
                      {tool.summary}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary-600 dark:text-primary-400">
                    Abrir ferramenta <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-950 py-6 text-center text-xs text-gray-500 dark:text-slate-400">
        <div className="max-w-6xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <p>© {new Date().getFullYear()} WEHOSTHERE — Domain Tools &amp; Infraestrutura Web.</p>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/tools/whois-lookup" className="hover:text-primary-600">WHOIS Lookup</Link>
            <Link href="/tools/dns-lookup" className="hover:text-primary-600">DNS Lookup</Link>
            <Link href="/tools/ip-lookup" className="hover:text-primary-600">IP Lookup</Link>
            <Link href="/tools/ssl-checker" className="hover:text-primary-600">SSL Checker</Link>
            <Link href="/tools/nameserver-lookup" className="hover:text-primary-600">Nameservers</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
