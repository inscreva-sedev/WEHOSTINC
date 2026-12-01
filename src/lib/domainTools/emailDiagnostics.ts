import { Resolver } from 'dns/promises';
import net from 'net';
import type { EmailDiagnosticsResult } from './types';
import { normalizeAndValidateDomain, isBlockedIp } from './validators';
import { lookupDnsRecords } from './dnsLookup';
import { lookupReverseDns } from './dnsExtended';

const DEFAULT_DKIM_SELECTORS = [
  'default',
  'google',
  'selector1',
  'selector2',
  'k1',
  'migadu',
  'mail',
  'dkim',
  's1',
  's2',
];

export function parseSpfRecord(rawSpf: string | null): EmailDiagnosticsResult['spf'] {
  if (!rawSpf) {
    return {
      present: false,
      valid: false,
      raw: null,
      mechanisms: [],
      allQualifier: null,
      lookupCountEstimate: 0,
      warnings: ['Nenhum registo SPF (v=spf1) encontrado nos registos TXT do domínio.'],
    };
  }

  const tokens = rawSpf.trim().split(/\s+/);
  const mechanisms = tokens.filter((t) => t.toLowerCase() !== 'v=spf1');
  const allToken = mechanisms.find((m) => /^[+\-~?]?all$/i.test(m)) || null;

  let lookupCount = 0;
  for (const m of mechanisms) {
    const clean = m.replace(/^[+\-~?]/, '').toLowerCase();
    if (
      clean.startsWith('include:') ||
      clean === 'a' ||
      clean.startsWith('a:') ||
      clean === 'mx' ||
      clean.startsWith('mx:') ||
      clean === 'ptr' ||
      clean.startsWith('exists:') ||
      clean.startsWith('redirect=')
    ) {
      lookupCount++;
    }
  }

  const warnings: string[] = [];
  if (!allToken) {
    warnings.push('SPF não define terminação ~all ou -all.');
  } else if (allToken.toLowerCase() === '+all') {
    warnings.push('CRÍTICO: SPF com +all permite qualquer servidor enviar e-mail em nome do domínio.');
  } else if (allToken.toLowerCase() === '?all') {
    warnings.push('Qualificador ?all é neutro e oferece proteção fraca contra spoofing.');
  }
  if (lookupCount > 10) {
    warnings.push(`SPF excede o limite RFC de 10 DNS lookups (${lookupCount} estimados).`);
  }

  return {
    present: true,
    valid: /^v=spf1(\s|$)/i.test(rawSpf) && allToken?.toLowerCase() !== '+all' && lookupCount <= 10,
    raw: rawSpf,
    mechanisms,
    allQualifier: allToken,
    lookupCountEstimate: lookupCount,
    warnings,
  };
}

