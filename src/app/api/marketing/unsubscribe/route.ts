import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import MarketingLead from '@/lib/models/MarketingLead';

async function markLeadOptOut(rawEmail: string | null) {
  if (!rawEmail || !rawEmail.includes('@')) {
    return { ok: false, message: 'Endereço de e-mail inválido.' };
  }

  const email = rawEmail.trim().toLowerCase();
  await connectDB();

  await MarketingLead.findOneAndUpdate(
    { email },
    {
      $set: {
        status: 'opt_out',
        optOutAt: new Date(),
      },
      $setOnInsert: {
        companyName: email.split('@')[0],
        email,
        source: 'opt_out_link',
      },
    },
    { upsert: true }
  );

  return { ok: true, email };
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const email = searchParams.get('email');
    const result = await markLeadOptOut(email);

    const html = `<!DOCTYPE html>
<html lang="pt">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Cancelamento de Comunicações - WEHOSTHERE</title>
</head>
<body style="font-family:'Segoe UI',Arial,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;">
  <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;max-width:460px;width:100%;padding:32px;text-align:center;box-shadow:0 10px 30px rgba(15,23,42,0.06);">
    <h1 style="margin:0 0 12px;font-size:20px;color:#0f172a;">${result.ok ? 'Preferência atualizada' : 'Link inválido'}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#475569;line-height:1.6;">
      ${
        result.ok
          ? `O endereço <strong>${result.email}</strong> foi removido da nossa lista de comunicações comerciais. Não voltará a receber e-mails de prospeção da WEHOSTHERE.`
          : 'Não foi possível identificar o endereço de e-mail informado.'
      }
    </p>
    <a href="https://www.wehosthere.com" style="display:inline-block;padding:10px 20px;background:#0f172a;color:#ffffff;text-decoration:none;border-radius:10px;font-size:13px;font-weight:600;">Voltar ao site</a>
  </div>
</body>
</html>`;

    return new NextResponse(html, {
      status: result.ok ? 200 : 400,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  } catch (err) {
    console.error('[Marketing Unsubscribe GET] Erro:', err);
    return NextResponse.json({ success: false, error: 'Erro ao processar remoção.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    let email = searchParams.get('email');

    if (!email) {
      const body = await req.json().catch(() => ({}));
      email = body?.email || null;
    }

    const result = await markLeadOptOut(email);
    if (!result.ok) {
      return NextResponse.json({ success: false, error: result.message }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      message: 'E-mail removido com sucesso das comunicações comerciais.',
    });
  } catch (err) {
    console.error('[Marketing Unsubscribe POST] Erro:', err);
    return NextResponse.json({ success: false, error: 'Erro ao processar remoção.' }, { status: 500 });
  }
}
