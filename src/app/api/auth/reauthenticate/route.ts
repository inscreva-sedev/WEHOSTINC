import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { sendEmail } from '@/lib/sendgrid';
import { createPasswordResetToken } from '@/lib/resetToken';
import { generateNumericCode, timingSafeCompare } from '@/lib/serverAuth';
import { rateLimit, getClientIp } from '@/lib/rateLimiter';
import { connectDB } from '@/lib/mongodb';
import UserModel from '@/lib/models/User';

const MAX_OTP_ATTEMPTS = 5;

// Controlo em memória por jti do desafio para bloquear brute-force e replay
const failedOtpAttempts = new Map<string, { count: number; expiresAt: number }>();
const consumedOtpChallenges = new Map<string, number>();

function pruneOtpState(now: number) {
  if (failedOtpAttempts.size > 500) {
    failedOtpAttempts.forEach((v, k) => {
      if (now > v.expiresAt) failedOtpAttempts.delete(k);
    });
  }
  if (consumedOtpChallenges.size > 500) {
    consumedOtpChallenges.forEach((exp, k) => {
      if (now > exp) consumedOtpChallenges.delete(k);
    });
  }
}

function getReauthSecret(): string {
  const secret =
    process.env.REAUTH_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    process.env.JWT_SECRET ||
    process.env.SESSION_SECRET;

  if (secret && secret.trim().length > 0) {
    return secret.trim();
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('[Reauthentication] Segredo HMAC não configurado em produção.');
  }

  if (!(globalThis as any).__wehostDevReauthSecret) {
    (globalThis as any).__wehostDevReauthSecret = crypto.randomBytes(32).toString('hex');
  }
  return (globalThis as any).__wehostDevReauthSecret;
}

