import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import UserModel from '@/lib/models/User';
import { sendPasswordResetEmail } from '@/lib/sendgrid';
import { createPasswordResetToken } from '@/lib/resetToken';
import { rateLimit, getClientIp } from '@/lib/rateLimiter';

export const dynamic = 'force-dynamic';

const GENERIC_SUCCESS_MESSAGE =
  'Se o endereço estiver registado, enviaremos um link de recuperação para o seu e-mail.';

export async function POST(req: Request) {
  try {
    const { email } = await req.json();

    if (!email || typeof email !== 'string') {
      return NextResponse.json(
        { error: 'Email é obrigatório' },
        { status: 400 }
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return NextResponse.json(
        { error: 'Introduza um endereço de e-mail válido.' },
        { status: 400 }
      );
    }

    const clientIp = getClientIp(req);
    const ipLimit = rateLimit(`forgot_ip:${clientIp}`, 10, 5 * 60 * 1000);
    const emailLimit = rateLimit(`forgot_email:${normalizedEmail}`, 5, 5 * 60 * 1000);
    if (!ipLimit.success || !emailLimit.success) {
      return NextResponse.json(
        { error: 'Demasiados pedidos de recuperação. Aguarde alguns minutos antes de tentar novamente.' },
        { status: 429 }
      );
    }

    await connectDB();
    const user = await UserModel.findOne({
      email: { $regex: new RegExp(`^${normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
    }).lean() as any;

    if (!user || user.status === 'suspended') {
      // Por segurança, não revelar se o email existe ou se está suspenso
      return NextResponse.json({
        success: true,
        message: GENERIC_SUCCESS_MESSAGE,
      });
    }

    // Gerar token de reset assinado com HMAC e jti único (uso único, válido por 1 hora)
    const { token: resetToken, jti } = createPasswordResetToken(user.email);

    await UserModel.updateOne(
      { _id: user._id },
      { $set: { passwordResetTokenId: jti } }
    );

    // Enviar email de recuperação e verificar resultado real de entrega
    const emailResult = await sendPasswordResetEmail(user.email, user.name || 'Cliente', resetToken);
    if (!emailResult.success) {
      // Limpar token pendente se o e-mail não pôde ser despachado
      await UserModel.updateOne(
        { _id: user._id, passwordResetTokenId: jti },
        { $set: { passwordResetTokenId: null } }
      ).catch(() => {});
      console.error('[Forgot Password] Falha ao enviar e-mail via Resend:', emailResult.error);
      return NextResponse.json(
        { error: 'Não foi possível enviar o e-mail de recuperação no momento. Tente novamente em instantes.' },
        { status: 503 }
      );
    }

    console.log('[Forgot Password] Token assinado gerado e enviado para:', user.email);

    return NextResponse.json({
      success: true,
      message: GENERIC_SUCCESS_MESSAGE,
      // Em desenvolvimento, facilita testes diretos
      resetUrl: process.env.NODE_ENV !== 'production' ? `/reset-password?token=${resetToken}` : undefined
    });
  } catch (error) {
    console.error('[Forgot Password] Erro:', error);
    return NextResponse.json(
      { error: 'Erro ao processar solicitação' },
      { status: 500 }
    );
  }
}
