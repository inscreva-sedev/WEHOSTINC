'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { parseAiResponseBlocks } from '@/lib/domainTools/aiTextFormatter';
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ShieldCheck,
  ShieldAlert,
  Mail,
  Activity,
  Bot,
  Sparkles,
  Plus,
  Trash2,
  RefreshCw,
  Loader2,
  Globe,
  Lock,
  Radio,
  FileSearch,
  Network,
} from 'lucide-react';
import type {
  AiDomainAnalysisResult,
  BlacklistCheckResult,
  CertificateTransparencyResult,
  DnsPropagationResult,
  DnssecResult,
  DomainHealthDashboardResult,
  EmailDiagnosticsResult,
  NetworkDiagnosticsResult,
  ReverseDnsResult,
  SeoAndWebsiteAuditResult,
} from '@/lib/domainTools/types';
import CopyButton from './CopyButton';

function SeverityBadge({ severity }: { severity: string }) {
  const s = severity.toLowerCase();
  const cls =
    s === 'critical' || s === 'high'
      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800'
      : s === 'medium' || s === 'warning'
        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800'
        : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-800';
  return (
    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${cls}`}>
      {severity}
    </span>
  );
}

export function DomainHealthView({
  data,
  onExplainWithAi,
  aiLoading,
}: {
  data: DomainHealthDashboardResult;
  onExplainWithAi?: () => void;
  aiLoading?: boolean;
}) {
  const scoreColor =
    data.score >= 82
      ? 'text-emerald-600 dark:text-emerald-400 border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30'
      : data.score >= 60
        ? 'text-amber-600 dark:text-amber-400 border-amber-500/40 bg-amber-50 dark:bg-amber-950/30'
        : 'text-rose-600 dark:text-rose-400 border-rose-500/40 bg-rose-50 dark:bg-rose-950/30';

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 rounded-2xl bg-gradient-to-r from-slate-50 to-blue-50 dark:from-slate-800/80 dark:to-slate-900 border border-gray-200 dark:border-slate-700">
        <div className="flex items-center gap-4">
          <div className={`w-20 h-20 rounded-2xl border-2 flex flex-col items-center justify-center shrink-0 ${scoreColor}`}>
            <span className="text-2xl font-black leading-none">{data.score}</span>
            <span className="text-[10px] font-bold uppercase mt-1">Nota {data.grade}</span>
          </div>
          <div>
            <h3 className="text-lg font-extrabold text-gray-900 dark:text-white font-mono">{data.domain}</h3>
            <p className="text-xs text-gray-600 dark:text-slate-300 mt-1">
              Domain Health Score calculado de forma transparente com base em DNS, SSL, E-mail, HTTP, Security Headers e DNSSEC.
            </p>
            <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-1">
              Última análise: {new Date(data.checkedAt).toLocaleString('pt-MZ')}
            </p>
          </div>
        </div>

        {onExplainWithAi && (
          <button
            type="button"
            disabled={aiLoading}
            onClick={onExplainWithAi}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold shadow transition cursor-pointer shrink-0"
          >
            {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>Interpretar com AI Assistant</span>
          </button>
        )}
      </div>

      {/* Verification Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {data.checks.map((chk) => (
          <div
            key={chk.id}
            className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800/70 border border-gray-200 dark:border-slate-700 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                {chk.category}
              </span>
              <span className="font-mono text-xs font-bold text-primary-600 dark:text-primary-400">
                {chk.earnedPoints}/{chk.weight} pts
              </span>
            </div>
            <div className="flex items-start gap-2">
              {chk.status === 'pass' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              ) : chk.status === 'warning' ? (
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="text-xs font-bold text-gray-900 dark:text-white">{chk.label}</p>
                <p className="text-[11px] text-gray-600 dark:text-slate-300 mt-1">{chk.summary}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Issues & Recommendations */}
      <div className="space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
          Problemas &amp; Recomendações ({data.issues.length})
        </h4>
        {data.issues.length === 0 ? (
          <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 font-semibold">
            Excelente! Nenhum problema crítico ou aviso relevante foi encontrado nesta auditoria.
          </div>
        ) : (
          <div className="space-y-2.5">
            {data.issues.map((issue, idx) => (
              <div
                key={`${issue.title}-${idx}`}
                className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <SeverityBadge severity={issue.severity} />
                    <span className="text-xs font-bold text-gray-900 dark:text-white">{issue.title}</span>
                  </div>
                  <span className="text-[11px] text-gray-500 dark:text-slate-400">{issue.category}</span>
                </div>
                <p className="text-xs text-gray-600 dark:text-slate-300">{issue.description}</p>
                <p className="text-xs text-primary-700 dark:text-primary-300 font-medium">
                  Recomendação: {issue.recommendation}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function DnsPropagationView({ data }: { data: DnsPropagationResult }) {
  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-gray-900 dark:text-white">
            Propagação DNS ({data.recordType}) para <span className="font-mono text-primary-600 dark:text-primary-400">{data.domain}</span>
          </h3>
          <p className="text-xs text-gray-500 dark:text-slate-400">
            Valores maioritários: {data.majorityValues.length > 0 ? data.majorityValues.join(', ') : 'Nenhum registo ativo'}
          </p>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-xs font-bold ${
            data.consistent
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
          }`}
        >
          {data.propagationPercentage}% Propagado
        </span>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-gray-50 dark:bg-slate-800 border-b border-gray-200 dark:border-slate-700 text-gray-500 dark:text-slate-400 uppercase text-[11px]">
              <th className="py-3 px-4">Resolvedor / Região</th>
              <th className="py-3 px-4">IP DNS</th>
              <th className="py-3 px-4">Resultados</th>
              <th className="py-3 px-4">TTL</th>
              <th className="py-3 px-4">Latência</th>
              <th className="py-3 px-4">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
            {data.resolvers.map((r) => (
              <tr key={r.resolverIp}>
                <td className="py-3 px-4">
                  <p className="font-bold text-gray-900 dark:text-white">{r.resolverName}</p>
                  <p className="text-[11px] text-gray-500 dark:text-slate-400">{r.region}</p>
                </td>
                <td className="py-3 px-4 font-mono text-gray-700 dark:text-slate-300">{r.resolverIp}</td>
                <td className="py-3 px-4 font-mono text-gray-900 dark:text-white break-all max-w-xs">
                  {r.values.length > 0 ? r.values.join(', ') : r.error || '-'}
                </td>
                <td className="py-3 px-4 font-mono">{r.ttl !== null ? `${r.ttl}s` : '-'}</td>
                <td className="py-3 px-4 font-mono">{r.latencyMs} ms</td>
                <td className="py-3 px-4">
                  {r.status === 'resolved' ? (
                    <span className="text-emerald-600 font-bold">OK</span>
                  ) : r.status === 'empty' ? (
                    <span className="text-gray-500">Vazio</span>
                  ) : (
                    <span className="text-rose-600 font-bold">Erro</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DnssecView({ data }: { data: DnssecResult }) {
  return (
    <div className="space-y-4">
      <div
        className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${
          data.validated
            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
            : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900'
        }`}
      >
        <div className="flex items-center gap-3">
          {data.validated ? (
            <ShieldCheck className="w-7 h-7 text-emerald-600 shrink-0" />
          ) : (
            <ShieldAlert className="w-7 h-7 text-amber-600 shrink-0" />
          )}
          <div>
            <h3 className="font-bold text-sm text-gray-900 dark:text-white">
              DNSSEC - <span className="font-mono">{data.domain}</span>
            </h3>
            <p className="text-xs text-gray-600 dark:text-slate-300 mt-0.5">{data.statusMessage}</p>
          </div>
        </div>
        <span className="px-3 py-1 rounded-full text-xs font-bold bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700">
          {data.validated ? 'Validado (AD=1)' : data.enabled ? 'Parcial' : 'Inativo'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700">
          <p className="text-gray-500 dark:text-slate-400 font-semibold">Cloudflare AD Flag</p>
          <p className="font-bold text-gray-900 dark:text-white mt-1">{data.adFlagCloudflare ? 'Autenticado (Sim)' : 'Não'}</p>
        </div>
        <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700">
          <p className="text-gray-500 dark:text-slate-400 font-semibold">Google AD Flag</p>
          <p className="font-bold text-gray-900 dark:text-white mt-1">{data.adFlagGoogle ? 'Autenticado (Sim)' : 'Não'}</p>
        </div>
        <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700">
          <p className="text-gray-500 dark:text-slate-400 font-semibold">DNSKEY / Registos DS</p>
          <p className="font-bold text-gray-900 dark:text-white mt-1">{data.dnskeyCount} DNSKEY / {data.dsRecords.length} DS</p>
        </div>
      </div>

      {data.dsRecords.length > 0 && (
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 space-y-2">
          <h4 className="text-xs font-bold uppercase text-gray-500 dark:text-slate-400">Registos DS</h4>
          {data.dsRecords.map((ds) => (
            <div key={ds} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-gray-50 dark:bg-slate-800 font-mono text-xs">
              <span className="break-all">{ds}</span>
              <CopyButton value={ds} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ReverseDnsView({ data }: { data: ReverseDnsResult }) {
  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-gray-900 dark:text-white font-mono">{data.ip}</h3>
          <p className="text-xs text-gray-500 dark:text-slate-400 font-mono">Zona PTR: {data.arpaName}</p>
        </div>
        <span className="text-xs font-semibold text-primary-600 dark:text-primary-400">{data.provider}</span>
      </div>

      {data.hostnames.length === 0 ? (
        <div className="p-5 rounded-2xl border border-dashed border-gray-300 dark:border-slate-700 text-xs text-gray-500 dark:text-slate-400">
          Nenhum registo PTR (Reverse DNS) configurado para este IP.
        </div>
      ) : (
        <div className="space-y-2">
          {data.hostnames.map((h) => (
            <div key={h} className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 font-mono text-xs">
              <span>{h}</span>
              <CopyButton value={h} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function EmailDiagnosticsView({ data }: { data: EmailDiagnosticsResult }) {
  return (
    <div className="space-y-5">
      <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-50 to-indigo-50 dark:from-slate-800 dark:to-slate-900 border border-sky-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Mail className="w-8 h-8 text-sky-600 dark:text-sky-400 shrink-0" />
          <div>
            <h3 className="font-bold text-base text-gray-900 dark:text-white">
              Diagnóstico de E-mail - <span className="font-mono">{data.domain}</span>
            </h3>
            <p className="text-xs text-gray-600 dark:text-slate-300">
              MX, SPF, DKIM, DMARC, Entregabilidade &amp; Handshake SMTP
            </p>
          </div>
        </div>
        <span className="px-3.5 py-1.5 rounded-full text-xs font-extrabold bg-white dark:bg-slate-900 border border-sky-300 dark:border-slate-600 text-sky-800 dark:text-sky-300">
          Score Entregabilidade: {data.deliverabilityScore}/100
        </span>
      </div>

      {/* SPF / DKIM / DMARC / SMTP Summary Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm text-gray-900 dark:text-white">SPF Record</h4>
            <span className={`px-2 py-0.5 rounded-full font-bold ${data.spf.valid ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
              {data.spf.present ? (data.spf.valid ? 'Válido' : 'Com avisos') : 'Ausente'}
            </span>
          </div>
          {data.spf.raw && (
            <div className="p-2.5 rounded-lg bg-gray-50 dark:bg-slate-800 font-mono text-[11px] flex items-start justify-between gap-2">
              <span className="break-all">{data.spf.raw}</span>
              <CopyButton value={data.spf.raw} />
            </div>
          )}
          <p className="text-gray-500 dark:text-slate-400">
            Lookups DNS estimados: <strong>{data.spf.lookupCountEstimate}/10</strong> • Terminação: <strong>{data.spf.allQualifier || 'N/D'}</strong>
          </p>
          {data.spf.warnings.map((w) => (
            <p key={w} className="text-amber-700 dark:text-amber-300">• {w}</p>
          ))}
        </div>

        <div className="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm text-gray-900 dark:text-white">DMARC Policy</h4>
            <span className={`px-2 py-0.5 rounded-full font-bold ${data.dmarc.valid ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
              {data.dmarc.present ? `p=${data.dmarc.policy}` : 'Ausente'}
            </span>
          </div>
          {data.dmarc.raw && (
            <div className="p-2.5 rounded-lg bg-gray-50 dark:bg-slate-800 font-mono text-[11px] flex items-start justify-between gap-2">
              <span className="break-all">{data.dmarc.raw}</span>
              <CopyButton value={data.dmarc.raw} />
            </div>
          )}
          <p className="text-gray-500 dark:text-slate-400">
            Relatórios (rua): {data.dmarc.rua.length > 0 ? data.dmarc.rua.join(', ') : 'Não definido'}
          </p>
          {data.dmarc.warnings.map((w) => (
            <p key={w} className="text-amber-700 dark:text-amber-300">• {w}</p>
          ))}
        </div>

        <div className="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm text-gray-900 dark:text-white">DKIM Records</h4>
            <span className={`px-2 py-0.5 rounded-full font-bold ${data.dkim.found ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700'}`}>
              {data.dkim.found ? `${data.dkim.records.length} encontrado(s)` : 'Não detetado'}
            </span>
          </div>
          {data.dkim.records.map((d) => (
            <div key={d.selector} className="p-2.5 rounded-lg bg-gray-50 dark:bg-slate-800 font-mono text-[11px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-primary-600">{d.host}</span>
                <CopyButton value={d.raw} />
              </div>
              <p className="break-all text-gray-600 dark:text-slate-300 line-clamp-2">{d.raw}</p>
            </div>
          ))}
          {data.dkim.warnings.map((w) => (
            <p key={w} className="text-gray-500 dark:text-slate-400">• {w}</p>
          ))}
        </div>

        <div className="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm text-gray-900 dark:text-white">Teste Servidor SMTP</h4>
            <span className={`px-2 py-0.5 rounded-full font-bold ${data.smtp.reachable ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
              {data.smtp.reachable ? `Online (Porta ${data.smtp.testedPort})` : 'Inacessível / Bloqueada'}
            </span>
          </div>
          <p className="text-gray-600 dark:text-slate-300">{data.smtp.note}</p>
          {data.smtp.banner && (
            <p className="p-2 rounded bg-gray-50 dark:bg-slate-800 font-mono text-[11px] break-all">Banner: {data.smtp.banner}</p>
          )}
          {data.smtp.supportsStartTls !== null && (
            <p className="text-gray-600 dark:text-slate-300">
              Suporte STARTTLS: <strong>{data.smtp.supportsStartTls ? 'Sim (Seguro)' : 'Não anunciado'}</strong>
            </p>
          )}
        </div>
      </div>

      {/* MX Records Table */}
      <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-gray-50 dark:bg-slate-800 border-b border-gray-200 dark:border-slate-700 text-gray-500 uppercase text-[11px]">
              <th className="py-3 px-4">Prioridade</th>
              <th className="py-3 px-4">Servidor MX</th>
              <th className="py-3 px-4">IPs</th>
              <th className="py-3 px-4">Reverse DNS (PTR)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
            {data.mx.records.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-4 px-4 text-gray-500 text-center">Nenhum registo MX encontrado.</td>
              </tr>
            ) : (
              data.mx.records.map((m) => (
                <tr key={m.exchange}>
                  <td className="py-3 px-4 font-mono font-bold">{m.priority}</td>
                  <td className="py-3 px-4 font-mono font-semibold text-gray-900 dark:text-white">{m.exchange}</td>
                  <td className="py-3 px-4 font-mono">{m.ips.join(', ') || '-'}</td>
                  <td className="py-3 px-4 font-mono">{m.ptrs.join(', ') || 'Sem PTR'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function BlacklistView({ data }: { data: BlacklistCheckResult }) {
  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-base text-gray-900 dark:text-white">
            Verificação Blacklist DNSBL - <span className="font-mono">{data.target}</span>
          </h3>
          <p className="text-xs text-gray-500 dark:text-slate-400 font-mono">IP avaliado: {data.resolvedIp || 'N/D'}</p>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-xs font-bold ${
            data.listedCount === 0
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
          }`}
        >
          {data.listedCount === 0 ? `Limpo (${data.cleanCount} listas)` : `Listado em ${data.listedCount} blacklist(s)`}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        {data.providers.map((p) => (
          <div key={p.zone} className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 flex items-center justify-between gap-2">
            <div>
              <p className="font-bold text-gray-900 dark:text-white">{p.provider}</p>
              <p className="font-mono text-[11px] text-gray-500">{p.zone}</p>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full font-bold ${
                p.status === 'clean'
                  ? 'bg-emerald-100 text-emerald-800'
                  : p.status === 'listed'
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-gray-100 text-gray-600'
              }`}
            >
              {p.status === 'clean' ? 'Limpo' : p.status === 'listed' ? `Listado (${p.returnCode})` : 'Indisponível'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SeoAndWebsiteAuditView({ data }: { data: SeoAndWebsiteAuditResult }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-blue-50 dark:bg-slate-800 border border-blue-200 dark:border-slate-700">
          <p className="text-xs font-semibold text-gray-500 dark:text-slate-400">SEO Audit Score</p>
          <p className="text-2xl font-black text-primary-600 dark:text-primary-400 mt-1">{data.seo.score}/100</p>
        </div>
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-slate-800 border border-emerald-200 dark:border-slate-700">
          <p className="text-xs font-semibold text-gray-500 dark:text-slate-400">Security Headers Score</p>
          <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">{data.securityHeadersScore}/100</p>
        </div>
        <div className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700">
          <p className="text-xs font-semibold text-gray-500 dark:text-slate-400">HTTP / Resposta</p>
          <p className="text-lg font-extrabold text-gray-900 dark:text-white mt-1 font-mono">
            {data.httpStatusCode ?? 'N/D'} • {data.responseTimeMs ?? 0} ms
          </p>
        </div>
      </div>

      {/* Security Headers & HSTS */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
            Security Headers &amp; HSTS
          </h4>
          <span className="text-xs text-gray-600 dark:text-slate-300">
            Redirect HTTP → HTTPS:{' '}
            <strong>
              {data.httpRedirectsToHttps === true
                ? 'Sim'
                : data.httpRedirectsToHttps === false
                  ? 'Não'
                  : 'Indeterminado'}
            </strong>
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {data.securityHeaders.map((h) => (
            <div key={h.header} className="p-3.5 rounded-xl bg-gray-50 dark:bg-slate-800/70 border border-gray-200 dark:border-slate-700 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-gray-900 dark:text-white">{h.header}</span>
                <SeverityBadge severity={h.severity} />
              </div>
              {h.value ? (
                <p className="font-mono text-[11px] text-gray-600 dark:text-slate-300 break-all">{h.value}</p>
              ) : (
                <p className="text-gray-500 dark:text-slate-400">{h.recommendation}</p>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* SEO On-Page & Technical */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 space-y-2">
          <h4 className="font-bold text-sm text-gray-900 dark:text-white flex items-center gap-2">
            <FileSearch className="w-4 h-4 text-primary-500" />
            <span>Meta Tags &amp; SEO On-Page</span>
          </h4>
          <p><strong>Title ({data.seo.titleLength} chars):</strong> {data.seo.title || 'Ausente'}</p>
          <p><strong>Description ({data.seo.metaDescriptionLength} chars):</strong> {data.seo.metaDescription || 'Ausente'}</p>
          <p className="font-mono break-all"><strong>Canonical:</strong> {data.seo.canonicalUrl || 'Ausente'}</p>
          <p><strong>Headings H1:</strong> {data.seo.h1Count} {data.seo.h1Preview ? `(${data.seo.h1Preview})` : ''}</p>
          <p className="font-mono break-all"><strong>Favicon:</strong> {data.seo.faviconUrl || 'Não declarado'}</p>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 space-y-2">
          <h4 className="font-bold text-sm text-gray-900 dark:text-white flex items-center gap-2">
            <Globe className="w-4 h-4 text-emerald-500" />
            <span>Robots.txt, Sitemap.xml &amp; Tecnologias</span>
          </h4>
          <p>
            <strong>robots.txt:</strong> {data.robotsTxt.found ? `Encontrado (HTTP ${data.robotsTxt.statusCode}, ${data.robotsTxt.disallowCount} Disallow)` : 'Não encontrado'}
          </p>
          <p>
            <strong>sitemap.xml:</strong> {data.sitemapXml.found ? `Válido (${data.sitemapXml.urlCount} URLs, ${data.sitemapXml.sitemapIndexCount} sub-sitemaps)` : 'Não encontrado'}
          </p>
          <p><strong>Links testados (amostra):</strong> {data.seo.linksSampled} • Quebrados: {data.seo.brokenLinks.length}</p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {data.seo.technologies.length > 0 ? (
              data.seo.technologies.map((tech) => (
                <span key={tech} className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold border border-indigo-200 dark:border-indigo-800">
                  {tech}
                </span>
              ))
            ) : (
              <span className="text-gray-500">Nenhuma assinatura tecnológica exposta.</span>
            )}
          </div>
        </div>
      </div>

      {data.seo.issues.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase text-gray-500 dark:text-slate-400">Observações SEO</h4>
          {data.seo.issues.map((i, idx) => (
            <div key={idx} className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs flex items-center gap-2">
              <SeverityBadge severity={i.severity} />
              <span className="text-gray-800 dark:text-slate-200">{i.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function NetworkDiagnosticsView({
  data,
  ctData,
}: {
  data: NetworkDiagnosticsResult;
  ctData?: CertificateTransparencyResult | null;
}) {
  return (
    <div className="space-y-5">
      <div className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Network className="w-7 h-7 text-primary-600 dark:text-primary-400" />
          <div>
            <h3 className="font-bold text-base text-gray-900 dark:text-white font-mono">
              {data.target} ({data.resolvedIp} • IPv{data.ipVersion})
            </h3>
            <p className="text-xs text-gray-500 dark:text-slate-400">{data.trace.note}</p>
          </div>
        </div>
        <span className="px-3 py-1 rounded-full text-xs font-bold bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700">
          Risco IP: {data.reputation.riskLevel.toUpperCase()}
        </span>
      </div>

      {/* Ping TCP Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700">
          <p className="text-gray-500">Ping Médio (TCP {data.ping.port})</p>
          <p className="text-lg font-extrabold font-mono mt-1">{data.ping.avgMs !== null ? `${data.ping.avgMs} ms` : 'N/D'}</p>
        </div>
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700">
          <p className="text-gray-500">Min / Max</p>
          <p className="text-lg font-extrabold font-mono mt-1">
            {data.ping.minMs ?? '-'} / {data.ping.maxMs ?? '-'} ms
          </p>
        </div>
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700">
          <p className="text-gray-500">Jitter</p>
          <p className="text-lg font-extrabold font-mono mt-1">{data.ping.jitterMs !== null ? `${data.ping.jitterMs} ms` : '-'}</p>
        </div>
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700">
          <p className="text-gray-500">Perda</p>
          <p className="text-lg font-extrabold font-mono mt-1">{data.ping.packetLossPercent}%</p>
        </div>
      </div>

      {/* Port Availability + Route Trace */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 space-y-3">
          <h4 className="text-xs font-bold uppercase text-gray-500 dark:text-slate-400">
            Portas Permitidas (Allowlist Segura)
          </h4>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {data.ports.map((p) => (
              <div
                key={p.port}
                className={`p-2.5 rounded-xl border flex items-center justify-between ${
                  p.open
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                    : 'bg-gray-50 dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-500'
                }`}
              >
                <span className="font-mono font-bold">:{p.port} ({p.service})</span>
                <span>{p.open ? `${p.latencyMs}ms` : 'Fechada'}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 space-y-3">
          <h4 className="text-xs font-bold uppercase text-gray-500 dark:text-slate-400">
            Traçado de Rota &amp; ASN
          </h4>
          <div className="space-y-2 text-xs">
            {data.trace.hops.map((hop) => (
              <div key={hop.hop} className="p-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-primary-600">#{hop.hop}</span>
                <span className="flex-1 truncate font-mono">{hop.node}</span>
                <span className="font-mono text-gray-500">{hop.rttMs !== null ? `${hop.rttMs} ms` : '-'}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {ctData && ctData.entries.length > 0 && (
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 space-y-2">
          <h4 className="text-xs font-bold uppercase text-gray-500 dark:text-slate-400">
            Certificate Transparency Logs ({ctData.totalFound} total, últimos {ctData.entries.length})
          </h4>
          <div className="max-h-52 overflow-y-auto space-y-1.5 text-xs">
            {ctData.entries.map((entry, idx) => (
              <div key={`${entry.serialNumber}-${idx}`} className="p-2.5 rounded-lg bg-gray-50 dark:bg-slate-800 flex flex-wrap items-center justify-between gap-2 font-mono">
                <span className="font-bold text-gray-900 dark:text-white">{entry.commonName || entry.nameValues[0]}</span>
                <span className="text-[11px] text-gray-500">{entry.issuerName}</span>
                <span className="text-[11px] text-gray-500">{entry.notBefore?.slice(0, 10)} → {entry.notAfter?.slice(0, 10)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function AiDomainAssistantView({ data }: { data: AiDomainAnalysisResult }) {
  const blocks = parseAiResponseBlocks(data.summaryPlainLanguage);

  return (
    <div className="space-y-5">
      <div className="p-5 rounded-2xl bg-gradient-to-r from-indigo-50 to-purple-50 dark:from-indigo-950/40 dark:to-slate-900 border border-indigo-200 dark:border-indigo-900/60 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-indigo-200/70 dark:border-indigo-800/50">
          <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300 font-bold">
            <Bot className="w-5 h-5" />
            <span>AI Domain Assistant - {data.domain}</span>
          </div>
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white dark:bg-slate-800 border border-indigo-200 dark:border-slate-700 text-gray-700 dark:text-slate-300">
            {data.provider}
          </span>
        </div>

        <div className="space-y-2.5 text-sm text-gray-800 dark:text-slate-200 leading-relaxed">
          {blocks.map((block, idx) => {
            if (block.type === 'heading') {
              return (
                <h5
                  key={idx}
                  className="text-sm font-bold text-indigo-950 dark:text-indigo-200 pt-2 first:pt-0"
                >
                  {block.text}
                </h5>
              );
            }
            if (block.type === 'bullet') {
              return (
                <div
                  key={idx}
                  className="flex items-start gap-2.5 pl-1 py-1.5 px-3 rounded-xl bg-white/75 dark:bg-slate-900/60 border border-indigo-100/80 dark:border-slate-800"
                >
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                  <p className="text-xs sm:text-sm text-gray-800 dark:text-slate-200 leading-relaxed">
                    {block.label ? (
                      <>
                        <span className="font-bold text-gray-900 dark:text-white">{block.label}: </span>
                        {block.text}
                      </>
                    ) : (
                      block.text
                    )}
                  </p>
                </div>
              );
            }
            if (block.type === 'numbered') {
              return (
                <div
                  key={idx}
                  className="flex items-start gap-2.5 pl-1 py-1.5 px-3 rounded-xl bg-white/75 dark:bg-slate-900/60 border border-indigo-100/80 dark:border-slate-800"
                >
                  <span className="mt-0.5 w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    {block.numberPrefix}
                  </span>
                  <p className="text-xs sm:text-sm text-gray-800 dark:text-slate-200 leading-relaxed">
                    {block.label ? (
                      <>
                        <span className="font-bold text-gray-900 dark:text-white">{block.label} - </span>
                        {block.text}
                      </>
                    ) : (
                      block.text
                    )}
                  </p>
                </div>
              );
            }
            return (
              <p key={idx} className="text-xs sm:text-sm text-gray-800 dark:text-slate-200 leading-relaxed">
                {block.text}
              </p>
            );
          })}
        </div>

        <p className="text-[11px] text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5 pt-2 border-t border-indigo-200/60 dark:border-indigo-800/50">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>{data.disclaimer}</span>
        </p>
      </div>

      {data.prioritizedFixes.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase text-gray-500 dark:text-slate-400">
            Soluções Priorizadas
          </h4>
          {data.prioritizedFixes.map((fix, idx) => (
            <div key={idx} className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-xs space-y-1">
              <div className="flex items-center gap-2">
                <SeverityBadge severity={fix.severity} />
                <span className="font-bold text-gray-900 dark:text-white">{fix.title}</span>
              </div>
              <p className="text-gray-600 dark:text-slate-300">{fix.action}</p>
            </div>
          ))}
        </div>
      )}

      {data.suggestedDnsRecords.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase text-gray-500 dark:text-slate-400">
            Exemplos de Registos DNS para Copiar (Aplicação Manual Segura)
          </h4>
          {data.suggestedDnsRecords.map((rec, idx) => (
            <div key={idx} className="p-3.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-primary-600">
                  {rec.type} ({rec.host})
                </span>
                <CopyButton value={rec.value} label="Copiar valor" />
              </div>
              <p className="font-mono text-[11px] text-gray-900 dark:text-white break-all">{rec.value}</p>
              <p className="text-gray-500 dark:text-slate-400">{rec.purpose}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function DomainMonitoringPanel() {
  const [monitors, setMonitors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [unauth, setUnauth] = useState(false);
  const [domainInput, setDomainInput] = useState('');
  const [intervalMin, setIntervalMin] = useState(60);
  const [sslDays, setSslDays] = useState(14);
  const [submitting, setSubmitting] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadMonitors = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/tools/monitors', { cache: 'no-store' });
      if (res.status === 401) {
        setUnauth(true);
        setMonitors([]);
        return;
      }
      const json = await res.json();
      if (json?.success) {
        setUnauth(false);
        setMonitors(json.monitors || []);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMonitors();
  }, [loadMonitors]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!domainInput.trim()) return;
    setSubmitting(true);
    setMsg(null);
    try {
      const res = await fetch('/api/tools/monitors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: domainInput.trim(),
          checkIntervalMinutes: intervalMin,
          alertOnSslExpiringDays: sslDays,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setMsg(json?.error || 'Não foi possível criar monitorização.');
      } else {
        setDomainInput('');
        setMsg(`Monitorização iniciada para ${json.monitor?.domain}.`);
        await loadMonitors();
      }
    } catch {
      setMsg('Erro de ligação ao configurar monitor.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckNow = async (monitorId: string) => {
    setCheckingId(monitorId);
    try {
      await fetch('/api/tools/monitors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'check_now', monitorId }),
      });
      await loadMonitors();
    } finally {
      setCheckingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/tools/monitors?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadMonitors();
  };

  if (unauth) {
    return (
      <div className="p-6 rounded-2xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-center space-y-3">
        <Radio className="w-8 h-8 text-primary-600 mx-auto" />
        <h3 className="text-base font-bold text-gray-900 dark:text-white">
          Monitorização Contínua de Domínios
        </h3>
        <p className="text-xs sm:text-sm text-gray-600 dark:text-slate-300 max-w-lg mx-auto">
          Inicie sessão na sua conta WeHostHere para monitorizar automaticamente disponibilidade HTTP, validade do SSL e alterações nos registos DNS com alertas por e-mail.
        </p>
        <Link
          href="/login"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold transition"
        >
          Entrar na Conta
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <form onSubmit={handleCreate} className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
        <div className="sm:col-span-2">
          <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1">Domínio a monitorizar</label>
          <input
            type="text"
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            placeholder="Ex.: wehosthere.com"
            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1">Alerta SSL (dias antes)</label>
          <input
            type="number"
            min={1}
            max={60}
            value={sslDays}
            onChange={(e) => setSslDays(Number(e.target.value))}
            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="h-10 px-4 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
        >
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          <span>Adicionar Monitor</span>
        </button>
        <div className="sm:col-span-4 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-slate-400">
          <label className="inline-flex items-center gap-2">
            <span>Intervalo automático:</span>
            <select
              value={intervalMin}
              onChange={(e) => setIntervalMin(Number(e.target.value))}
              className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-xs"
            >
              <option value={30}>30 min</option>
              <option value={60}>1 hora</option>
              <option value={360}>6 horas</option>
              <option value={1440}>24 horas</option>
            </select>
          </label>
          {msg && <span className="font-semibold text-primary-600 dark:text-primary-400">{msg}</span>}
        </div>
      </form>

      {loading ? (
        <div className="py-8 text-center text-xs text-gray-500">A carregar monitores...</div>
      ) : monitors.length === 0 ? (
        <div className="p-6 rounded-2xl border border-dashed border-gray-300 dark:border-slate-700 text-center text-xs text-gray-500">
          Ainda não tem domínios em monitorização contínua. Adicione um acima para acompanhar uptime, SSL e DNS.
        </div>
      ) : (
        <div className="space-y-3">
          {monitors.map((m) => (
            <div key={m._id} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-sm text-gray-900 dark:text-white">{m.domain}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold uppercase text-[10px] ${
                      m.lastStatus === 'healthy'
                        ? 'bg-emerald-100 text-emerald-800'
                        : m.lastStatus === 'warning'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {m.lastStatus}
                  </span>
                </div>
                <p className="text-gray-500 dark:text-slate-400 mt-1">
                  HTTP: {m.lastHttpStatus ?? 'N/D'} • SSL: {m.lastSslDaysRemaining !== null && m.lastSslDaysRemaining !== undefined ? `${m.lastSslDaysRemaining} dias` : 'N/D'} • Última verificação: {m.lastCheckedAt ? new Date(m.lastCheckedAt).toLocaleString('pt-MZ') : 'Pendente'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={checkingId === m._id}
                  onClick={() => handleCheckNow(m._id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary-50 dark:bg-primary-950/40 text-primary-700 dark:text-primary-300 font-semibold hover:bg-primary-100 transition cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingId === m._id ? 'animate-spin' : ''}`} />
                  <span>Verificar Agora</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(m._id)}
                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
                  title="Eliminar monitor"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