export function parseDmarcRecord(rawDmarc: string | null): EmailDiagnosticsResult['dmarc'] {
  if (!rawDmarc) {
    return {
      present: false,
      valid: false,
      raw: null,
      policy: null,
      subdomainPolicy: null,
      pct: null,
      rua: [],
      ruf: [],
      warnings: ['Registo DMARC (_dmarc) ausente. Recomenda-se publicar pelo menos p=none ou p=quarantine.'],
    };
  }

  const tags = new Map<string, string>();
  rawDmarc
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((part) => {
      const idx = part.indexOf('=');
      if (idx > 0) {
        tags.set(part.slice(0, idx).trim().toLowerCase(), part.slice(idx + 1).trim());
      }
    });

  const policy = tags.get('p') || null;
  const subdomainPolicy = tags.get('sp') || null;
  const pctRaw = tags.get('pct');
  const pct = pctRaw !== undefined && !Number.isNaN(Number(pctRaw)) ? Number(pctRaw) : null;
  const rua = (tags.get('rua') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const ruf = (tags.get('ruf') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const warnings: string[] = [];
  const valid = /^v=DMARC1/i.test(rawDmarc) && Boolean(policy && ['none', 'quarantine', 'reject'].includes(policy.toLowerCase()));
  if (!valid) {
    warnings.push('Sintaxe DMARC inválida ou tag p= ausente.');
  } else if (policy?.toLowerCase() === 'none') {
    warnings.push('DMARC está apenas em modo monitorização (p=none); considere p=quarantine ou p=reject após validar.');
  }
  if (rua.length === 0) {
    warnings.push('Sem endereço rua= definido para receber relatórios agregados DMARC.');
  }

  return {
    present: true,
    valid,
    raw: rawDmarc,
    policy,
    subdomainPolicy,
    pct,
    rua,
    ruf,
    warnings,
  };
}

async function probeSmtpServer(host: string, ip: string, timeoutMs: number): Promise<EmailDiagnosticsResult['smtp']> {
  const tryPort = (port: number) =>
    new Promise<{ reachable: boolean; banner: string | null; supportsStartTls: boolean | null }>((resolve) => {
      let done = false;
      let buffer = '';
      let sentEhlo = false;
      const socket = net.createConnection({ host: ip, port });

      const finish = (reachable: boolean, banner: string | null, startTls: boolean | null) => {
        if (done) return;
        done = true;
        try {
          if (!socket.destroyed) {
            socket.write('QUIT\r\n');
            socket.destroy();
          }
        } catch {}
        resolve({ reachable, banner, supportsStartTls: startTls });
      };

      socket.setTimeout(timeoutMs);
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        if (!sentEhlo && /220[\s-]/m.test(buffer)) {
          sentEhlo = true;
          socket.write('EHLO tools.wehosthere.com\r\n');
        } else if (sentEhlo && /250\s/m.test(buffer)) {
          const firstBanner = buffer.split(/\r?\n/)[0]?.trim() || null;
          const hasStartTls = /STARTTLS/i.test(buffer);
          finish(true, firstBanner, hasStartTls);
        }
        if (buffer.length > 8192) {
          finish(true, buffer.split(/\r?\n/)[0]?.trim() || null, /STARTTLS/i.test(buffer));
        }
      });
      socket.on('timeout', () => {
        const firstBanner = buffer ? buffer.split(/\r?\n/)[0]?.trim() || null : null;
        finish(Boolean(firstBanner), firstBanner, firstBanner ? /STARTTLS/i.test(buffer) : null);
      });
      socket.on('error', () => finish(false, null, null));
    });

  // Try SMTP port 25 first, then submission 587 if port 25 is firewalled by cloud provider
  const p25 = await tryPort(25);
  if (p25.reachable) {
    return {
      testedHost: host,
      testedPort: 25,
      reachable: true,
      banner: p25.banner,
      supportsStartTls: p25.supportsStartTls,
      note: 'Servidor SMTP respondeu diretamente na porta 25.',
    };
  }

  const p587 = await tryPort(587);
  if (p587.reachable) {
    return {
      testedHost: host,
      testedPort: 587,
      reachable: true,
      banner: p587.banner,
      supportsStartTls: p587.supportsStartTls,
      note: 'Porta 25 inacessível a partir da edge cloud; servidor SMTP confirmou resposta na porta 587.',
    };
  }

  return {
    testedHost: host,
    testedPort: 25,
    reachable: false,
    banner: null,
    supportsStartTls: null,
    note: 'Não foi possível abrir ligação SMTP direta nas portas 25/587 (pode dever-se a firewall ou bloqueio da rede cloud).',
  };
}