// Função para gerar a assinatura HMAC criptográfica do código
function generateHmacSignature(email: string, jti: string, expiresAt: number, code: string): string {
  const payload = `${email.trim().toLowerCase()}:${jti}:${expiresAt}:${code.trim()}`;
  return crypto.createHmac('sha256', getReauthSecret()).update(payload).digest('hex');
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, email, code, token, purpose } = body;
    const isPasswordResetFlow = purpose === 'password_reset';
    const clientIp = getClientIp(req);

    if (!email || typeof email !== 'string') {
      return NextResponse.json(
        { success: false, error: 'O endereço de e-mail é obrigatório.' },
        { status: 400 }
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return NextResponse.json(
        { success: false, error: 'Introduza um endereço de e-mail válido.' },
        { status: 400 }
      );
    }

    // ==========================================
    // AÇÃO 1: ENVIAR CÓDIGO DE REAUTENTICAÇÃO
    // ==========================================
    if (action === 'send') {
      const ipLimit = rateLimit(`reauth_send_ip:${clientIp}`, 10, 5 * 60 * 1000);
      const emailLimit = rateLimit(`reauth_send_email:${normalizedEmail}`, 5, 5 * 60 * 1000);
      if (!ipLimit.success || !emailLimit.success) {
        return NextResponse.json(
          { success: false, error: 'Demasiados pedidos de código. Aguarde alguns minutos.' },
          { status: 429 }
        );
      }

      if (isPasswordResetFlow) {
        await connectDB();
        const existingUser = await UserModel.findOne({
          email: { $regex: new RegExp(`^${normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
        })
          .select('status')
          .lean() as any;

        if (!existingUser || existingUser.status === 'suspended') {
          // Resposta uniforme sem enviar e-mail para evitar spam ou enumeração de contas
          const res = NextResponse.json({
            success: true,
            message: 'Se o endereço estiver registado, enviámos um código de verificação.',
          });
          res.cookies.delete('wehost_reauth_token');
          return res;
        }
      }

      // Gerar código criptograficamente aleatório de 6 dígitos numéricos
      const generatedCode = generateNumericCode(6);
      const jti = crypto.randomBytes(12).toString('hex');
      const expiresAt = Date.now() + 10 * 60 * 1000; // Válido por 10 minutos

      // Assinar criptograficamente com HMAC para garantir persistência stateless
      const sig = generateHmacSignature(normalizedEmail, jti, expiresAt, generatedCode);
      const tokenPayload = JSON.stringify({ email: normalizedEmail, jti, expiresAt, sig });
      const signedToken = Buffer.from(tokenPayload).toString('base64');

      if (process.env.NODE_ENV === 'development') {
        console.log(`[Reauthentication] Código gerado para ${normalizedEmail}`);
      }

      // Envio de E-mail formatado profissional
      const emailHtml = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 540px; margin: 0 auto; padding: 32px 24px; background: #0a0a0a; color: #ffffff; border-radius: 16px; border: 1px solid #262626;">
          <div style="margin-bottom: 24px;">
            <span style="display: inline-block; padding: 4px 10px; background: #171717; border: 1px solid #333333; border-radius: 8px; font-size: 11px; font-weight: bold; letter-spacing: 1px; color: #a3a3a3; text-transform: uppercase;">Segurança WEHOSTHERE</span>
          </div>
          <h2 style="font-size: 22px; font-weight: 700; color: #ffffff; margin: 0 0 12px 0;">Código de Verificação</h2>
          <p style="font-size: 14px; line-height: 1.6; color: #a3a3a3; margin: 0 0 24px 0;">
            Recebemos uma solicitação de verificação de segurança para autenticar o acesso à sua conta. Insira o código de 6 dígitos abaixo para continuar:
          </p>
          <div style="text-align: center; margin: 28px 0; padding: 20px; background: #000000; border: 1px dashed #383838; border-radius: 12px;">
            <span style="font-family: 'SF Mono', Monaco, Consolas, monospace; font-size: 38px; font-weight: 800; letter-spacing: 10px; color: #ffffff;">
              ${generatedCode}
            </span>
          </div>
          <p style="font-size: 12px; color: #737373; margin: 0 0 16px 0;">
            Este código é válido por <strong>10 minutos</strong>. Se não solicitou esta confirmação, ignore este e-mail. Nenhuma ação será autorizada sem este código.
          </p>
          <hr style="border: none; border-top: 1px solid #1f1f1f; margin: 24px 0;" />
          <p style="font-size: 11px; color: #525252; margin: 0;">
            WEHOSTHERE Platform Security · Protegido por encriptação ponta a ponta.
          </p>
        </div>
      `;

      const emailResult = await sendEmail({
        to: normalizedEmail,
        subject: `${generatedCode} é o seu código de verificação WEHOSTHERE`,
        html: emailHtml,
        text: `O seu código de verificação WEHOSTHERE é: ${generatedCode}. Válido por 10 minutos.`
      });

      if (!emailResult.success) {
        console.error('[Reauthentication] Falha ao despachar e-mail via Resend:', emailResult.error);
        return NextResponse.json(
          { success: false, error: 'Não foi possível enviar o código para o seu e-mail. Tente novamente em instantes.' },
          { status: 502 }
        );
      }

      const response = NextResponse.json({
        success: true,
        message: 'Código de verificação enviado com sucesso.',
        token: signedToken,
        devCode: process.env.NODE_ENV !== 'production' ? generatedCode : undefined
      });

      // Configura cookie HTTP-only como redundância segura
      response.cookies.set('wehost_reauth_token', signedToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 10 * 60, // 10 minutos
        path: '/'
      });

      return response;
    }

    // ==========================================
    // AÇÃO 2: VALIDAR CÓDIGO DE 6 DÍGITOS
    // ==========================================
    if (action === 'verify') {
      const ipLimit = rateLimit(`reauth_verify_ip:${clientIp}`, 20, 5 * 60 * 1000);
      const emailLimit = rateLimit(`reauth_verify_email:${normalizedEmail}`, 10, 5 * 60 * 1000);
      if (!ipLimit.success || !emailLimit.success) {
        return NextResponse.json(
          { success: false, error: 'Demasiadas tentativas de verificação. Aguarde alguns minutos.' },
          { status: 429 }
        );
      }

      if (!code || typeof code !== 'string') {
        return NextResponse.json(
          { success: false, error: 'O código de 6 dígitos é obrigatório.' },
          { status: 400 }
        );
      }

      const cleanCode = code.trim().replace(/\D/g, '');
      if (cleanCode.length !== 6) {
        return NextResponse.json(
          { success: false, error: 'O código deve conter exatamente 6 dígitos.' },
          { status: 400 }
        );
      }

      // Recupera o token assinado (via payload ou via cookie)
      const cookieToken = req.cookies.get('wehost_reauth_token')?.value;
      const rawToken = cookieToken || token;

      if (!rawToken) {
        return NextResponse.json(
          { success: false, error: 'Nenhum código ativo encontrado para este e-mail. Solicite um novo código.' },
          { status: 400 }
        );
      }

      let parsedToken: { email: string; jti?: string; expiresAt: number; sig: string };
      try {
        const decoded = Buffer.from(rawToken, 'base64').toString('utf8');
        parsedToken = JSON.parse(decoded);
      } catch {
        return NextResponse.json(
          { success: false, error: 'Token de verificação inválido. Solicite um novo código.' },
          { status: 400 }
        );
      }

      // Validação de estrutura, e-mail e expiração
      if (!parsedToken.jti || typeof parsedToken.jti !== 'string') {
        return NextResponse.json(
          { success: false, error: 'Token de verificação inválido. Solicite um novo código.' },
          { status: 400 }
        );
      }

      if (parsedToken.email !== normalizedEmail) {
        return NextResponse.json(
          { success: false, error: 'Este código pertence a outro endereço de e-mail.' },
          { status: 400 }
        );
      }

      const now = Date.now();
      pruneOtpState(now);

      if (now > parsedToken.expiresAt) {
        const res = NextResponse.json(
          { success: false, error: 'O código expirou. Por favor, solicite um novo código.' },
          { status: 400 }
        );
        res.cookies.delete('wehost_reauth_token');
        return res;
      }

      if (consumedOtpChallenges.has(parsedToken.jti)) {
        const res = NextResponse.json(
          { success: false, error: 'Este código já foi utilizado ou invalidado. Solicite um novo código.' },
          { status: 400 }
        );
        res.cookies.delete('wehost_reauth_token');
        return res;
      }

      // Validação criptográfica timing-safe do código
      const expectedSig = generateHmacSignature(normalizedEmail, parsedToken.jti, parsedToken.expiresAt, cleanCode);
      const isSigValid = typeof parsedToken.sig === 'string' && timingSafeCompare(expectedSig, parsedToken.sig);

      if (!isSigValid) {
        const current = failedOtpAttempts.get(parsedToken.jti);
        const failCount = (current ? current.count : 0) + 1;
        failedOtpAttempts.set(parsedToken.jti, { count: failCount, expiresAt: parsedToken.expiresAt });

        if (failCount >= MAX_OTP_ATTEMPTS) {
          consumedOtpChallenges.set(parsedToken.jti, parsedToken.expiresAt);
          failedOtpAttempts.delete(parsedToken.jti);
          const lockedRes = NextResponse.json(
            {
              success: false,
              error: 'Demasiadas tentativas incorretas. Este código foi invalidado; solicite um novo código.'
            },
            { status: 429 }
          );
          lockedRes.cookies.delete('wehost_reauth_token');
          return lockedRes;
        }

        return NextResponse.json(
          {
            success: false,
            error: `Código incorreto. Restam ${MAX_OTP_ATTEMPTS - failCount} tentativa(s).`
          },
          { status: 400 }
        );
      }

      // Sucesso na verificação: invalidar desafio para impedir reutilização
      consumedOtpChallenges.set(parsedToken.jti, parsedToken.expiresAt);
      failedOtpAttempts.delete(parsedToken.jti);

      let resetToken: string | undefined;
      if (isPasswordResetFlow) {
        await connectDB();
        const user = await UserModel.findOne({
          email: { $regex: new RegExp(`^${normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
        })
          .select('_id status')
          .lean() as any;

        if (!user || user.status === 'suspended') {
          const deniedRes = NextResponse.json(
            { success: false, error: 'Não foi possível validar a recuperação para esta conta.' },
            { status: 400 }
          );
          deniedRes.cookies.delete('wehost_reauth_token');
          return deniedRes;
        }

        const resetMeta = createPasswordResetToken(normalizedEmail);
        await UserModel.updateOne(
          { _id: user._id },
          { $set: { passwordResetTokenId: resetMeta.jti } }
        );
        resetToken = resetMeta.token;
      }

      const response = NextResponse.json({
        success: true,
        message: 'Reautenticação concluída com sucesso.',
        verifiedAt: new Date().toISOString(),
        ...(resetToken ? { resetToken } : {}),
      });

      response.cookies.delete('wehost_reauth_token');
      return response;
    }

    return NextResponse.json(
      { success: false, error: 'Ação inválida. Utilize "send" ou "verify".' },
      { status: 400 }
    );
  } catch (error: any) {
    console.error('[Reauthentication API Error]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Erro interno ao processar reautenticação.' },
      { status: 500 }
    );
  }
}
