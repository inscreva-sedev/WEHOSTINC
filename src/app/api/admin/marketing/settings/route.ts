import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import {
  DEFAULT_MARKETING_WHATSAPP_NUMBER,
  getMarketingSettings,
  MarketingSettings,
} from '@/lib/models/MarketingSettings';
import { sanitizeWhatsAppNumber } from '@/lib/marketingProspection';

export async function GET(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    await connectDB();
    const settings = await getMarketingSettings();
    return NextResponse.json({ success: true, settings });
  } catch (err: any) {
    console.error('[Marketing Settings GET] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao carregar configurações de marketing.' },
      { status: 500 }
    );
  }
}

async function handleSave(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    const body = await req.json();
    await connectDB();

    const updates: Record<string, any> = {};

    if (body.whatsappNumber !== undefined) {
      const rawDigits = String(body.whatsappNumber || '').replace(/\D+/g, '');
      if (rawDigits.length > 0 && (rawDigits.length < 9 || rawDigits.length > 15)) {
        return NextResponse.json(
          {
            success: false,
            error: 'Número de WhatsApp inválido. Indique entre 9 e 15 dígitos (ex.: 258847877405).',
          },
          { status: 400 }
        );
      }
      updates.whatsappNumber =
        rawDigits.length > 0
          ? sanitizeWhatsAppNumber(rawDigits)
          : DEFAULT_MARKETING_WHATSAPP_NUMBER;
    }

    if (body.whatsappButtonEnabled !== undefined) {
      updates.whatsappButtonEnabled = Boolean(body.whatsappButtonEnabled);
    }

    const updated = await MarketingSettings.findOneAndUpdate(
      { key: 'default' },
      { $set: updates, $setOnInsert: { key: 'default' } },
      { upsert: true, new: true }
    ).lean() as any;

    return NextResponse.json({
      success: true,
      settings: {
        whatsappNumber: updated?.whatsappNumber || DEFAULT_MARKETING_WHATSAPP_NUMBER,
        whatsappButtonEnabled: updated?.whatsappButtonEnabled !== false,
      },
    });
  } catch (err: any) {
    console.error('[Marketing Settings SAVE] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao guardar configurações de marketing.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  return handleSave(req);
}

export async function POST(req: Request) {
  return handleSave(req);
}
