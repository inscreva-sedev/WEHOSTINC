import dns from 'dns/promises';
import tls from 'tls';
import type { SslChainCert, SslCheckResult, TlsVersionSupport } from './types';
import { validatePublicSslHost, isBlockedIp } from './validators';

export function computeCertificateValidity(params: {
  authorized: boolean;
  authorizationError?: Error | string | null;
  validFrom?: string | null;
  validTo?: string | null;
  nowMs?: number;
}): {
  valid: boolean;
  expired: boolean | null;
  daysRemaining: number | null;
  validReason: string;
} {
  const now = params.nowMs ?? Date.now();
  const fromMs = params.validFrom ? Date.parse(params.validFrom) : NaN;
  const toMs = params.validTo ? Date.parse(params.validTo) : NaN;

  if (Number.isNaN(toMs)) {
    return {
      valid: false,
      expired: null,
      daysRemaining: null,
      validReason: 'Não foi possível determinar a data de expiração do certificado.',
    };
  }

  const diffMs = toMs - now;
  const daysRemaining = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const expired = diffMs <= 0;
  const notYetValid = !Number.isNaN(fromMs) && now < fromMs;

  if (expired) {
    return {
      valid: false,
      expired: true,
      daysRemaining,
      validReason: 'Certificado expirado.',
    };
  }

  if (notYetValid) {
    return {
      valid: false,
      expired: false,
      daysRemaining,
      validReason: 'Certificado ainda não entrou em vigor.',
    };
  }

  if (!params.authorized) {
    return {
      valid: false,
      expired: false,
      daysRemaining,
      validReason: params.authorizationError
        ? `Cadeia ou domínio não confiável (${String(params.authorizationError)})`
        : 'Certificado não verificado pela autoridade emissora ou nome do host incompatível.',
    };
  }

  return {
    valid: true,
    expired: false,
    daysRemaining,
    validReason: 'Certificado SSL/TLS válido e ativo.',
  };
}

function formatX509Entity(entity: any): string | null {
  if (!entity || typeof entity !== 'object') return null;
  const parts = [entity.CN, entity.O, entity.C].filter(Boolean);
  return parts.length > 0 ? parts.join(' • ') : null;
}

function parseSanList(subjectAltName?: string): string[] {
  if (!subjectAltName) return [];
  return subjectAltName
    .split(',')
    .map((entry) => entry.trim().replace(/^DNS:/i, '').replace(/^IP Address:/i, ''))
    .filter(Boolean);
}

function extractCertificateChain(peerCert: any): SslChainCert[] {
  const chain: SslChainCert[] = [];
  const seen = new Set<string>();
  let curr = peerCert;

  for (let depth = 0; depth < 8 && curr && typeof curr === 'object'; depth++) {
    const fingerprint = String(curr.fingerprint256 || curr.serialNumber || `${depth}`);
    if (seen.has(fingerprint)) break;
    seen.add(fingerprint);

    const subject = formatX509Entity(curr.subject);
    const issuer = formatX509Entity(curr.issuer);
    const selfSigned = Boolean(subject && issuer && subject === issuer);

    chain.push({
      subject,
      issuer,
      validFrom: curr.valid_from ? new Date(curr.valid_from).toISOString() : null,
      validTo: curr.valid_to ? new Date(curr.valid_to).toISOString() : null,
      serialNumber: curr.serialNumber || null,
      selfSigned,
    });

    if (!curr.issuerCertificate || curr.issuerCertificate === curr) break;
    curr = curr.issuerCertificate;
  }

  return chain;
}

async function probeTlsVersion(
  resolvedIp: string,
  hostname: string,
  port: number,
  version: TlsVersionSupport['version'],
  timeoutMs: number
): Promise<TlsVersionSupport> {
  const deprecated = version === 'TLSv1' || version === 'TLSv1.1';
  return new Promise<TlsVersionSupport>((resolve) => {
    let done = false;
    let socket: tls.TLSSocket | null = null;

    const finish = (supported: boolean) => {
      if (done) return;
      done = true;
      try {
        socket?.destroy();
      } catch {}
      resolve({ version, supported, deprecated });
    };

    try {
      socket = tls.connect({
        host: resolvedIp,
        port,
        servername: hostname,
        minVersion: version,
        maxVersion: version,
        rejectUnauthorized: false,
        timeout: timeoutMs,
      });
      socket.on('secureConnect', () => finish(true));
      socket.on('timeout', () => finish(false));
      socket.on('error', () => finish(false));
    } catch {
      finish(false);
    }
  });
}

