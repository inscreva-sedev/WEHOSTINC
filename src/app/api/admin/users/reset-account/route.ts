import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { connectDB } from '@/lib/mongodb';
import { requireAdmin } from '@/lib/serverAuth';
import UserModel from '@/lib/models/User';

export const dynamic = 'force-dynamic';

const VALID_PLANS = new Set(['none', 'basic', 'pro', 'enterprise']);
const VALID_STATUSES = new Set(['active', 'pending', 'suspended']);

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  try {
    await connectDB();
    const body = await req.json();

    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    const currentEmail = typeof body.currentEmail === 'string' ? body.currentEmail.trim().toLowerCase() : '';

    if (!userId && !currentEmail) {
      return NextResponse.json(
        { success: false, error: 'Identificador do cliente é obrigatório.' },
        { status: 400 }
      );
    }

    const queryConditions: any[] = [];
    if (userId) queryConditions.push({ id: userId });
    if (currentEmail) queryConditions.push({ email: currentEmail });

    const existingUser = await UserModel.findOne({ $or: queryConditions });
    if (!existingUser) {
      return NextResponse.json(
        { success: false, error: 'Utilizador não encontrado.' },
        { status: 404 }
      );
    }

    // Impedir que um admin normal altere um super_admin
    if (existingUser.role === 'super_admin' && auth.user.role !== 'super_admin') {
      return NextResponse.json(
        { success: false, error: 'Apenas um Super Admin pode editar esta conta.' },
        { status: 403 }
      );
    }

    const nextName = typeof body.name === 'string' ? body.name.trim() : existingUser.name;
    const nextEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : existingUser.email;
    const nextPhone = typeof body.phone === 'string' ? body.phone.trim() : (existingUser.phone || '');
    const nextPlan = typeof body.plan === 'string' && VALID_PLANS.has(body.plan) ? body.plan : existingUser.plan;
    const nextStatus = typeof body.status === 'string' && VALID_STATUSES.has(body.status) ? body.status : existingUser.status;
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword.trim() : '';

    if (!nextName || nextName.length < 2) {
      return NextResponse.json(
        { success: false, error: 'O nome deve ter pelo menos 2 caracteres.' },
        { status: 400 }
      );
    }

    if (!nextEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      return NextResponse.json(
        { success: false, error: 'Informe um endereço de e-mail válido.' },
        { status: 400 }
      );
    }

    // Verificar duplicidade de e-mail se mudou
    if (nextEmail !== existingUser.email.toLowerCase()) {
      const duplicate = await UserModel.findOne({
        email: nextEmail,
        _id: { $ne: existingUser._id },
      }).lean();
      if (duplicate) {
        return NextResponse.json(
          { success: false, error: 'Já existe outra conta registada com este e-mail.' },
          { status: 409 }
        );
      }
    }

    if (newPassword && newPassword.length < 6) {
      return NextResponse.json(
        { success: false, error: 'A nova senha deve ter pelo menos 6 caracteres.' },
        { status: 400 }
      );
    }

    const $set: Record<string, any> = {
      name: nextName,
      email: nextEmail,
      phone: nextPhone,
      plan: nextPlan,
      status: nextStatus,
    };
    const $unset: Record<string, any> = {};

    if (body.dueDate === '' || body.dueDate === null) {
      $unset.dueDate = 1;
      $set.dueDateCustomized = false;
    } else if (body.dueDate !== undefined) {
      const parsedDay = Number(body.dueDate);
      if (Number.isInteger(parsedDay) && parsedDay >= 1 && parsedDay <= 31) {
        $set.dueDate = parsedDay;
        $set.dueDateCustomized = true;
      }
    }

    if (newPassword) {
      $set.password = await bcrypt.hash(newPassword, 12);
      $set.passwordChangedAt = new Date().toISOString();
      $set.passwordResetTokenId = null;
    }

    const updateDoc: Record<string, any> = { $set };
    if (Object.keys($unset).length > 0) {
      updateDoc.$unset = $unset;
    }

    const updated = await UserModel.findByIdAndUpdate(
      existingUser._id,
      updateDoc,
      { new: true }
    )
      .select('-password')
      .lean();

    return NextResponse.json({
      success: true,
      message: 'Conta do cliente redefinida com sucesso.',
      user: updated,
    });
  } catch (error) {
    console.error('[Admin Reset Account Error]:', error);
    return NextResponse.json(
      { success: false, error: 'Erro interno ao redefinir a conta do cliente.' },
      { status: 500 }
    );
  }
}
