import type {
  DnsLookupResult,
  DnssecResult,
  DomainHealthCheckItem,
  DomainHealthDashboardResult,
  DomainHealthIssue,
  EmailDiagnosticsResult,
  RdapWhoisResult,
  SeoAndWebsiteAuditResult,
  SslCheckResult,
} from './types';
import { normalizeAndValidateDomain } from './validators';
import { lookupDnsRecords } from './dnsLookup';
import { inspectSslCertificate } from './sslChecker';
import { runEmailDiagnostics } from './emailDiagnostics';
import { runSeoAndWebsiteAudit } from './websiteSeoTools';
import { checkDnssec } from './dnsExtended';
import { lookupDomainRdapOrWhois } from './rdapWhois';

export interface DomainHealthRawInputs {
  domain: string;
  dns: DnsLookupResult | null;
  ssl: SslCheckResult | null;
  sslError?: string | null;
  email: EmailDiagnosticsResult | null;
  seoWeb: SeoAndWebsiteAuditResult | null;
  seoWebError?: string | null;
  dnssec: DnssecResult | null;
  whois: RdapWhoisResult | null;
}

export function calculateDomainHealthScore(inputs: DomainHealthRawInputs): DomainHealthDashboardResult {
  const checks: DomainHealthCheckItem[] = [];
  const issues: DomainHealthIssue[] = [];
  const recommendations = new Set<string>();

  // 1. DNS Infrastructure (Weight: 18)
  const nsCount = inputs.dns?.records.filter((r) => r.type === 'NS').length ?? 0;
  const hasARecord = Boolean(inputs.dns?.records.some((r) => r.type === 'A' || r.type === 'AAAA'));
  let dnsPoints = 0;
  if (nsCount >= 2 && hasARecord) dnsPoints = 18;
  else if (nsCount >= 1 || hasARecord) dnsPoints = 10;

  checks.push({
    id: 'dns_config',
    category: 'DNS',
    label: 'Configuração Base de DNS (A/AAAA & NS)',
    status: dnsPoints === 18 ? 'pass' : dnsPoints > 0 ? 'warning' : 'fail',
    weight: 18,
    earnedPoints: dnsPoints,
    summary:
      dnsPoints === 18
        ? `${nsCount} nameserver(s) e resolução IP ativos.`
        : 'Registos A/AAAA ou redundância de NS incompletos.',
  });

  if (nsCount < 2) {
    issues.push({
      severity: nsCount === 0 ? 'critical' : 'medium',
      category: 'DNS',
      title: 'Redundância de Nameservers insuficiente',
      description: `Detetado(s) apenas ${nsCount} registo(s) NS para ${inputs.domain}.`,
      recommendation: 'Configure pelo menos 2 nameservers autoritativos em zonas distintas.',
    });
    recommendations.add('Garanta pelo menos 2 registos NS ativos na zona DNS.');
  }
  if (!hasARecord) {
    issues.push({
      severity: 'high',
      category: 'DNS',
      title: 'Sem registo A / AAAA ativo',
      description: 'O domínio raiz não aponta atualmente para nenhum IP IPv4/IPv6.',
      recommendation: 'Publique um registo A (ou AAAA) apontando para o IP do seu servidor de hospedagem.',
    });
    recommendations.add('Adicione um registo A apontando para o servidor web.');
  }

  // 2. SSL / TLS Security (Weight: 22)
  let sslPoints = 0;
  let sslStatus: DomainHealthCheckItem['status'] = 'fail';
  let sslSummary = inputs.sslError || 'Certificado SSL/TLS indisponível na porta 443.';

  if (inputs.ssl) {
    if (inputs.ssl.valid) {
      if (inputs.ssl.daysRemaining !== null && inputs.ssl.daysRemaining <= 14) {
        sslPoints = 14;
        sslStatus = 'warning';
        sslSummary = `Certificado válido, mas expira em ${inputs.ssl.daysRemaining} dia(s).`;
        issues.push({
          severity: 'high',
          category: 'SSL/TLS',
          title: 'Certificado SSL próximo da expiração',
          description: `O certificado expira em ${inputs.ssl.daysRemaining} dias.`,
          recommendation: 'Renove o certificado SSL/TLS antes da expiração para evitar alertas nos navegadores.',
        });
        recommendations.add('Renove o certificado SSL com urgência.');
      } else {
        sslPoints = 22;
        sslStatus = 'pass';
        sslSummary = `Válido (${inputs.ssl.issuerOrg || inputs.ssl.issuer || 'CA'}) - ${inputs.ssl.daysRemaining ?? '?'} dias restantes.`;
      }
    } else {
      sslPoints = 4;
      sslStatus = 'fail';
      sslSummary = inputs.ssl.validReason;
      issues.push({
        severity: 'critical',
        category: 'SSL/TLS',
        title: 'Certificado SSL inválido ou expirado',
        description: inputs.ssl.validReason,
        recommendation: 'Emita ou reinstale um certificado SSL válido cobrindo o domínio.',
      });
      recommendations.add('Instale um certificado SSL/TLS válido (ex.: Let’s Encrypt ou SSL comercial).');
    }
  } else {
    issues.push({
      severity: 'critical',
      category: 'SSL/TLS',
      title: 'HTTPS / SSL inacessível na porta 443',
      description: sslSummary,
      recommendation: 'Ative HTTPS na porta 443 no servidor ou painel de hospedagem.',
    });
    recommendations.add('Ative SSL/TLS na porta 443 para proteger o tráfego do website.');
  }

  checks.push({
    id: 'ssl_tls',
    category: 'SSL/TLS',
    label: 'Certificado & Validade SSL/TLS',
    status: sslStatus,
    weight: 22,
    earnedPoints: sslPoints,
    summary: sslSummary,
  });

  // 3. Email Authentication (MX, SPF, DKIM, DMARC — Weight: 20)
  const emailScore = inputs.email?.deliverabilityScore ?? 0;
  const emailPoints = Math.round((emailScore / 100) * 20);
  const emailStatus: DomainHealthCheckItem['status'] =
    emailPoints >= 16 ? 'pass' : emailPoints >= 9 ? 'warning' : 'fail';

  checks.push({
    id: 'email_auth',
    category: 'Email',
    label: 'Autenticação de E-mail (MX, SPF, DKIM, DMARC)',
    status: emailStatus,
    weight: 20,
    earnedPoints: emailPoints,
    summary: inputs.email
      ? `Entregabilidade ${emailScore}/100 • MX: ${inputs.email.mx.configured ? 'Sim' : 'Não'} • SPF: ${inputs.email.spf.present ? 'Sim' : 'Não'} • DMARC: ${inputs.email.dmarc.present ? 'Sim' : 'Não'}`
      : 'Não foi possível auditar registos de e-mail.',
  });

  if (inputs.email) {
    if (!inputs.email.spf.present || !inputs.email.spf.valid) {
      issues.push({
        severity: inputs.email.spf.present ? 'medium' : 'high',
        category: 'Email',
        title: inputs.email.spf.present ? 'Configuração SPF com avisos' : 'Registo SPF ausente',
        description: inputs.email.spf.warnings[0] || 'Falta política SPF para autenticar envios.',
        recommendation: 'Publique um registo TXT v=spf1 autorizando apenas os seus servidores de e-mail.',
      });
      recommendations.add('Configure ou corrija o registo SPF (TXT) do domínio.');
    }
    if (!inputs.email.dmarc.present) {
      issues.push({
        severity: 'medium',
        category: 'Email',
        title: 'Registo DMARC (_dmarc) ausente',
        description: 'Sem DMARC, provedores como Gmail/Outlook têm menos garantia contra spoofing do domínio.',
        recommendation: 'Publique _dmarc.<dominio> com v=DMARC1; p=quarantine; pct=100.',
      });
      recommendations.add('Adicione política DMARC (_dmarc TXT) para melhorar a entregabilidade.');
    }
    if (!inputs.email.dkim.found) {
      issues.push({
        severity: 'low',
        category: 'Email',
        title: 'Nenhum seletor DKIM comum detetado',
        description: 'Nenhum seletor DKIM padrão foi encontrado automaticamente.',
        recommendation: 'Verifique no seu provedor de e-mail o seletor DKIM ativo e publique a chave TXT.',
      });
    }
  }

  // 4. Website Availability & HTTP/HTTPS Redirect (Weight: 18)
  const httpCode = inputs.seoWeb?.httpStatusCode ?? null;
  let webPoints = 0;
  let webStatus: DomainHealthCheckItem['status'] = 'fail';
  let webSummary = inputs.seoWebError || 'Website não respondeu à sonda HTTP/HTTPS.';

  if (inputs.seoWeb && httpCode !== null && httpCode < 400) {
    webPoints = inputs.seoWeb.httpsSupported ? 18 : 11;
    if (inputs.seoWeb.httpRedirectsToHttps === false) {
      webPoints = Math.max(10, webPoints - 4);
      issues.push({
        severity: 'medium',
        category: 'Website & HTTP',
        title: 'HTTP não redireciona automaticamente para HTTPS',
        description: 'Acesso por http:// permanece sem redirecionar para https://.',
        recommendation: 'Configure redirecionamento 301 permanente de HTTP para HTTPS.',
      });
      recommendations.add('Configure redirecionamento 301 de HTTP para HTTPS.');
    }
    webStatus = webPoints >= 16 ? 'pass' : 'warning';
    webSummary = `HTTP ${httpCode} em ${inputs.seoWeb.responseTimeMs ?? 0} ms`;
  } else {
    issues.push({
      severity: 'high',
      category: 'Website & HTTP',
      title: 'Website indisponível ou com erro HTTP',
      description: httpCode ? `Respondeu com HTTP ${httpCode}.` : webSummary,
      recommendation: 'Verifique a aplicação web, servidor Nginx/Apache ou apontamento DNS.',
    });
    recommendations.add('Verifique o estado do servidor web e logs HTTP.');
  }

  checks.push({
    id: 'website_http',
    category: 'Website & HTTP',
    label: 'Disponibilidade HTTP/HTTPS & Redirecionamento',
    status: webStatus,
    weight: 18,
    earnedPoints: webPoints,
    summary: webSummary,
  });

  // 5. HTTP Security Headers & HSTS (Weight: 12)
  const hdrScore = inputs.seoWeb?.securityHeadersScore ?? 0;
  const hdrPoints = Math.round((hdrScore / 100) * 12);
  const hdrStatus: DomainHealthCheckItem['status'] =
    hdrPoints >= 9 ? 'pass' : hdrPoints >= 5 ? 'warning' : 'fail';

  checks.push({
    id: 'security_headers',
    category: 'Security',
    label: 'Headers de Segurança HTTP & HSTS',
    status: hdrStatus,
    weight: 12,
    earnedPoints: hdrPoints,
    summary: inputs.seoWeb
      ? `Pontuação de headers ${hdrScore}/100 • HSTS: ${inputs.seoWeb.hsts.enabled ? 'Ativo' : 'Ausente'}`
      : 'Sem resposta HTTP para inspecionar headers.',
  });

  if (inputs.seoWeb && hdrScore < 70) {
    issues.push({
      severity: hdrScore < 40 ? 'medium' : 'low',
      category: 'Security',
      title: 'Cabeçalhos de segurança HTTP incompletos',
      description: `Apenas ${hdrScore}% dos cabeçalhos recomendados (HSTS, CSP, X-Content-Type-Options, X-Frame-Options) estão configurados.`,
      recommendation: 'Adicione HSTS, X-Content-Type-Options: nosniff, Referrer-Policy e Content-Security-Policy.',
    });
    recommendations.add('Reforce os cabeçalhos HTTP de segurança (HSTS, CSP, X-Frame-Options).');
  }

  // 6. DNSSEC Protection (Weight: 10)
  const dnssecPoints = inputs.dnssec?.validated ? 10 : inputs.dnssec?.enabled ? 5 : 0;
  checks.push({
    id: 'dnssec',
    category: 'DNSSEC',
    label: 'Proteção Criptográfica DNSSEC',
    status: dnssecPoints === 10 ? 'pass' : dnssecPoints > 0 ? 'warning' : 'warning',
    weight: 10,
    earnedPoints: dnssecPoints,
    summary: inputs.dnssec?.statusMessage || 'Estado DNSSEC não verificado.',
  });

  if (!inputs.dnssec?.validated) {
    issues.push({
      severity: 'low',
      category: 'DNSSEC',
      title: 'DNSSEC não validado',
      description: 'Ativar DNSSEC protege contra envenenamento de cache DNS (DNS spoofing).',
      recommendation: 'Ative DNSSEC no seu provedor DNS e publique o registo DS no registrar.',
    });
  }

  // Optional domain expiration warning (non-scoring alert)
  if (inputs.whois?.expiresAt) {
    const expMs = Date.parse(inputs.whois.expiresAt);
    if (!Number.isNaN(expMs)) {
      const daysUntilExp = Math.floor((expMs - Date.now()) / 86_400_000);
      if (daysUntilExp <= 30) {
        issues.push({
          severity: daysUntilExp <= 7 ? 'critical' : 'high',
          category: 'DNS',
          title: 'Domínio próximo da data de expiração',
          description: `O registo do domínio expira em ${daysUntilExp} dia(s) (${inputs.whois.expiresAt}).`,
          recommendation: 'Renove o domínio imediatamente para evitar suspensão dos serviços.',
        });
        recommendations.add('Renove o registo do domínio antes da data de expiração.');
      }
    }
  }

  const totalScore = Math.min(
    100,
    Math.max(
      0,
      checks.reduce((sum, item) => sum + item.earnedPoints, 0)
    )
  );

  let grade: DomainHealthDashboardResult['grade'] = 'F';
  if (totalScore >= 92) grade = 'A+';
  else if (totalScore >= 82) grade = 'A';
  else if (totalScore >= 70) grade = 'B';
  else if (totalScore >= 55) grade = 'C';
  else if (totalScore >= 40) grade = 'D';

  return {
    domain: inputs.domain,
    score: totalScore,
    grade,
    checks,
    issues,
    recommendations: Array.from(recommendations),
    snapshot: {
      dnsRecordCount: inputs.dns?.records.length ?? 0,
      nameservers: inputs.dns?.records.filter((r) => r.type === 'NS').map((r) => r.value) ?? [],
      sslValid: inputs.ssl ? inputs.ssl.valid : null,
      sslDaysRemaining: inputs.ssl?.daysRemaining ?? null,
      emailScore,
      httpStatus: httpCode,
      httpResponseMs: inputs.seoWeb?.responseTimeMs ?? null,
      securityHeadersScore: hdrScore,
      dnssecEnabled: Boolean(inputs.dnssec?.enabled),
      domainExpiresAt: inputs.whois?.expiresAt ?? null,
    },
    checkedAt: new Date().toISOString(),
  };
}

