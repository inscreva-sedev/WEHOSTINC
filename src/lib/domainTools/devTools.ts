/**
 * Zero-dependency Developer Utilities (works cleanly both in browser UI and Node tests).
 */

export function urlEncodeText(input: string): string {
  return encodeURIComponent(input);
}

export function urlDecodeText(input: string): string {
  return decodeURIComponent(input);
}

export function base64EncodeUtf8(input: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(input, 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

export function base64DecodeUtf8(input: string): string {
  const clean = input.trim();
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(clean, 'base64').toString('utf8');
  }
  const binary = atob(clean);
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function formatJsonText(input: string, indent = 2): { valid: boolean; formatted: string; error?: string } {
  try {
    const parsed = JSON.parse(input);
    return { valid: true, formatted: JSON.stringify(parsed, null, indent) };
  } catch (err: any) {
    return { valid: false, formatted: '', error: err?.message || 'JSON inválido.' };
  }
}

export function decodeJwtToken(token: string): {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signature: string;
  expired: boolean | null;
  expiresAt: string | null;
} {
  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('JWT inválido: formato esperado header.payload.signature.');
  }

  const decodePart = (b64Url: string) => {
    const normalized = b64Url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
    return JSON.parse(base64DecodeUtf8(padded));
  };

  const header = decodePart(parts[0]);
  const payload = decodePart(parts[1]);
  const expSec = typeof payload.exp === 'number' ? payload.exp : null;
  const expiresAt = expSec ? new Date(expSec * 1000).toISOString() : null;
  const expired = expSec ? Date.now() > expSec * 1000 : null;

  return { header, payload, signature: parts[2], expired, expiresAt };
}

export function generateUuidV4(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function convertUnixTimestamp(value: string | number): {
  seconds: number;
  milliseconds: number;
  iso: string;
  localPt: string;
} {
  const num = Number(String(value).trim());
  if (!Number.isFinite(num)) {
    const parsedMs = Date.parse(String(value).trim());
    if (Number.isNaN(parsedMs)) {
      throw new Error('Timestamp ou data inválida.');
    }
    return {
      seconds: Math.floor(parsedMs / 1000),
      milliseconds: parsedMs,
      iso: new Date(parsedMs).toISOString(),
      localPt: new Date(parsedMs).toLocaleString('pt-MZ'),
    };
  }
  const ms = Math.abs(num) < 1e12 ? Math.round(num * 1000) : Math.round(num);
  return {
    seconds: Math.floor(ms / 1000),
    milliseconds: ms,
    iso: new Date(ms).toISOString(),
    localPt: new Date(ms).toLocaleString('pt-MZ'),
  };
}

/**
 * Pure TypeScript RFC 1321 MD5 implementation (safe in client browser without WebCrypto MD5 support).
 */
export function computeMd5Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const words: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    words[i >> 2] = (words[i >> 2] || 0) | (bytes[i] << ((i % 4) * 8));
  }
  const bitLen = bytes.length * 8;
  words[bytes.length >> 2] = (words[bytes.length >> 2] || 0) | (0x80 << ((bytes.length % 4) * 8));
  const totalWords = (((bytes.length + 8) >> 6) + 1) * 16;
  while (words.length < totalWords) words.push(0);
  words[totalWords - 2] = bitLen >>> 0;
  words[totalWords - 1] = Math.floor(bitLen / 0x100000000);

  const S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const rotl = (x: number, c: number) => ((x << c) | (x >>> (32 - c))) >>> 0;

  for (let i = 0; i < totalWords; i += 16) {
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let j = 0; j < 64; j++) {
      let f = 0;
      let g = 0;
      if (j < 16) {
        f = (B & C) | (~B & D);
        g = j;
      } else if (j < 32) {
        f = (D & B) | (~D & C);
        g = (5 * j + 1) % 16;
      } else if (j < 48) {
        f = B ^ C ^ D;
        g = (3 * j + 5) % 16;
      } else {
        f = C ^ (B | ~D);
        g = (7 * j) % 16;
      }
      f = (f + A + K[j] + (words[i + g] || 0)) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + rotl(f, S[j])) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const toHexLE = (n: number) =>
    [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

  return toHexLE(a0) + toHexLE(b0) + toHexLE(c0) + toHexLE(d0);
}

export async function computeSha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function testRegexPattern(
  pattern: string,
  flags: string,
  sampleText: string
): { valid: boolean; matches: Array<{ match: string; index: number; groups: string[] }>; error?: string } {
  if (pattern.length > 300 || sampleText.length > 20_000) {
    return { valid: false, matches: [], error: 'Expressão ou texto excede o tamanho máximo permitido.' };
  }
  try {
    const cleanFlags = flags.includes('g') ? flags : `${flags}g`;
    const re = new RegExp(pattern, cleanFlags);
    const matches: Array<{ match: string; index: number; groups: string[] }> = [];
    let m: RegExpExecArray | null;
    let guard = 0;
    while ((m = re.exec(sampleText)) !== null && guard < 100) {
      matches.push({ match: m[0], index: m.index, groups: m.slice(1) });
      if (m[0] === '') re.lastIndex++;
      guard++;
    }
    return { valid: true, matches };
  } catch (err: any) {
    return { valid: false, matches: [], error: err?.message || 'Regex inválida.' };
  }
}
