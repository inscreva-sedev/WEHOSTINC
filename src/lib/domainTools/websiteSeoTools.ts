import type { SecurityHeaderAssessment, SeoAndWebsiteAuditResult } from './types';
import { assertSafePublicUrl, normalizeAndValidateDomain } from './validators';

function decodeBasicEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaMap(html: string, attrKey: 'name' | 'property'): Record<string, string> {
  const result: Record<string, string> = {};
  const tagRegex = /<meta\b[^>]*>/gi;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(html)) !== null) {
    const tag = match[0];
    const keyMatch = tag.match(new RegExp(`${attrKey}\\s*=\\s*["']([^"']+)["']`, 'i'));
    const contentMatch = tag.match(/content\s*=\s*["']([^"']*)["']/i);
    if (keyMatch?.[1] && contentMatch?.[1]) {
      result[keyMatch[1].toLowerCase()] = decodeBasicEntities(contentMatch[1]);
    }
  }
  return result;
}

export function detectTechnologies(html: string, headers: Headers): string[] {
  const techs = new Set<string>();
  const lowerHtml = html.toLowerCase();
  const server = (headers.get('server') || '').toLowerCase();
  const poweredBy = (headers.get('x-powered-by') || '').toLowerCase();

  if (server.includes('cloudflare') || headers.has('cf-ray')) techs.add('Cloudflare');
  if (server.includes('nginx')) techs.add('Nginx');
  if (server.includes('apache')) techs.add('Apache');
  if (server.includes('litespeed')) techs.add('LiteSpeed');
  if (headers.has('x-vercel-id') || server.includes('vercel')) techs.add('Vercel');
  if (poweredBy.includes('next.js') || lowerHtml.includes('/_next/static/')) techs.add('Next.js');
  if (poweredBy.includes('php')) techs.add('PHP');
  if (lowerHtml.includes('wp-content/') || lowerHtml.includes('wp-includes/')) techs.add('WordPress');
  if (lowerHtml.includes('cdn.shopify.com')) techs.add('Shopify');
  if (lowerHtml.includes('googletagmanager.com/gtm.js')) techs.add('Google Tag Manager');
  if (lowerHtml.includes('googletagmanager.com/gtag/js') || lowerHtml.includes('google-analytics.com')) {
    techs.add('Google Analytics');
  }
  if (lowerHtml.includes('connect.facebook.net')) techs.add('Meta Pixel');
  if (lowerHtml.includes('__next_data__') || lowerHtml.includes('react')) techs.add('React');
  if (lowerHtml.includes('tailwindcss') || /class="[^"]*\b(flex|grid|bg-|text-|px-|py-)/.test(lowerHtml)) {
    techs.add('Tailwind CSS');
  }

  return Array.from(techs);
}

export function analyzeSecurityHeaders(headers: Headers): {
  score: number;
  hsts: SeoAndWebsiteAuditResult['hsts'];
  assessments: SecurityHeaderAssessment[];
} {
  const hstsRaw = headers.get('strict-transport-security');
  const maxAgeMatch = hstsRaw?.match(/max-age\s*=\s*(\d+)/i);
  const hstsMaxAge = maxAgeMatch ? Number(maxAgeMatch[1]) : null;
  const hstsEnabled = Boolean(hstsRaw && hstsMaxAge && hstsMaxAge > 0);
  const includeSubDomains = Boolean(hstsRaw && /includeSubDomains/i.test(hstsRaw));
  const preload = Boolean(hstsRaw && /preload/i.test(hstsRaw));

  const assessments: SecurityHeaderAssessment[] = [
    {
      header: 'Strict-Transport-Security (HSTS)',
      present: Boolean(hstsRaw),
      value: hstsRaw,
      severity: hstsEnabled && (hstsMaxAge ?? 0) >= 15552000 ? 'good' : hstsRaw ? 'warning' : 'missing',
      recommendation: hstsRaw
        ? 'Manter max-age >= 31536000 com includeSubDomains.'
        : 'Ative Strict-Transport-Security para forçar HTTPS nos navegadores.',
    },
    {
      header: 'Content-Security-Policy (CSP)',
      present: headers.has('content-security-policy'),
      value: headers.get('content-security-policy'),
      severity: headers.has('content-security-policy') ? 'good' : 'missing',
      recommendation: 'Defina Content-Security-Policy para mitigar ataques XSS.',
    },
    {
      header: 'X-Frame-Options',
      present: headers.has('x-frame-options'),
      value: headers.get('x-frame-options'),
      severity: headers.has('x-frame-options') ? 'good' : 'warning',
      recommendation: 'Use SAMEORIGIN ou DENY para prevenir clickjacking.',
    },
    {
      header: 'X-Content-Type-Options',
      present: headers.has('x-content-type-options'),
      value: headers.get('x-content-type-options'),
      severity: headers.get('x-content-type-options')?.toLowerCase() === 'nosniff' ? 'good' : 'missing',
      recommendation: 'Configure X-Content-Type-Options: nosniff.',
    },
    {
      header: 'Referrer-Policy',
      present: headers.has('referrer-policy'),
      value: headers.get('referrer-policy'),
      severity: headers.has('referrer-policy') ? 'good' : 'warning',
      recommendation: 'Adicione strict-origin-when-cross-origin.',
    },
    {
      header: 'Permissions-Policy',
      present: headers.has('permissions-policy'),
      value: headers.get('permissions-policy'),
      severity: headers.has('permissions-policy') ? 'good' : 'warning',
      recommendation: 'Restrinja permissões sensíveis do navegador via Permissions-Policy.',
    },
  ];

  const goodCount = assessments.filter((a) => a.severity === 'good').length;
  const warnCount = assessments.filter((a) => a.severity === 'warning' && a.present).length;
  const score = Math.min(100, Math.round(((goodCount * 1 + warnCount * 0.5) / assessments.length) * 100));

  return {
    score,
    hsts: {
      enabled: hstsEnabled,
      maxAge: hstsMaxAge,
      includeSubDomains,
      preload,
      raw: hstsRaw,
    },
    assessments,
  };
}

