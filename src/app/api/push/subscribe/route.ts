import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import PushSubscriptionModel from '@/lib/models/PushSubscription';
import { getSessionUser, isAdminRole } from '@/lib/serverAuth';

export async function POST(request: NextRequest) {
  try {
    await connectDB();
    const sessionUser = await getSessionUser(request);

    const body = await request.json();
    const {
      subscription,
      deviceType = 'mobile'
    } = body;

    if (!subscription || !subscription.endpoint || !subscription.keys) {
      return NextResponse.json({ error: 'Missing subscription or keys' }, { status: 400 });
    }

    const userAgent = request.headers.get('user-agent') || '';

    // Segurança: derivar identidade e privilégios exclusivamente da sessão autenticada
    const resolvedIsAdmin = sessionUser ? isAdminRole(sessionUser.role) : false;
    const resolvedRole: 'super_admin' | 'admin' | 'user' = sessionUser ? sessionUser.role : 'user';
    const resolvedUserId = sessionUser?.id || undefined;
    const resolvedUserEmail = sessionUser?.email ? sessionUser.email.toLowerCase().trim() : undefined;
    const resolvedUserName = sessionUser?.name || undefined;

    // Upsert na coleção PushSubscription (suporta múltiplos aparelhos por utilizador autenticado)
    await PushSubscriptionModel.findOneAndUpdate(
      { endpoint: subscription.endpoint },
      {
        endpoint: subscription.endpoint,
        keys: subscription.keys,
        userId: resolvedUserId,
        userEmail: resolvedUserEmail,
        userName: resolvedUserName,
        role: resolvedRole,
        isAdmin: resolvedIsAdmin,
        userAgent,
        deviceType,
        lastActiveAt: new Date()
      },
      { upsert: true, new: true }
    );

    console.log(`[Push Subscribe] Dispositivo registado com sucesso (Admin: ${resolvedIsAdmin}, Role: ${resolvedRole})`);

    return NextResponse.json({
      success: true,
      message: 'Push subscription saved successfully',
      isAdmin: resolvedIsAdmin
    });

  } catch (error) {
    console.error('[Push Subscribe] Error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

