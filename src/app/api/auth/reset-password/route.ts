import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { connectDB } from '@/lib/mongodb';
import UserModel from '@/lib/models/User';
import { verifyPasswordResetToken } from '@/lib/resetToken';
import { rateLimit, getClientIp } from '@/lib/rateLimiter';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const clientIp = getClientIp(req);
    const ipLimit = rateLimit(`reset_ip:${clientIp}`, 20, 5 * 60 * 1000);
    if (!ipLimit.success) {
      return NextResponse.json(
        { error: 'Demasiadas tentativas. Aguarde alguns minutos antes de tentar novamente.' },
        { status: 429 }
      );
    }

    const { action, token, password } = await req.json();

    if (action === 'validate') {
      if (!token) {
        return NextResponse.json({ valid: false, error: 'Token não fornecido' });
      }

      const validation = verifyPasswordResetToken(token);
      if (!validation.valid || !validation.email || !validation.jti) {
        return NextResponse.json({ valid: false, error: validation.error || 'Token inválido ou expirado.' });
      }

      await connectDB();
      const normalizedEmail = validation.email.trim().toLowerCase();
      const user = await UserModel.findOne({
        email: { $regex: new RegExp(`^${normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
      })
        .select('id email status passwordResetTokenId passwordChangedAt')
        .lean() as any;

      if (!user || user.status === 'suspended') {
        return NextResponse.json({ valid: false, error: 'Token inválido ou indisponível para esta conta.' });
      }

      if (!user.passwordResetTokenId || user.passwordResetTokenId !== validation.jti) {
        return NextResponse.json({
          valid: false,
          error: 'Este link já foi utilizado ou foi substituído por um mais recente. Solicite um novo link.'
        });
      }

      if (user.passwordChangedAt && validation.iat && validation.iat < Date.parse(user.passwordChangedAt)) {
        return NextResponse.json({
          valid: false,
          error: 'Este link já não é válido porque a senha da conta foi alterada recentemente.'
        });
      }

      return NextResponse.json({ valid: true, email: user.email });
    }

    if (action === 'reset') {
      if (!token || !password) {
        return NextResponse.json(
          { error: 'Token e senha são obrigatórios' },
          { status: 400 }
        );
      }

      if (typeof password !== 'string' || password.length < 8) {
        return NextResponse.json(
          { error: 'A senha deve ter pelo menos 8 caracteres' },
          { status: 400 }
        );
      }

      if (password.length > 128) {
        return NextResponse.json(
          { error: 'A senha não pode exceder 128 caracteres' },
          { status: 400 }
        );
      }

      // Validar token criptográfico
      const validation = verifyPasswordResetToken(token);
      if (!validation.valid || !validation.email || !validation.jti) {
        return NextResponse.json(
          { error: validation.error || 'Token inválido ou expirado' },
          { status: 400 }
        );
      }

      await connectDB();
      const normalizedEmail = validation.email.trim().toLowerCase();
      const emailFilter = {
        $regex: new RegExp(`^${normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
      };

      const user = await UserModel.findOne({ email: emailFilter })
        .select('_id email status passwordResetTokenId passwordChangedAt')
        .lean() as any;

      if (!user) {
        return NextResponse.json(
          { error: 'Usuário associado a este token não foi encontrado' },
          { status: 404 }
        );
      }

      if (user.status === 'suspended') {
        return NextResponse.json(
          { error: 'Esta conta encontra-se suspensa. Contacte o suporte WEHOSTHERE.' },
          { status: 403 }
        );
      }

      if (!user.passwordResetTokenId || user.passwordResetTokenId !== validation.jti) {
        return NextResponse.json(
          { error: 'Este link já foi utilizado ou expirou. Solicite uma nova recuperação.' },
          { status: 400 }
        );
      }

      // Atualizar senha no banco e consumir o token atomicamente (uso único + revoga sessões antigas)
      const hashedPassword = await bcrypt.hash(password, 12);
      const updatedUser = await UserModel.findOneAndUpdate(
        {
          _id: user._id,
          passwordResetTokenId: validation.jti,
          status: { $ne: 'suspended' },
        },
        {
          $set: {
            password: hashedPassword,
            passwordResetTokenId: null,
            passwordChangedAt: new Date().toISOString(),
          },
        },
        { new: true }
      );

      if (!updatedUser) {
        return NextResponse.json(
          { error: 'Este link já foi utilizado ou invalidado. Solicite uma nova recuperação.' },
          { status: 400 }
        );
      }

      console.log('[Reset Password] Senha redefinida com sucesso (uso único aplicado) para:', user.email);

      return NextResponse.json({
        success: true,
        email: user.email,
        message: 'Senha redefinida com sucesso'
      });
    }

    return NextResponse.json(
      { error: 'Ação inválida' },
      { status: 400 }
    );
  } catch (error) {
    console.error('[Reset Password] Erro:', error);
    return NextResponse.json(
      { error: 'Erro ao processar solicitação de redefinição de senha' },
      { status: 500 }
    );
  }
}