export async function inspectSslCertificate(
  rawHost: string,
  options: { timeoutMs?: number; port?: number; includeTlsMatrix?: boolean } = {}
): Promise<SslCheckResult> {
  const hostname = await validatePublicSslHost(rawHost);
  const port = options.port ?? 443;
  const timeoutMs = options.timeoutMs ?? 8000;
  const includeTlsMatrix = options.includeTlsMatrix ?? true;

  const lookupRes = await dns.lookup(hostname, { all: true });
  const safeIpRecord = lookupRes.find((rec) => rec?.address && !isBlockedIp(rec.address));
  if (!safeIpRecord) {
    throw new Error('Endereço IP interno ou inacessível bloqueado por segurança.');
  }
  const resolvedIp = safeIpRecord.address;

  const primaryResult = await new Promise<SslCheckResult>((resolve, reject) => {
    let settled = false;
    const socket = tls.connect({
      host: resolvedIp,
      port,
      servername: hostname,
      rejectUnauthorized: false,
      timeout: timeoutMs,
    });

    const cleanup = () => {
      try {
        socket.destroy();
      } catch {
        // ignore
      }
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    socket.setTimeout(timeoutMs, () => {
      fail(`Tempo limite excedido ao ligar via TLS a ${hostname}:${port}.`);
    });

    socket.on('error', (err) => {
      fail(err?.message || `Não foi possível estabelecer ligação SSL/TLS com ${hostname}:${port}.`);
    });

    socket.on('secureConnect', () => {
      if (settled) return;
      settled = true;

      try {
        const cert = socket.getPeerCertificate(true);
        const protocol = socket.getProtocol() || null;

        if (!cert || Object.keys(cert).length === 0) {
          cleanup();
          reject(new Error(`O servidor ${hostname} não apresentou nenhum certificado SSL/TLS.`));
          return;
        }

        const validFromIso = cert.valid_from ? new Date(cert.valid_from).toISOString() : null;
        const validToIso = cert.valid_to ? new Date(cert.valid_to).toISOString() : null;

        const identityCheckError = tls.checkServerIdentity(hostname, cert as any);
        const authorized = socket.authorized && !identityCheckError;
        const authErr = socket.authorizationError || identityCheckError?.message || null;

        const validity = computeCertificateValidity({
          authorized,
          authorizationError: authErr,
          validFrom: validFromIso,
          validTo: validToIso,
        });

        const protectedDomains = Array.from(
          new Set([
            ...parseSanList(cert.subjectaltname),
            ...(cert.subject?.CN ? [String(cert.subject.CN)] : []),
          ])
        );

        const chain = extractCertificateChain(cert);
        const chainValid = socket.authorized && chain.length > 0;

        const result: SslCheckResult = {
          hostname,
          port,
          resolvedIp,
          valid: validity.valid,
          validReason: validity.validReason,
          issuer: formatX509Entity(cert.issuer),
          issuerOrg: cert.issuer?.O ? String(cert.issuer.O) : cert.issuer?.CN ? String(cert.issuer.CN) : null,
          subject: formatX509Entity(cert.subject),
          validFrom: validFromIso,
          validTo: validToIso,
          daysRemaining: validity.daysRemaining,
          expired: validity.expired,
          protectedDomains,
          serialNumber: cert.serialNumber || null,
          fingerprint256: cert.fingerprint256 || null,
          protocol,
          chainValid,
          chain,
          checkedAt: new Date().toISOString(),
        };

        cleanup();
        resolve(result);
      } catch (err: any) {
        cleanup();
        reject(new Error(err?.message || 'Erro ao analisar certificado SSL/TLS.'));
      }
    });
  });

  if (includeTlsMatrix) {
    const versions: Array<TlsVersionSupport['version']> = ['TLSv1.3', 'TLSv1.2', 'TLSv1.1', 'TLSv1'];
    primaryResult.supportedTlsVersions = await Promise.all(
      versions.map((ver) => probeTlsVersion(resolvedIp, hostname, port, ver, Math.min(timeoutMs, 2600)))
    );
  }

  return primaryResult;
}
