import dns from 'dns/promises';
import type { WebsiteCheckResult, WebsiteRedirectHop } from './types';
import {
  validatePublicWebsiteUrl,
  assertSafePublicUrl,
  isBlockedIp,
} from './validators';

async function resolvePublicIpSafe(hostname: string): Promise<string | null> {
  try {
    const res = await dns.lookup(hostname);
    if (res?.address && !isBlockedIp(res.address)) {
      return res.address;
    }
  } catch {
    // ignore
  }
  return null;
}

async function probeUrlWithSafeRedirects(
  startUrl: string,
  timeoutMs: number,
  maxRedirects: number = 5
): Promise<{
  finalUrl: string;
  statusCode: number;
  statusText: string;
  responseTimeMs: number;
  redirects: WebsiteRedirectHop[];
  serverHeader: string | null;
  contentType: string | null;
}> {
  const startTime = Date.now();
  const redirects: WebsiteRedirectHop[] = [];
  let currentUrl = startUrl;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const safeTarget = await assertSafePublicUrl(currentUrl, ['https:', 'http:']);
      const res = await fetch(safeTarget.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'WEHOSTHERE-WebsiteChecker/1.0 (+https://www.wehosthere.com/tools)',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      });

      const isRedirect = res.status >= 300 && res.status < 400;
      const location = res.headers.get('location');

      if (isRedirect && location) {
        try {
          await res.body?.cancel();
        } catch {
          // ignore body cancel error
        }

        const nextUrl = new URL(location, safeTarget).toString();
        redirects.push({
          url: safeTarget.toString(),
          statusCode: res.status,
          location: nextUrl,
        });

        if (hop === maxRedirects) {
          throw new Error('Limite máximo de redirecionamentos atingido.');
        }
        currentUrl = nextUrl;
        continue;
      }

      try {
        await res.body?.cancel();
      } catch {
        // ignore body cancel error
      }

      return {
        finalUrl: safeTarget.toString(),
        statusCode: res.status,
        statusText: res.statusText || `HTTP ${res.status}`,
        responseTimeMs: Date.now() - startTime,
        redirects,
        serverHeader: res.headers.get('server'),
        contentType: res.headers.get('content-type'),
      };
    }

    throw new Error('Limite máximo de redirecionamentos atingido.');
  } finally {
    clearTimeout(timer);
  }
}

export async function checkWebsiteAccessibility(
  rawInput: string,
  options: { timeoutMs?: number } = {}
): Promise<WebsiteCheckResult> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(rawInput.trim());
  const { initialUrl, hostname } = await validatePublicWebsiteUrl(rawInput);

  const resolvedIp = await resolvePublicIpSafe(hostname);

  try {
    const probe = await probeUrlWithSafeRedirects(initialUrl, timeoutMs);
    const finalHostname = new URL(probe.finalUrl).hostname;
    const finalIp = finalHostname !== hostname ? await resolvePublicIpSafe(finalHostname) : resolvedIp;

    return {
      inputUrl: initialUrl,
      finalUrl: probe.finalUrl,
      reachable: probe.statusCode >= 100 && probe.statusCode < 500,
      statusCode: probe.statusCode,
      statusText: probe.statusText,
      responseTimeMs: probe.responseTimeMs,
      redirectCount: probe.redirects.length,
      redirects: probe.redirects,
      resolvedIp: finalIp || resolvedIp,
      serverHeader: probe.serverHeader,
      contentType: probe.contentType,
      checkedAt: new Date().toISOString(),
      error: null,
    };
  } catch (primaryErr: any) {
    // Only retry plain HTTP when user submitted a bare domain without scheme and HTTPS connection failed
    if (!hasExplicitScheme && initialUrl.startsWith('https://')) {
      const httpFallbackUrl = initialUrl.replace(/^https:\/\//i, 'http://');
      try {
        const probe = await probeUrlWithSafeRedirects(httpFallbackUrl, timeoutMs);
        return {
          inputUrl: initialUrl,
          finalUrl: probe.finalUrl,
          reachable: probe.statusCode >= 100 && probe.statusCode < 500,
          statusCode: probe.statusCode,
          statusText: probe.statusText,
          responseTimeMs: probe.responseTimeMs,
          redirectCount: probe.redirects.length,
          redirects: probe.redirects,
          resolvedIp,
          serverHeader: probe.serverHeader,
          contentType: probe.contentType,
          checkedAt: new Date().toISOString(),
          error: null,
        };
      } catch {
        // Return original HTTPS error cleanly below
      }
    }

    const msg =
      primaryErr?.name === 'AbortError'
        ? `Tempo limite excedido após ${Math.round(timeoutMs / 1000)}s.`
        : primaryErr?.message || 'O website não respondeu à solicitação HTTP.';

    return {
      inputUrl: initialUrl,
      finalUrl: initialUrl,
      reachable: false,
      statusCode: null,
      statusText: null,
      responseTimeMs: null,
      redirectCount: 0,
      redirects: [],
      resolvedIp,
      serverHeader: null,
      contentType: null,
      checkedAt: new Date().toISOString(),
      error: msg,
    };
  }
}