async function safeFetchPage(url: string, timeoutMs: number, maxRedirects = 4): Promise<{
  finalUrl: string;
  response: Response;
  responseTimeMs: number;
}> {
  let current = url;
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const safe = await assertSafePublicUrl(current, ['https:', 'http:']);
      const res = await fetch(safe.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'WEHOSTHERE-SeoAudit/1.0 (+https://www.wehosthere.com/tools)',
          Accept: 'text/html,application/xml,text/plain,*/*;q=0.8',
        },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        try {
          await res.body?.cancel();
        } catch {}
        current = new URL(res.headers.get('location')!, safe).toString();
        continue;
      }
      return {
        finalUrl: safe.toString(),
        response: res,
        responseTimeMs: Date.now() - startedAt,
      };
    }
    throw new Error('Redirecionamentos excessivos.');
  } finally {
    clearTimeout(timer);
  }
}

export async function runSeoAndWebsiteAudit(
  rawDomainOrUrl: string,
  options: { timeoutMs?: number; checkBrokenLinks?: boolean } = {}
): Promise<SeoAndWebsiteAuditResult> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const trimmed = rawDomainOrUrl.trim();
  const targetDomain = normalizeAndValidateDomain(trimmed);
  const startUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${targetDomain}`;

  let finalUrl = startUrl;
  let statusCode: number | null = null;
  let responseTimeMs: number | null = null;
  let httpsSupported = false;
  let html = '';
  let headers = new Headers();

  try {
    const pageFetch = await safeFetchPage(startUrl, timeoutMs);
    finalUrl = pageFetch.finalUrl;
    statusCode = pageFetch.response.status;
    responseTimeMs = pageFetch.responseTimeMs;
    headers = pageFetch.response.headers;
    httpsSupported = finalUrl.startsWith('https://') && statusCode < 500;
    const rawHtml = await pageFetch.response.text();
    html = rawHtml.slice(0, 350_000);
  } catch (err: any) {
    throw new Error(err?.message || `Não foi possível analisar ${targetDomain}.`);
  }

  // Check HTTP -> HTTPS redirect compatibility (non-blocking)
  let httpRedirectsToHttps: boolean | null = null;
  try {
    const httpProbe = await safeFetchPage(`http://${targetDomain}`, 3500, 1);
    httpRedirectsToHttps = httpProbe.finalUrl.startsWith('https://');
    try {
      await httpProbe.response.body?.cancel();
    } catch {}
  } catch {
    httpRedirectsToHttps = null;
  }

  const sec = analyzeSecurityHeaders(headers);
  const origin = new URL(finalUrl).origin;

  // Fetch robots.txt & sitemap.xml in parallel
  const robotsUrl = `${origin}/robots.txt`;
  let robotsTxt: SeoAndWebsiteAuditResult['robotsTxt'] = {
    found: false,
    url: robotsUrl,
    statusCode: null,
    sitemaps: [],
    disallowCount: 0,
    preview: null,
  };

  try {
    const rFetch = await safeFetchPage(robotsUrl, 4000, 2);
    const rText = rFetch.response.ok ? await rFetch.response.text() : '';
    const sitemaps = Array.from(rText.matchAll(/^\s*Sitemap:\s*(.+)$/gim)).map((m) => m[1].trim());
    const disallowCount = (rText.match(/^\s*Disallow:/gim) || []).length;
    robotsTxt = {
      found: rFetch.response.ok && rText.trim().length > 0,
      url: rFetch.finalUrl,
      statusCode: rFetch.response.status,
      sitemaps,
      disallowCount,
      preview: rText ? rText.slice(0, 900) : null,
    };
  } catch {
    // keep defaults
  }

  const candidateSitemapUrl = robotsTxt.sitemaps[0] || `${origin}/sitemap.xml`;
  let sitemapXml: SeoAndWebsiteAuditResult['sitemapXml'] = {
    found: false,
    url: candidateSitemapUrl,
    statusCode: null,
    urlCount: 0,
    sitemapIndexCount: 0,
  };

  try {
    const sFetch = await safeFetchPage(candidateSitemapUrl, 4500, 2);
    const sText = sFetch.response.ok ? await sFetch.response.text() : '';
    const isXml = /<(urlset|sitemapindex)\b/i.test(sText);
    sitemapXml = {
      found: sFetch.response.ok && isXml,
      url: sFetch.finalUrl,
      statusCode: sFetch.response.status,
      urlCount: (sText.match(/<url\b/gi) || []).length,
      sitemapIndexCount: (sText.match(/<sitemap\b/gi) || []).length,
    };
  } catch {
    // keep defaults
  }

  // Parse HTML SEO metadata cleanly
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1] ? decodeBasicEntities(titleMatch[1]) : null;

  const metaByName = extractMetaMap(html, 'name');
  const metaByProperty = extractMetaMap(html, 'property');
  const metaDescription = metaByName['description'] || metaByProperty['og:description'] || null;
  const metaRobots = metaByName['robots'] || null;

  const canonicalMatch =
    html.match(/<link\b[^>]*rel\s*=\s*["']canonical["'][^>]*href\s*=\s*["']([^"']+)["']/i) ||
    html.match(/<link\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*rel\s*=\s*["']canonical["']/i);
  const canonicalUrl = canonicalMatch?.[1] ? canonicalMatch[1].trim() : null;

  const faviconMatch =
    html.match(/<link\b[^>]*rel\s*=\s*["'][^"']*icon[^"']*["'][^>]*href\s*=\s*["']([^"']+)["']/i) ||
    html.match(/<link\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*rel\s*=\s*["'][^"']*icon[^"']*["']/i);
  const faviconUrl = faviconMatch?.[1]
    ? (() => {
        try {
          return new URL(faviconMatch[1], finalUrl).toString();
        } catch {
          return faviconMatch[1];
        }
      })()
    : null;

  const h1Matches = Array.from(html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi));
  const h1Preview = h1Matches[0]?.[1] ? decodeBasicEntities(h1Matches[0][1].replace(/<[^>]+>/g, '')) : null;

  const openGraphTags: Record<string, string> = {};
  Object.entries(metaByProperty).forEach(([k, v]) => {
    if (k.startsWith('og:')) openGraphTags[k] = v;
  });

  const twitterTags: Record<string, string> = {};
  Object.entries(metaByName).forEach(([k, v]) => {
    if (k.startsWith('twitter:')) twitterTags[k] = v;
  });

  const technologies = detectTechnologies(html, headers);

  // Sample up to 8 links (SSRF-safe) for broken links detection when requested
  const brokenLinks: SeoAndWebsiteAuditResult['seo']['brokenLinks'] = [];
  let linksSampled = 0;

  if (options.checkBrokenLinks !== false) {
    const rawHrefs = Array.from(html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["']/gi))
      .map((m) => m[1].trim())
      .filter((h) => h && !h.startsWith('mailto:') && !h.startsWith('tel:') && !h.startsWith('javascript:'));

    const uniqueAbsolute = Array.from(
      new Set(
        rawHrefs
          .map((href) => {
            try {
              const abs = new URL(href, finalUrl);
              return abs.protocol === 'http:' || abs.protocol === 'https:' ? abs.toString() : null;
            } catch {
              return null;
            }
          })
          .filter((u): u is string => Boolean(u))
      )
    ).slice(0, 8);

    linksSampled = uniqueAbsolute.length;
    await Promise.all(
      uniqueAbsolute.map(async (linkUrl) => {
        try {
          const safe = await assertSafePublicUrl(linkUrl, ['https:', 'http:']);
          const r = await fetch(safe.toString(), {
            method: 'HEAD',
            redirect: 'manual',
            signal: AbortSignal.timeout(3000),
          });
          if (r.status >= 400 && r.status !== 405 && r.status !== 403) {
            brokenLinks.push({ url: linkUrl, statusCode: r.status, reason: `HTTP ${r.status}` });
          }
        } catch (linkErr: any) {
          if (!String(linkErr?.message || '').includes('não permitido')) {
            brokenLinks.push({ url: linkUrl, statusCode: null, reason: 'Timeout / Erro de rede' });
          }
        }
      })
    );
  }

  // Transparent SEO Audit Score (0 - 100)
  const issues: SeoAndWebsiteAuditResult['seo']['issues'] = [];
  let seoScore = 0;

  if (title) {
    seoScore += title.length >= 20 && title.length <= 65 ? 20 : 12;
    if (title.length < 20 || title.length > 65) {
      issues.push({ severity: 'medium', message: `Comprimento do <title> (${title.length} chars) fora do intervalo ideal (20-65).` });
    }
  } else {
    issues.push({ severity: 'high', message: 'Tag <title> em falta na página inicial.' });
  }

  if (metaDescription) {
    seoScore += metaDescription.length >= 50 && metaDescription.length <= 165 ? 20 : 12;
    if (metaDescription.length < 50 || metaDescription.length > 165) {
      issues.push({ severity: 'low', message: `Meta description com ${metaDescription.length} chars (ideal: 50-165).` });
    }
  } else {
    issues.push({ severity: 'high', message: 'Meta description ausente.' });
  }

  if (h1Matches.length === 1) {
    seoScore += 15;
  } else if (h1Matches.length > 1) {
    seoScore += 8;
    issues.push({ severity: 'low', message: `Foram encontrados ${h1Matches.length} headings <h1> (recomendado: 1 único <h1>).` });
  } else {
    issues.push({ severity: 'medium', message: 'Nenhum heading <h1> detetado na página.' });
  }

  if (canonicalUrl) {
    seoScore += 15;
  } else {
    issues.push({ severity: 'medium', message: 'Link rel="canonical" ausente.' });
  }

  if (robotsTxt.found) {
    seoScore += 10;
  } else {
    issues.push({ severity: 'low', message: 'Ficheiro robots.txt não encontrado.' });
  }

  if (sitemapXml.found) {
    seoScore += 10;
  } else {
    issues.push({ severity: 'low', message: 'Sitemap XML válido não detetado.' });
  }

  if (faviconUrl && Object.keys(openGraphTags).length > 0) {
    seoScore += 10;
  } else {
    if (!faviconUrl) issues.push({ severity: 'low', message: 'Favicon não declarado no HTML.' });
    if (Object.keys(openGraphTags).length === 0) {
      issues.push({ severity: 'low', message: 'Tags OpenGraph (og:title / og:description) ausentes.' });
    }
  }

  if (brokenLinks.length > 0) {
    seoScore = Math.max(0, seoScore - brokenLinks.length * 5);
    issues.push({
      severity: 'medium',
      message: `${brokenLinks.length} ligação(ões) quebrada(s) detetada(s) na amostragem inicial.`,
    });
  }

  return {
    domain: targetDomain,
    finalUrl,
    httpStatusCode: statusCode,
    responseTimeMs,
    httpsSupported,
    httpRedirectsToHttps,
    securityHeadersScore: sec.score,
    hsts: sec.hsts,
    securityHeaders: sec.assessments,
    robotsTxt,
    sitemapXml,
    seo: {
      score: Math.min(100, seoScore),
      title,
      titleLength: title?.length ?? 0,
      metaDescription,
      metaDescriptionLength: metaDescription?.length ?? 0,
      canonicalUrl,
      faviconUrl,
      h1Count: h1Matches.length,
      h1Preview,
      metaRobots,
      openGraphTags,
      twitterTags,
      technologies,
      linksSampled,
      brokenLinks,
      issues,
    },
    checkedAt: new Date().toISOString(),
  };
}
