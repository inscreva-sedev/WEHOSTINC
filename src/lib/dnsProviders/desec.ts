// deSEC DNS Provider (https://desec.io)
// API REST: https://desec.readthedocs.io

import { CanonicalDnsRecord, DnsProvider, DnsProviderError } from './types';

const DEFAULT_NS = ['ns1.desec.io', 'ns2.desec.org'];

export class DeSecDnsProvider implements DnsProvider {
  private readonly baseUrl = 'https://desec.io/api/v1';
  private readonly token: string;

  constructor() {
    this.token = (process.env.DESEC_API_TOKEN || '').trim();
  }

  getProviderType(): string {
    return 'desec';
  }

  isConfigured(): boolean {
    return !!this.token;
  }

  getNameservers(): string[] {
    const custom = (process.env.DNS_NAMESERVERS || '').split(',').map(s => s.trim()).filter(Boolean);
    return custom.length > 0 ? custom : DEFAULT_NS;
  }

  private async request(method: string, path: string, body?: any): Promise<any> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        'Authorization': `Token ${this.token}`,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (res.status === 204) return null;
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }

    if (!res.ok) {
      const msg = data?.detail || data?.error || data?.message || `deSEC API ${res.status}`;
      throw new DnsProviderError(`deSEC: ${msg}`, res.status);
    }
    return data;
  }

  private withTrailingDot(host: string): string {
    const h = host.trim().replace(/\.+$/, '');
    return h ? `${h}.` : h;
  }

  // Converter conteúdo canónico para presentation format do DeSEC
  private formatRecord(r: CanonicalDnsRecord): string {
    switch (r.type) {
      case 'TXT': {
        const c = r.content.trim();
        if (c.startsWith('"') && c.endsWith('"')) return c;
        return `"${c.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
      }
      case 'CNAME':
      case 'NS':
        return this.withTrailingDot(r.content);
      case 'MX': {
        const parts = r.content.trim().split(/\s+/);
        if (parts.length >= 2) {
          return `${parts[0]} ${this.withTrailingDot(parts.slice(1).join(' '))}`;
        }
        return r.content;
      }
      case 'SRV': {
        const parts = r.content.trim().split(/\s+/);
        if (parts.length >= 4) {
          return `${parts[0]} ${parts[1]} ${parts[2]} ${this.withTrailingDot(parts.slice(3).join(' '))}`;
        }
        return r.content;
      }
      case 'CAA': {
        const parts = r.content.trim().split(/\s+/);
        if (parts.length >= 3) {
          let flag = parts[0];
          let tag = parts[1];
          // Corrigir registos antigos gravados como "issue 0 value" para RFC "0 issue \"value\""
          if (/^(issue|issuewild|iodef)$/i.test(parts[0]) && /^(0|128)$/.test(parts[1])) {
            tag = parts[0];
            flag = parts[1];
          }
          const rawVal = parts.slice(2).join(' ').trim();
          const val = rawVal.startsWith('"') && rawVal.endsWith('"')
            ? rawVal
            : `"${rawVal.replace(/^"+|"+$/g, '').replace(/"/g, '\\"')}"`;
          return `${flag} ${tag.toLowerCase()} ${val}`;
        }
        return r.content;
      }
      default:
        return r.content;
    }
  }

  async ensureZone(domain: string): Promise<void> {
    try {
      await this.request('GET', `/domains/${encodeURIComponent(domain)}/`);
      return; // já existe
    } catch (err: any) {
      if (err?.statusCode !== 404) throw err;
    }

    try {
      await this.request('POST', '/domains/', { name: domain });
    } catch (err: any) {
      // 409/conflito = domínio já existe noutra conta ou estado - propagar
      throw err;
    }
  }

  async syncZone(domain: string, records: CanonicalDnsRecord[]): Promise<void> {
    await this.ensureZone(domain);

    const existingRaw: any = await this.request('GET', `/domains/${encodeURIComponent(domain)}/rrsets/`);
    const existingRrsets: any[] = Array.isArray(existingRaw) ? existingRaw : (existingRaw?.rrsets || []);

    const existingMap = new Map<string, { records: string[]; ttl: number }>();
    for (const rs of existingRrsets) {
      if (rs.type === 'SOA') continue;
      // Ignorar NS no apex - delegação é feita no registador, não na zona
      if (rs.type === 'NS' && (rs.subname === '' || rs.subname === '@')) continue;
      existingMap.set(`${rs.type}|${rs.subname}`, { records: rs.records || [], ttl: rs.ttl || 3600 });
    }

    // Desejados agrupados por type|subname (apex = '')
    const desiredMap = new Map<string, { subname: string; type: string; records: string[]; ttl: number }>();
    for (const r of records) {
      const key = `${r.type}|${r.subname}`;
      const formatted = this.formatRecord(r);
      const cur = desiredMap.get(key);
      if (cur) {
        cur.records.push(formatted);
        cur.ttl = r.ttl;
      } else {
        desiredMap.set(key, { subname: r.subname, type: r.type, records: [formatted], ttl: r.ttl });
      }
    }

    // Uma única operação bulk atómica: upserts + deleções (records: [])
    const bulk: any[] = [];

    desiredMap.forEach((d, key) => {
      const ex = existingMap.get(key);
      const same = ex && ex.ttl === d.ttl &&
        ex.records.length === d.records.length &&
        ex.records.every((v: string) => d.records.includes(v));
      if (!same) {
        bulk.push({ subname: d.subname, type: d.type, records: d.records, ttl: d.ttl });
      }
    });

    existingMap.forEach((_, key) => {
      if (!desiredMap.has(key)) {
        const [type, subname] = key.split('|');
        bulk.push({ subname: subname || '', type, records: [], ttl: 3600 });
      }
    });

    if (bulk.length > 0) {
      // PUT cria/atualiza; PATCH também elimina com records:[] - usar PATCH cobre ambos
      await this.request('PATCH', `/domains/${encodeURIComponent(domain)}/rrsets/`, bulk);
    }
  }
}