export async function runDomainHealthDashboard(
  rawDomain: string,
  options: { timeoutMs?: number } = {}
): Promise<DomainHealthDashboardResult> {
  const domain = normalizeAndValidateDomain(rawDomain).replace(/^www\./i, '');
  const timeoutMs = options.timeoutMs ?? 8000;

  let sslError: string | null = null;
  let seoWebError: string | null = null;

  const [dnsRes, sslRes, emailRes, seoRes, dnssecRes, whoisRes] = await Promise.all([
    lookupDnsRecords(domain, 'ALL', { timeoutMs: Math.min(timeoutMs, 6000) }).catch(() => null),
    inspectSslCertificate(domain, { timeoutMs: Math.min(timeoutMs, 6500), includeTlsMatrix: false }).catch(
      (err: any) => {
        sslError = err?.message || 'Falha TLS';
        return null;
      }
    ),
    runEmailDiagnostics(domain, { timeoutMs: Math.min(timeoutMs, 6000) }).catch(() => null),
    runSeoAndWebsiteAudit(domain, { timeoutMs: Math.min(timeoutMs, 7000), checkBrokenLinks: false }).catch(
      (err: any) => {
        seoWebError = err?.message || 'Falha HTTP';
        return null;
      }
    ),
    checkDnssec(domain, Math.min(timeoutMs, 5000)).catch(() => null),
    lookupDomainRdapOrWhois(domain, { timeoutMs: Math.min(timeoutMs, 5500) }).catch(() => null),
  ]);

  return calculateDomainHealthScore({
    domain,
    dns: dnsRes,
    ssl: sslRes,
    sslError,
    email: emailRes,
    seoWeb: seoRes,
    seoWebError,
    dnssec: dnssecRes,
    whois: whoisRes,
  });
}
