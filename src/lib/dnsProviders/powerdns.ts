// PowerDNS Authoritative Server provider (HTTP API)
// Docs: https://doc.powerdns.com/authoritative/http-api/

import { CanonicalDnsRecord, DnsProvider, DnsProviderError } from './types';

export class PowerDnsProvider implements DnsProvider {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly defaultNs: string[];

  constructor() {
    this.baseUrl = (process.env.PDNS_API_URL || 'http://127.0.0.1:8081/api/v1/servers/localhost').replace(/\/+$/, '');
    this.apiKey = (process.env.PDNS_API_KEY || '').trim();
    this.defaultNs = (process.env.DNS_NAMESERVERS || 'ns1.wehosthere.com,ns2.wehosthere.com')
      .split(',').map(s => s.trim()).filter(Boolean);
  }

  getProviderType(): string {
    return 'powerdns';
  }

  isConfigured(): boolean {
    return !!this.apiKey;
  }

  getNameservers(): string[] {
    return this.defaultNs;
  }

  private fqdn(name: string): string {
    return name.endsWith('.') ? name : `${name}.`;
  }

  private async request(method: string, path: string, body?: any): Promise<any> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        'X-API-Key': this.apiKey,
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
      const msg = data?.error || data?.message || `PowerDNS API ${res.status}`;
      throw new DnsProviderError(`PowerDNS: ${msg}`, res.status);
    }
    return data;
  }

  // Converter conteúdo canónico para o formato de registo do PowerDNS
  private formatContent(r: CanonicalDnsRecord): string {
    switch (r.type) {
      case 'A':
      case 'AAAA':
        return r.content;
      case 'CNAME':
      case 'NS':
        return this.fqdn(r.content);
      case 'MX': {
        const [prio, ...rest] = r.content.split(/\s+/);
        return `${prio} ${this.fqdn(rest.join(' '))}`;
      }
      case 'SRV': {
        const parts = r.content.split(/\s+/);
        if (parts.length >= 4) {
          return `${parts[0]} ${parts[1]} ${parts[2]} ${this.fqdn(parts.slice(3).join(' '))}`;
        }
        return r.content;
      }
      case 'TXT': {
        const c = r.content.trim();
        if (c.startsWith('"') && c.endsWith('"')) return c;
        return `"${c.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
      }
      case 'CAA': {
        const parts = r.content.trim().split(/\s+/);
        if (parts.length >= 3) {
          let flag = parts[0];
          let tag = parts[1];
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
    const zoneName = this.fqdn(domain);
    try {
      await this.request('GET', `/zones/${encodeURIComponent(zoneName)}`);
      return; // já existe
    } catch (err: any) {
      if (err?.statusCode !== 404 && err?.statusCode !== 422) throw err;
    }

    // Criar zona nativa com SOA + NS
    const mname = this.fqdn(this.defaultNs[0] || 'ns1.wehosthere.com');
    const soaContent = `${mname} hostmaster.${zoneName} 1 10800 3600 604800 3600`;
    const nsRecords = this.defaultNs.map(ns => ({
      content: this.fqdn(ns),
      disabled: false,
    }));

    await this.request('PUT', '/zones', {
      name: zoneName,
      kind: 'Native',
      nameservers: this.defaultNs,
      rrsets: [
        {
          name: zoneName,
          type: 'SOA',
          ttl: 3600,
          records: [{ content: soaContent, disabled: false }],
        },
        ...nsRecords.map(rec => ({
          name: zoneName,
          type: 'NS' as const,
          ttl: 3600,
          records: [rec],
        })),
      ],
    });
  }

  async syncZone(domain: string, records: CanonicalDnsRecord[]): Promise<void> {
    const zoneName = this.fqdn(domain);
    await this.ensureZone(domain);

    const zone: any = await this.request('GET', `/zones/${encodeURIComponent(zoneName)}`);
    const zoneId = zone?.id || zoneName;

    // Mapa de rrsets existentes (ignorar SOA e NS do apex - geridos pela zona)
    const existing = new Map<string, { records: string[]; ttl: number }>();
    for (const rs of zone?.rrsets || []) {
      if (rs.type === 'SOA') continue;
      const isApex = rs.name === zoneName || rs.name === domain;
      if (rs.type === 'NS' && isApex) continue;
      const key = `${rs.type}|${rs.name}`;
      existing.set(key, {
        records: (rs.records || []).map((r: any) => r.content),
        ttl: rs.ttl || 3600,
      });
    }

    // Desejados agrupados por type|fqdn
    const desired = new Map<string, { name: string; type: string; records: string[]; ttl: number }>();
    for (const r of records) {
      const fqdnName = this.fqdn(r.subname ? `${r.subname}.${domain}` : domain);
      const key = `${r.type}|${fqdnName}`;
      const content = this.formatContent(r);
      const cur = desired.get(key);
      if (cur) {
        cur.records.push(content);
        cur.ttl = r.ttl;
      } else {
        desired.set(key, { name: fqdnName, type: r.type, records: [content], ttl: r.ttl });
      }
    }

    const changes: any[] = [];

    desired.forEach((d, key) => {
      const ex = existing.get(key);
      const same = ex && ex.ttl === d.ttl &&
        ex.records.length === d.records.length &&
        ex.records.every((v: string) => d.records.includes(v));
      if (!same) {
        changes.push({
          name: d.name,
          type: d.type,
          ttl: d.ttl,
          changetype: 'REPLACE',
          records: d.records.map((content: string) => ({ content, disabled: false })),
        });
      }
    });

    existing.forEach((ex, key) => {
      if (!desired.has(key)) {
        const [type, name] = key.split('|');
        changes.push({
          name,
          type,
          ttl: ex.ttl,
          changetype: 'DELETE',
          records: [],
        });
      }
    });

    if (changes.length > 0) {
      await this.request('PATCH', `/zones/${encodeURIComponent(zoneId)}`, { rrsets: changes });
    }
  }
}