export async function runEmailDiagnostics(
  rawDomain: string,
  options: { customSelector?: string; timeoutMs?: number } = {}
): Promise<EmailDiagnosticsResult> {
  const domain = normalizeAndValidateDomain(rawDomain);
  const timeoutMs = options.timeoutMs ?? 6000;
  const resolver = new Resolver();
  resolver.setServers(['1.1.1.1', '8.8.8.8']);

  const selectorsToTest = Array.from(
    new Set([
      ...(options.customSelector ? [options.customSelector.trim()] : []),
      ...DEFAULT_DKIM_SELECTORS,
    ].filter(Boolean))
  ).slice(0, 12);

  const [dnsAll, dmarcTxtRes, dkimResults] = await Promise.all([
    lookupDnsRecords(domain, 'ALL', { timeoutMs }),
    resolver.resolveTxt(`_dmarc.${domain}`).catch(() => [] as string[][]),
    Promise.all(
      selectorsToTest.map(async (sel) => {
        const dkimHost = `${sel}._domainkey.${domain}`;
        try {
          const txt = await resolver.resolveTxt(dkimHost);
          const joined = txt.map((chunks) => chunks.join('')).join(' ');
          if (/v=DKIM1|k=rsa|p=/i.test(joined)) {
            return {
              selector: sel,
              host: dkimHost,
              raw: joined,
              validKey: /p=[A-Za-z0-9+/=]{16,}/i.test(joined),
            };
          }
        } catch {
          // Check CNAME-based DKIM (common for Microsoft 365 / SendGrid)
          try {
            const cnames = await resolver.resolveCname(dkimHost);
            if (cnames.length > 0) {
              return {
                selector: sel,
                host: dkimHost,
                raw: `CNAME -> ${cnames[0]}`,
                validKey: true,
              };
            }
          } catch {
            // Selector absent
          }
        }
        return null;
      })
    ),
  ]);

  const mxRows = dnsAll.records
    .filter((r) => r.type === 'MX')
    .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));

  const mxDetailed = await Promise.all(
    mxRows.slice(0, 6).map(async (mx) => {
      const cleanHost = mx.value.replace(/\.$/, '').toLowerCase();
      const ips = await resolver.resolve4(cleanHost).catch(() => [] as string[]);
      const safeIps = ips.filter((ip) => !isBlockedIp(ip));
      const ptrs =
        safeIps.length > 0
          ? (await lookupReverseDns(safeIps[0], 2500).catch(() => null))?.hostnames || []
          : [];
      return {
        exchange: cleanHost,
        priority: mx.priority ?? 0,
        ips: safeIps,
        ptrs,
      };
    })
  );

  const spfRecord =
    dnsAll.records.find((r) => r.type === 'TXT' && /^v=spf1(\s|$)/i.test(r.value.trim()))?.value || null;
  const spfParsed = parseSpfRecord(spfRecord);

  const dmarcRaw =
    dmarcTxtRes
      .map((chunks) => chunks.join(''))
      .find((t) => /^v=DMARC1/i.test(t.trim())) || null;
  const dmarcParsed = parseDmarcRecord(dmarcRaw);

  const foundDkim = dkimResults.filter(
    (item): item is NonNullable<typeof item> => item !== null
  );
  const dkimWarnings =
    foundDkim.length === 0
      ? ['Nenhum registo DKIM encontrado nos seletores comuns. Pode informar um seletor personalizado para testar.']
      : foundDkim.some((d) => !d.validKey)
        ? ['Chave pública DKIM (p=) parece vazia ou revogada em um dos seletores.']
        : [];

  let smtpResult: EmailDiagnosticsResult['smtp'] = {
    testedHost: null,
    testedPort: null,
    reachable: false,
    banner: null,
    supportsStartTls: null,
    note: 'Sem registos MX configurados para testar ligação SMTP.',
  };

  if (mxDetailed.length > 0 && mxDetailed[0].ips.length > 0) {
    smtpResult = await probeSmtpServer(mxDetailed[0].exchange, mxDetailed[0].ips[0], Math.min(timeoutMs, 3500));
  }

  // Deterministic Deliverability Score (0 - 100)
  let score = 0;
  if (mxDetailed.length > 0) score += 25;
  if (spfParsed.present) score += spfParsed.valid ? 25 : 12;
  if (foundDkim.length > 0) score += foundDkim.every((d) => d.validKey) ? 20 : 10;
  if (dmarcParsed.present) {
    score += dmarcParsed.valid ? (dmarcParsed.policy === 'none' ? 14 : 20) : 8;
  }
  if (smtpResult.reachable) score += 5;
  if (mxDetailed.some((m) => m.ptrs.length > 0)) score += 5;

  return {
    domain,
    dkimSelectorTested: selectorsToTest,
    deliverabilityScore: Math.min(100, score),
    mx: {
      configured: mxDetailed.length > 0,
      records: mxDetailed,
    },
    spf: spfParsed,
    dkim: {
      found: foundDkim.length > 0,
      records: foundDkim,
      warnings: dkimWarnings,
    },
    dmarc: dmarcParsed,
    smtp: smtpResult,
    checkedAt: new Date().toISOString(),
  };
}
