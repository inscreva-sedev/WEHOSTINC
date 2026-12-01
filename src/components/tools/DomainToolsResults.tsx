'use client';

import {
  CheckCircle2,
  XCircle,
  ExternalLink,
  ShieldCheck,
  ShieldAlert,
  Globe,
  Server,
  Clock,
  Lock,
  Unlock,
  AlertTriangle,
} from 'lucide-react';
import type {
  RdapWhoisResult,
  DnsLookupResult,
  IpLookupResult,
  NameserverLookupResult,
  WebsiteCheckResult,
  SslCheckResult,
} from '@/lib/domainTools/types';
import CopyButton from './CopyButton';

function formatIsoDate(value: string | null | undefined): string {
  if (!value) return 'Não disponível';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('pt-MZ', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function InfoFieldCard({
  label,
  value,
  mono = false,
  copyValue,
}: {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
  copyValue?: string | null;
}) {
  const display = value && value.trim() ? value : 'Não divulgado / N/D';
  const canCopy = Boolean((copyValue ?? value)?.trim());

  return (
    <div className="p-3.5 rounded-xl bg-gray-50/90 dark:bg-slate-800/70 border border-gray-200/80 dark:border-slate-700/80 flex items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-slate-400">
          {label}
        </p>
        <p
          className={`mt-1 text-sm font-semibold text-gray-900 dark:text-white break-words ${
            mono ? 'font-mono text-xs sm:text-sm' : ''
          }`}
        >
          {display}
        </p>
      </div>
      {canCopy && <CopyButton value={(copyValue ?? value) as string} />}
    </div>
  );
}

export function RdapWhoisView({ data }: { data: RdapWhoisResult }) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-gradient-to-r from-primary-50 to-blue-50 dark:from-slate-800 dark:to-slate-800/70 border border-primary-200/70 dark:border-slate-700">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-primary-600 text-white flex items-center justify-center shrink-0">
            <Globe className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold text-gray-900 dark:text-white font-mono truncate">
                {data.domain}
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase bg-primary-100 text-primary-800 dark:bg-primary-900/50 dark:text-primary-200">
                {data.queryType.toUpperCase()} {data.fallbackUsed ? '(Fallback)' : ''}
              </span>
              {data.registered === true && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  Registado
                </span>
              )}
              {data.registered === false && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  Sem registo RDAP/WHOIS detetado
                </span>
              )}
            </div>
            <p className="text-xs text-gray-600 dark:text-slate-400 mt-0.5">
              Verificado em {formatIsoDate(data.checkedAt)}
            </p>
          </div>
        </div>

        {data.sourceUrl && (
          <a
            href={data.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-900 text-primary-700 dark:text-primary-300 border border-primary-200 dark:border-slate-700 hover:bg-primary-50 dark:hover:bg-slate-700 transition"
          >
            <span>Consultar fonte original</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <InfoFieldCard label="Domínio" value={data.domain} mono />
        <InfoFieldCard label="Registrar Responsável" value={data.registrar} />
        <InfoFieldCard label="ID do Domínio (Handle)" value={data.domainId} mono />
        <InfoFieldCard label="Data de Registo" value={formatIsoDate(data.createdAt)} />
        <InfoFieldCard label="Última Atualização" value={formatIsoDate(data.updatedAt)} />
        <InfoFieldCard label="Data de Expiração" value={formatIsoDate(data.expiresAt)} />
        <InfoFieldCard
          label="Servidor RDAP / WHOIS"
          value={data.rdapServer || data.whoisServer}
          mono
        />
        <InfoFieldCard
          label="Privacidade WHOIS"
          value={
            data.privacyProtected === true
              ? 'Ativa / Dados Redactados'
              : data.privacyProtected === false
                ? 'Dados Públicos Visíveis'
                : 'Não especificado'
          }
        />
        <InfoFieldCard label="URL do Registrar" value={data.registrarUrl} mono />
      </div>

      {data.privacyNotice && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{data.privacyNotice}</span>
        </div>
      )}

      {/* Estados e Nameservers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 mb-3">
            Estado do Domínio (EPP / RDAP Status)
          </h4>
          {data.statuses.length === 0 ? (
            <p className="text-xs text-gray-500 dark:text-slate-400">Nenhum código de estado divulgado.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {data.statuses.map((st, idx) => (
                <span
                  key={`${st}-${idx}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono bg-gray-100 dark:bg-slate-800 text-gray-800 dark:text-slate-200 border border-gray-200 dark:border-slate-700"
                >
                  {st}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 mb-3">
            Nameservers ({data.nameservers.length})
          </h4>
          {data.nameservers.length === 0 ? (
            <p className="text-xs text-gray-500 dark:text-slate-400">Nenhum nameserver registado na resposta.</p>
          ) : (
            <div className="space-y-2">
              {data.nameservers.map((ns) => (
                <div
                  key={ns}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-gray-50 dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700"
                >
                  <span className="font-mono text-xs sm:text-sm text-gray-900 dark:text-white">{ns}</span>
                  <CopyButton value={ns} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Contactos Públicos */}
      <div className="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 mb-3">
          Informações de Contacto Público
        </h4>
        {data.contacts.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-slate-400">
            Nenhum contacto público disponibilizado pelo servidor de registo.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.contacts.map((contact, idx) => (
              <div
                key={`${contact.role}-${idx}`}
                className="p-3 rounded-xl bg-gray-50 dark:bg-slate-800/70 border border-gray-200/70 dark:border-slate-700 text-xs space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase text-primary-700 dark:text-primary-300">
                    {contact.role}
                  </span>
                  {contact.redacted && (
                    <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                      Redactado
                    </span>
                  )}
                </div>
                {contact.name && <p className="text-gray-800 dark:text-slate-200">Nome: {contact.name}</p>}
                {contact.organization && (
                  <p className="text-gray-800 dark:text-slate-200">Org.: {contact.organization}</p>
                )}
                {contact.email && (
                  <p className="text-gray-700 dark:text-slate-300 font-mono">E-mail: {contact.email}</p>
                )}
                {contact.phone && <p className="text-gray-700 dark:text-slate-300">Tel.: {contact.phone}</p>}
                {contact.country && <p className="text-gray-500 dark:text-slate-400">País: {contact.country}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      {data.rawExcerpt && (
        <details className="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-900">
          <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-slate-300">
            Ver resposta bruta WHOIS
          </summary>
          <pre className="mt-3 p-3 rounded-xl bg-gray-900 text-gray-100 text-[11px] overflow-x-auto whitespace-pre-wrap font-mono">
            {data.rawExcerpt}
          </pre>
        </details>
      )}
    </div>
  );
}

export function DnsLookupView({ data }: { data: DnsLookupResult }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 p-4 rounded-2xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700">
        <div>
          <h3 className="text-base font-bold text-gray-900 dark:text-white">
            Registos DNS para <span className="font-mono text-primary-600 dark:text-primary-400">{data.domain}</span>
          </h3>
          <p className="text-xs text-gray-500 dark:text-slate-400">
            Filtro: <strong>{data.recordType}</strong> • Provedor: {data.provider} •{' '}
            {formatIsoDate(data.checkedAt)}
          </p>
        </div>
        <span className="px-3 py-1 rounded-full text-xs font-bold bg-primary-100 dark:bg-primary-900/50 text-primary-800 dark:text-primary-200">
          {data.records.length} registo(s)
        </span>
      </div>

      {data.records.length === 0 ? (
        <div className="p-6 text-center rounded-2xl border border-dashed border-gray-300 dark:border-slate-700 text-sm text-gray-500 dark:text-slate-400">
          Nenhum registo {data.recordType !== 'ALL' ? data.recordType : 'DNS'} encontrado para este domínio.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-gray-50 dark:bg-slate-800/90 border-b border-gray-200 dark:border-slate-700 text-[11px] uppercase tracking-wider text-gray-500 dark:text-slate-400">
                <th className="py-3 px-4">Host</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Value</th>
                <th className="py-3 px-4">TTL</th>
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4 text-right">Copiar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
              {data.records.map((rec, idx) => (
                <tr key={`${rec.type}-${rec.value}-${idx}`} className="hover:bg-gray-50/70 dark:hover:bg-slate-800/50">
                  <td className="py-3 px-4 font-mono text-xs text-gray-700 dark:text-slate-300 whitespace-nowrap">
                    {rec.host}
                  </td>
                  <td className="py-3 px-4">
                    <span className="inline-block px-2 py-0.5 rounded font-mono text-xs font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                      {rec.type}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-gray-900 dark:text-white break-all max-w-md">
                    {rec.value}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-gray-600 dark:text-slate-400 whitespace-nowrap">
                    {rec.ttl !== null ? `${rec.ttl}s` : '—'}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-gray-600 dark:text-slate-400 whitespace-nowrap">
                    {rec.priority !== undefined && rec.priority !== null ? rec.priority : '—'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <CopyButton value={rec.value} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.resolverErrors.length > 0 && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 text-xs text-amber-800 dark:text-amber-300">
          Alguns tipos não responderam: {data.resolverErrors.map((e) => `${e.type} (${e.reason})`).join('; ')}
        </div>
      )}
    </div>
  );
}

export function IpLookupView({ data }: { data: IpLookupResult }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-bold font-mono text-gray-900 dark:text-white">{data.ip}</h3>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300">
              IPv{data.version}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                data.isPublic
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                  : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
              }`}
            >
              {data.isPublic ? 'Público' : 'Privado / Reservado'}
            </span>
          </div>
          <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
            Fonte: {data.provider} • {formatIsoDate(data.checkedAt)}
          </p>
        </div>
        {data.sourceUrl && (
          <a
            href={data.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-primary-600 dark:text-primary-400 hover:bg-gray-50 transition"
          >
            <span>Registo RDAP</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <InfoFieldCard label="Endereço IP" value={data.ip} mono />
        <InfoFieldCard
          label="País & Região"
          value={[data.country, data.region, data.city].filter(Boolean).join(', ') || data.countryCode}
        />
        <InfoFieldCard label="Organização" value={data.organization} />
        <InfoFieldCard label="ISP" value={data.isp} />
        <InfoFieldCard label="ASN" value={data.asn} mono />
        <InfoFieldCard label="Rede & Prefixo (CIDR)" value={data.networkCidr} mono />
        <InfoFieldCard label="Nome da Rede" value={data.networkName} mono />
        <InfoFieldCard label="RIR / Handle Público" value={[data.rir, data.handle].filter(Boolean).join(' • ')} mono />
        <InfoFieldCard
          label="Registo Público"
          value={
            data.registrationDates.registered
              ? `Criado: ${formatIsoDate(data.registrationDates.registered)}`
              : null
          }
        />
      </div>

      {data.abuseEmails.length > 0 && (
        <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-slate-800/70 border border-gray-200 dark:border-slate-700 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-gray-600 dark:text-slate-300">Contacto Abuse:</span>
          {data.abuseEmails.map((em) => (
            <span key={em} className="inline-flex items-center gap-1.5 font-mono text-gray-900 dark:text-white">
              {em}
              <CopyButton value={em} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function NameserverLookupView({ data }: { data: NameserverLookupResult }) {
  return (
    <div className="space-y-5">
      <div className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-gray-900 dark:text-white">
            Nameservers para <span className="font-mono text-primary-600 dark:text-primary-400">{data.domain}</span>
          </h3>
          <p className="text-xs text-gray-500 dark:text-slate-400">
            Provedor: {data.provider} • {formatIsoDate(data.checkedAt)}
          </p>
        </div>
        <span className="px-3 py-1 rounded-full text-xs font-bold bg-primary-100 dark:bg-primary-900/50 text-primary-800 dark:text-primary-200">
          {data.nameservers.length} NS identificado(s)
        </span>
      </div>

      {data.nameservers.length === 0 ? (
        <div className="p-6 text-center rounded-2xl border border-dashed border-gray-300 dark:border-slate-700 text-sm text-gray-500 dark:text-slate-400">
          Nenhum nameserver autorizado encontrado para {data.domain}.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-gray-50 dark:bg-slate-800/90 border-b border-gray-200 dark:border-slate-700 text-[11px] uppercase tracking-wider text-gray-500 dark:text-slate-400">
                <th className="py-3 px-4">Nameserver</th>
                <th className="py-3 px-4">IPs Associados (IPv4 / IPv6)</th>
                <th className="py-3 px-4">Estado da Resolução</th>
                <th className="py-3 px-4">Latência</th>
                <th className="py-3 px-4 text-right">Copiar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
              {data.nameservers.map((entry) => (
                <tr key={entry.nameserver} className="hover:bg-gray-50/70 dark:hover:bg-slate-800/50">
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-gray-900 dark:text-white">
                    {entry.nameserver}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-gray-700 dark:text-slate-300">
                    {[...entry.ipv4, ...entry.ipv6].length > 0
                      ? [...entry.ipv4, ...entry.ipv6].join(', ')
                      : 'Sem IP resolvido'}
                  </td>
                  <td className="py-3 px-4">
                    {entry.resolutionStatus === 'reachable' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Autoritativo Ativo
                      </span>
                    ) : entry.resolutionStatus === 'unresponsive' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Sem resposta SOA/NS
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300">
                        {entry.resolutionStatus}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-gray-600 dark:text-slate-400">
                    {entry.responseTimeMs !== null ? `${entry.responseTimeMs} ms` : '—'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <CopyButton value={entry.nameserver} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Registos relacionados */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <InfoFieldCard
          label="Registos A / AAAA Relacionados"
          value={[...data.relatedRecords.a, ...data.relatedRecords.aaaa].join(', ') || null}
          mono
        />
        <InfoFieldCard
          label="Servidores MX Relacionados"
          value={data.relatedRecords.mx.map((m) => `${m.exchange} (prio ${m.priority})`).join(', ') || null}
          mono
        />
        <InfoFieldCard label="Registo SOA" value={data.relatedRecords.soa} mono />
      </div>
    </div>
  );
}

export function WebsiteCheckView({ data }: { data: WebsiteCheckResult }) {
  return (
    <div className="space-y-4">
      <div
        className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
          data.reachable
            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50'
            : 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          {data.reachable ? (
            <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <XCircle className="w-8 h-8 text-rose-600 dark:text-rose-400 shrink-0" />
          )}
          <div className="min-w-0">
            <h3 className="text-base font-bold text-gray-900 dark:text-white truncate">
              {data.reachable ? 'Website Acessível Online' : 'Website Inacessível / Erro HTTP'}
            </h3>
            <p className="text-xs text-gray-600 dark:text-slate-300 font-mono truncate">{data.finalUrl}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {data.statusCode && (
            <span className="px-3 py-1 rounded-full text-xs font-bold font-mono bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white">
              HTTP {data.statusCode} {data.statusText || ''}
            </span>
          )}
          {data.responseTimeMs !== null && (
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-200">
              <Clock className="w-3.5 h-3.5 text-primary-500" />
              {data.responseTimeMs} ms
            </span>
          )}
        </div>
      </div>

      {data.error && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-200">
          Detalhe: {data.error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <InfoFieldCard
          label="Estado HTTP"
          value={data.statusCode ? `${data.statusCode} (${data.statusText || 'OK'})` : 'Sem resposta HTTP'}
          mono
        />
        <InfoFieldCard
          label="Tempo de Resposta"
          value={data.responseTimeMs !== null ? `${data.responseTimeMs} ms` : null}
          mono
        />
        <InfoFieldCard label="URL Final" value={data.finalUrl} mono />
        <InfoFieldCard label="IP Público Resolvido" value={data.resolvedIp} mono />
        <InfoFieldCard label="Servidor (Header Server)" value={data.serverHeader} mono />
        <InfoFieldCard label="Data & Hora da Verificação" value={formatIsoDate(data.checkedAt)} />
      </div>

      {data.redirects.length > 0 && (
        <div className="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 mb-3">
            Cadeia de Redirecionamentos ({data.redirectCount})
          </h4>
          <div className="space-y-2">
            {data.redirects.map((hop, idx) => (
              <div
                key={`${hop.url}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-gray-50 dark:bg-slate-800 text-xs font-mono"
              >
                <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 font-bold">
                  {hop.statusCode}
                </span>
                <span className="flex-1 truncate text-gray-700 dark:text-slate-300">
                  {hop.url} → {hop.location}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function SslCheckView({ data }: { data: SslCheckResult }) {
  return (
    <div className="space-y-4">
      <div
        className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
          data.valid
            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50'
            : 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50'
        }`}
      >
        <div className="flex items-center gap-3">
          {data.valid ? (
            <ShieldCheck className="w-8 h-8 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert className="w-8 h-8 text-rose-600 dark:text-rose-400 shrink-0" />
          )}
          <div>
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              {data.valid ? 'Certificado SSL/TLS Válido' : 'Certificado Inválido / Atenção'}
            </h3>
            <p className="text-xs text-gray-600 dark:text-slate-300">{data.validReason}</p>
          </div>
        </div>
        {data.daysRemaining !== null && (
          <span
            className={`px-3 py-1 rounded-full text-xs font-bold ${
              data.daysRemaining > 15
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                : data.daysRemaining > 0
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
            }`}
          >
            {data.daysRemaining > 0 ? `${data.daysRemaining} dias restantes` : 'Expirado'}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <InfoFieldCard label="Domínio Inspecionado" value={`${data.hostname}:${data.port}`} mono />
        <InfoFieldCard label="Emissor (Issuer)" value={data.issuerOrg || data.issuer} />
        <InfoFieldCard label="Protocolo TLS" value={data.protocol} mono />
        <InfoFieldCard label="Data de Emissão" value={formatIsoDate(data.validFrom)} />
        <InfoFieldCard label="Data de Expiração" value={formatIsoDate(data.validTo)} />
        <InfoFieldCard
          label="Dias até Expiração"
          value={data.daysRemaining !== null ? `${data.daysRemaining} dia(s)` : null}
        />
        <InfoFieldCard label="Subject / CN" value={data.subject} />
        <InfoFieldCard label="Número de Série" value={data.serialNumber} mono />
        <InfoFieldCard label="Fingerprint SHA-256" value={data.fingerprint256} mono />
      </div>

      <div className="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 mb-3">
          Domínios Protegidos (SANs - {data.protectedDomains.length})
        </h4>
        {data.protectedDomains.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-slate-400">Nenhum SAN listado.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {data.protectedDomains.map((san) => (
              <span
                key={san}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 font-mono text-xs text-gray-800 dark:text-slate-200"
              >
                <Server className="w-3 h-3 text-primary-500" />
                {san}
              </span>
            ))}
          </div>
        )}
      </div>

      {data.supportedTlsVersions && data.supportedTlsVersions.length > 0 && (
        <div className="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 mb-3">
            Compatibilidade de Versões TLS
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {data.supportedTlsVersions.map((ver) => (
              <div
                key={ver.version}
                className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
                  ver.supported
                    ? ver.deprecated
                      ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                      : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                    : 'bg-gray-50 dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-500 dark:text-slate-400'
                }`}
              >
                <span className="font-mono font-bold">{ver.version}</span>
                <span className="font-semibold">
                  {ver.supported ? (ver.deprecated ? 'Obsoleta' : 'Ativa') : 'Desativada'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {data.chain && data.chain.length > 0 && (
        <div className="p-4 rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
              Validador da Cadeia SSL ({data.chain.length} certificados)
            </h4>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                data.chainValid
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {data.chainValid ? 'Cadeia Confiável' : 'Cadeia Incompleta / Não Confiável'}
            </span>
          </div>
          <div className="space-y-2">
            {data.chain.map((cert, idx) => (
              <div
                key={`${cert.serialNumber || idx}-${idx}`}
                className="p-3 rounded-xl bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <span className="font-bold text-primary-600 dark:text-primary-400 mr-2">#{idx + 1}</span>
                  <span className="font-semibold text-gray-900 dark:text-white">{cert.subject || 'Certificado'}</span>
                  <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-0.5">
                    Emissor: {cert.issuer || 'N/D'} {cert.selfSigned ? '(Autoassinado / Root)' : ''}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-gray-500 dark:text-slate-400">
                  Expira: {formatIsoDate(cert.validTo)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
