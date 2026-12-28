import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import Affiliate from '@/lib/models/Affiliate';
import User from '@/lib/models/User';
import { dispatchMessage } from '@/lib/notifications';
import { invalidateCacheOnChange } from '@/lib/affiliateCache';
import { getSessionUser } from '@/lib/serverAuth';

function invalidateAffiliateAliases(...ids: Array<string | undefined | null>) {
  const seen = new Set<string>();
  for (const raw of ids) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    for (const candidate of [clean, clean.toLowerCase()]) {
      if (!seen.has(candidate)) {
        seen.add(candidate);
        invalidateCacheOnChange('affiliate', candidate);
      }
    }
  }
}

export async function POST(request: NextRequest) {
  try {
    await connectDB();
    
    const body = await request.json();
    let { userId, phone, verificationPayment, paymentReference } = body;

    console.log('Register affiliate request:', { userId, phone, verificationPayment, paymentReference, body });

    // Se não tiver userId no payload (ex.: login Google sem parâmetro na URL), tentar obter da sessão autenticada
    if (!userId) {
      const sessionUser = await getSessionUser(request).catch(() => null);
      if (sessionUser) {
        userId = sessionUser.id || sessionUser.email;
      }
    }

    if (!userId) {
      return NextResponse.json({ success: false, error: 'User ID é obrigatório' }, { status: 400 });
    }

    // Check if user exists - try by id first, then by email case-insensitive as fallback
    let user = await User.findOne({ id: userId });

    if (!user && String(userId).includes('@')) {
      const escapedEmail = String(userId).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      user = await User.findOne({ email: { $regex: new RegExp(`^${escapedEmail}$`, 'i') } });
    }
    
    console.log('User found:', user ? { id: user.id, email: user.email, name: user.name } : null);
    
    if (!user) {
      return NextResponse.json({ success: false, error: 'Usuário não encontrado' }, { status: 404 });
    }

    // Check if affiliate already exists (by user.id or email)
    const existingAffiliate = await Affiliate.findOne({
      $or: [
        { userId: user.id },
        ...(user.email ? [{ userId: user.email.toLowerCase() }] : []),
      ],
    });
    if (existingAffiliate) {
      // Se já existe e está fazendo verificação de pagamento, ativar e atualizar o telefone
      if (verificationPayment) {
        if (phone) {
          existingAffiliate.payoutDetails = {
            ...existingAffiliate.payoutDetails,
            mpesaPhone: phone,
          };
        }
        existingAffiliate.payoutMethod = 'mpesa';
        existingAffiliate.status = 'active';
        existingAffiliate.updatedAt = new Date().toISOString();
        await existingAffiliate.save();
        invalidateAffiliateAliases(existingAffiliate.userId, user.id, user.email, userId);

        // 🔔 Push imediato para os administradores no telemóvel
        try {
          const { sendPushToAdmins } = await import('@/lib/pushService');
          await sendPushToAdmins({
            title: '🤝 Afiliado Verificado',
            message: `${user.name || user.email} concluiu a verificação de afiliado${phone ? ` (M-Pesa: ${phone})` : ''}.`,
            url: '/admin/affiliates',
            tag: `affiliate-verified-${user.id}`
          });
        } catch (pushErr) {
          console.warn('[Affiliate Register] Falha ao disparar push:', pushErr);
        }
        
        return NextResponse.json({ 
          success: true, 
          affiliate: existingAffiliate,
          alreadyAffiliate: true,
          phoneUpdated: Boolean(phone)
        }, { status: 200 });
      }
      
      invalidateAffiliateAliases(existingAffiliate.userId, user.id, user.email, userId);
      return NextResponse.json({ 
        success: true, 
        affiliate: existingAffiliate,
        alreadyAffiliate: true
      }, { status: 200 });
    }

    // Generate unique affiliate code based on username
    const affiliateCode = await generateUniqueAffiliateCode(user.name);
    const affiliateLink = `${process.env.NEXT_PUBLIC_APP_URL || 'https://wehosthere.com'}/ref/${affiliateCode}`;

    // Create affiliate com telefone para comissões se fornecido
    const affiliateData: any = {
      userId: user.id,
      affiliateCode,
      affiliateLink,
      status: verificationPayment ? 'active' : 'pending', // Ativo se pagamento de verificação foi feito
      totalEarnings: 0,
      availableBalance: 0,
      totalClicks: 0,
      totalConversions: 0,
      conversionRate: 0,
    };
    
    // Adicionar telefone se fornecido (para verificação de afiliado)
    if (phone && verificationPayment) {
      affiliateData.payoutMethod = 'mpesa';
      affiliateData.payoutDetails = {
        mpesaPhone: phone
      };
    }

    const affiliate = await Affiliate.create(affiliateData);
    invalidateAffiliateAliases(affiliate.userId, user.id, user.email, userId);

    // 🔔 Notificação interna no painel admin
    try {
      const { addAdminNotification } = await import('@/lib/notifications');
      addAdminNotification({
        title: '🤝 Novo Afiliado Registado',
        message: `${user.name || user.email} ativou o programa de afiliados (Código: ${affiliateCode}).`,
        type: 'user_signup',
        userEmail: user.email,
        userName: user.name,
        link: '/admin/affiliates'
      });
    } catch {}

    // 🔔 Push imediato para o telemóvel dos administradores
    try {
      const { sendPushToAdmins } = await import('@/lib/pushService');
      await sendPushToAdmins({
        title: verificationPayment ? '🤝 Novo Afiliado Verificado' : '🤝 Novo Afiliado Registado',
        message: `${user.name || 'Novo parceiro'} (${user.email}) ativou a conta de Afiliado${phone ? ` • M-Pesa: ${phone}` : ''} (Código: ${affiliateCode}).`,
        url: '/admin/affiliates',
        tag: `affiliate-new-${affiliateCode}`
      });
    } catch (pushErr) {
      console.warn('[Affiliate Register] Falha não impeditiva ao disparar push:', pushErr);
    }

    try {
      const { sendEmail } = await import('@/lib/sendgrid');
      const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL || 'info@wehosthere.com';
      await sendEmail({
        to: adminEmail,
        subject: `🤝 Novo Afiliado: ${user.name || user.email} (${affiliateCode})`,
        text: `Olá Administrador,\n\nUm novo afiliado registou-se na plataforma:\n\n• Nome: ${user.name || 'N/A'}\n• E-mail: ${user.email}\n• Telefone: ${phone || 'N/A'}\n• Código: ${affiliateCode}\n• Link: ${affiliateLink}\n• Data: ${new Date().toLocaleString('pt-MZ')}\n\nGerir afiliados:\nhttps://wehosthere.com/admin/affiliates`,
      });
    } catch (emailErr) {
      console.warn('[Affiliate Register] Falha não impeditiva ao enviar e-mail ao admin:', emailErr);
    }

    // Send welcome email to affiliate
    await dispatchMessage({
      recipientEmail: user.email,
      recipientName: user.name,
      templateId: 'affiliate-welcome',
      variables: {
        nome_afiliado: user.name,
        link_afiliado: affiliateLink,
        codigo_afiliado: affiliateCode,
      },
      isAutomatic: true,
      eventType: 'affiliate_registered'
    });

    return NextResponse.json({ 
      success: true, 
      affiliate 
    }, { status: 201 });

  } catch (error) {
    console.error('Erro ao registrar afiliado:', error);
    return NextResponse.json({ 
      success: false, 
      error: 'Erro ao registrar afiliado' 
    }, { status: 500 });
  }
}

async function generateUniqueAffiliateCode(userName?: string): Promise<string> {
  let code: string;
  let attempts = 0;
  const maxAttempts = 10;
  
  // Generate code based on username if provided
  if (userName) {
    // Remove spaces and special characters, convert to lowercase
    const cleanName = userName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .substring(0, 8); // Take first 8 characters
    
    // Add random number for uniqueness
    const randomNum = Math.floor(100 + Math.random() * 900);
    code = `${cleanName}${randomNum}`;
    
    // Check if code already exists
    const existing = await Affiliate.findOne({ affiliateCode: code });
    if (!existing) {
      return code;
    }
  }
  
  // Fallback: generate random 6-digit number
  while (attempts < maxAttempts) {
    code = Math.floor(100000 + Math.random() * 900000).toString();
    
    const existing = await Affiliate.findOne({ affiliateCode: code });
    if (!existing) {
      return code;
    }
    
    attempts++;
  }
  
  // Final fallback: use timestamp + random
  return Date.now().toString().slice(-6);
}
