import { DnsRecordType } from '@/lib/models/DnsZone';

export const DNS_RECORD_TYPES: DnsRecordType[] = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV', 'CAA'];

const HOSTNAME_LABEL = /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/i;

export function normalizeRecordName(raw: string, zoneDomain: string): string | null {
  let name = String(raw || '').trim().toLowerCase().replace(/\.+$/, '');
  if (!name || name === '@') return '@';
  // Aceitar FQDN dentro da zona
  if (name.endsWith('.' + zoneDomain)) {
    name = name.slice(0, -(zoneDomain.length + 1));
  }
  if (name === zoneDomain) return '@';
  const labels = name.split('.');
  for (const label of labels) {
    if (label === '*') continue;
    if (!HOSTNAME_LABEL.test(label)) return null;
  }
  return name;
}

function isIPv4(ip: string): boolean {
  const parts = ip.split('.');
  return parts.length === 4 && parts.every(p => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

// Validação simples de IPv6 (sem dependência externa)
function isIPv6(ip: string): boolean {
  if (!ip.includes(':')) return false;
  return /^[0-9a-fA-F:.]+$/.test(ip) && ip.split(':').length >= 3;
}

export interface ValidatedDnsRecord {
  type: DnsRecordType;
  name: string;
  content: string;
  ttl: number;
  priority?: number;
}

export function validateDnsRecord(
  input: { type?: string; name?: string; content?: string; ttl?: number | string; priority?: number | string },
  zoneDomain: string
): { ok: true; record: ValidatedDnsRecord } | { ok: false; error: string } {
  const type = String(input.type || '').toUpperCase() as DnsRecordType;
  if (!DNS_RECORD_TYPES.includes(type)) {
    return { ok: false, error: `Tipo de registo inválido. Use: ${DNS_RECORD_TYPES.join(', ')}` };
  }

  const name = normalizeRecordName(String(input.name || ''), zoneDomain);
  if (name === null) {
    return { ok: false, error: 'Nome de registo inválido.' };
  }

  let content = String(input.content || '').trim();
  if (!content) {
    return { ok: false, error: 'Conteúdo/valor do registo é obrigatório.' };
  }
  if (content.length > 2048) {
    return { ok: false, error: 'Conteúdo demasiado longo (máx. 2048 caracteres).' };
  }

  // Validações por tipo
  switch (type) {
    case 'A':
      if (!isIPv4(content)) return { ok: false, error: 'Registo A requer um endereço IPv4 válido.' };
      break;
    case 'AAAA':
      if (!isIPv6(content)) return { ok: false, error: 'Registo AAAA requer um endereço IPv6 válido.' };
      break;
    case 'CNAME':
    case 'NS': {
      content = content.toLowerCase().replace(/\.+$/, '');
      if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(content) || content.includes('..')) {
        return { ok: false, error: `${type} requer um hostname válido.` };
      }
      break;
    }
    case 'MX': {
      const parts = content.split(/\s+/);
      if (parts.length < 2) return { ok: false, error: 'MX requer formato "prioridade hostname" (ex: 10 mail.exemplo.com).' };
      const prio = parseInt(parts[0], 10);
      if (isNaN(prio) || prio < 0 || prio > 65535) return { ok: false, error: 'Prioridade MX inválida.' };
      const host = parts.slice(1).join(' ').toLowerCase().replace(/\.+$/, '');
      if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(host)) return { ok: false, error: 'Hostname MX inválido.' };
      content = `${prio} ${host}`;
      break;
    }
    case 'TXT':
      // Texto livre; remover apenas espaços nas extremidades
      break;
    case 'SRV': {
      const parts = content.split(/\s+/);
      if (parts.length < 4) return { ok: false, error: 'SRV requer formato "prioridade peso porta alvo".' };
      const nums = parts.slice(0, 3).map(n => parseInt(n, 10));
      if (nums.some(n => isNaN(n) || n < 0 || n > 65535)) return { ok: false, error: 'Valores SRV inválidos.' };
      const target = parts.slice(3).join(' ').toLowerCase().replace(/\.+$/, '');
      content = `${nums.join(' ')} ${target}`;
      break;
    }
    case 'CAA': {
      const parts = content.split(/\s+/);
      if (parts.length < 3) {
        return { ok: false, error: 'CAA requer formato "flag tag value" (ex: 0 issue "letsencrypt.org").' };
      }

      let flag: string;
      let tag: string;
      let rawValue: string;

      if (/^(0|128)$/.test(parts[0]) && /^(issue|issuewild|iodef)$/i.test(parts[1])) {
        // Formato padrão RFC 8659 / deSEC: 0 issue "letsencrypt.org"
        flag = parts[0];
        tag = parts[1].toLowerCase();
        rawValue = parts.slice(2).join(' ').trim();
      } else if (/^(issue|issuewild|iodef)$/i.test(parts[0]) && /^(0|128)$/.test(parts[1])) {
        // Compatibilidade com formato antigo invertido: issue 0 "letsencrypt.org"
        tag = parts[0].toLowerCase();
        flag = parts[1];
        rawValue = parts.slice(2).join(' ').trim();
      } else {
        return { ok: false, error: 'CAA requer formato "flag tag value" (ex: 0 issue "letsencrypt.org").' };
      }

      if (!rawValue) {
        return { ok: false, error: 'Valor CAA é obrigatório (ex: "letsencrypt.org").' };
      }
      const value = rawValue.startsWith('"') && rawValue.endsWith('"')
        ? rawValue
        : `"${rawValue.replace(/^"+|"+$/g, '').replace(/"/g, '\\"')}"`;

      content = `${flag} ${tag} ${value}`;
      break;
    }
  }

  const ttl = Math.min(Math.max(parseInt(String(input.ttl ?? '3600'), 10) || 3600, 60), 86400);

  let priority: number | undefined;
  if (type === 'MX') {
    priority = parseInt(content.split(/\s+/)[0], 10);
  } else if (type === 'SRV') {
    priority = parseInt(content.split(/\s+/)[0], 10);
  }

  return { ok: true, record: { type, name, content, ttl, priority } };
}

export function displayName(name: string, zoneDomain: string): string {
  return name === '@' ? zoneDomain : `${name}.${zoneDomain}`;
}
