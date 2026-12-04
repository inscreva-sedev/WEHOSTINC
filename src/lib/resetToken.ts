import crypto from 'crypto';

function getResetSecret(): string {
  const secret =
    process.env.RESET_TOKEN_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    process.env.JWT_SECRET ||
    process.env.SESSION_SECRET;

  if (secret && secret.trim().length > 0) {
    return secret.trim();
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('[ResetToken] Segredo HMAC não configurado em produção.');
  }

  if (!(globalThis as any).__wehostDevResetSecret) {
    (globalThis as any).__wehostDevResetSecret = crypto.randomBytes(32).toString('hex');
  }
  return (globalThis as any).__wehostDevResetSecret;
}

function timingSafeHexEqual(expectedHex: string, providedHex: string): boolean {
  if (!expectedHex || !providedHex || expectedHex.length !== providedHex.length) {
    return false;
  }
  if (!/^[0-9a-f]+$/i.test(expectedHex) || !/^[0-9a-f]+$/i.test(providedHex)) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(providedHex, 'hex'));
}

export interface IssuedPasswordResetToken {
  token: string;
  jti: string;
  iat: number;
  expiresAt: number;
}

export interface VerifiedPasswordResetToken {
  valid: boolean;
  email?: string;
  jti?: string;
  iat?: number;
  error?: string;
}

/**
 * Gera um token de redefinição de senha assinado com HMAC e identificador único (jti)
 * para suportar invalidação atómica após uso único no MongoDB.
 */
export function createPasswordResetToken(email: string): IssuedPasswordResetToken {
  const normalizedEmail = email.trim().toLowerCase();
  const jti = crypto.randomBytes(16).toString('hex');
  const iat = Date.now();
  const expiresAt = iat + 60 * 60 * 1000; // 1 hora de validade
  const payload = `${normalizedEmail}:${jti}:${iat}:${expiresAt}`;
  const sig = crypto.createHmac('sha256', getResetSecret()).update(payload).digest('hex');
  const tokenData = JSON.stringify({ email: normalizedEmail, jti, iat, expiresAt, sig });
  return {
    token: Buffer.from(tokenData).toString('base64url'),
    jti,
    iat,
    expiresAt,
  };
}

/**
 * Wrapper de compatibilidade que devolve apenas a string do token assinado.
 */
export function generatePasswordResetToken(email: string): string {
  return createPasswordResetToken(email).token;
}

/**
 * Valida a integridade, assinatura, identificador e expiração de um token de redefinição de senha.
 */
export function verifyPasswordResetToken(token: string): VerifiedPasswordResetToken {
  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'Token não fornecido ou ausente.' };
  }

  try {
    const jsonStr = Buffer.from(token, 'base64url').toString('utf8');
    const parsed = JSON.parse(jsonStr);

    if (
      !parsed.email ||
      typeof parsed.email !== 'string' ||
      !parsed.jti ||
      typeof parsed.jti !== 'string' ||
      typeof parsed.iat !== 'number' ||
      typeof parsed.expiresAt !== 'number' ||
      !parsed.sig ||
      typeof parsed.sig !== 'string'
    ) {
      return { valid: false, error: 'Formato do token inválido.' };
    }

    if (Date.now() > parsed.expiresAt) {
      return { valid: false, error: 'O link de recuperação expirou. Por favor, solicite um novo link.' };
    }

    const payload = `${parsed.email}:${parsed.jti}:${parsed.iat}:${parsed.expiresAt}`;
    const expectedSig = crypto.createHmac('sha256', getResetSecret()).update(payload).digest('hex');

    if (!timingSafeHexEqual(expectedSig, parsed.sig)) {
      return { valid: false, error: 'Token de recuperação inválido ou violado.' };
    }

    return {
      valid: true,
      email: parsed.email,
      jti: parsed.jti,
      iat: parsed.iat,
    };
  } catch {
    return { valid: false, error: 'Token de recuperação inválido ou corrompido.' };
  }
}
