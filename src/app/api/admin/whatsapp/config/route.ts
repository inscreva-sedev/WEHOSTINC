import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { connectDB } from '@/lib/mongodb';
import { getWhatsAppAgentConfig, WhatsAppAgentConfig } from '@/models/WhatsAppAgentConfig';
import { getWhatsAppCredentials } from '@/lib/whatsapp/cloudApi';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  try {
    await connectDB();
    const config = await getWhatsAppAgentConfig();
    const creds = getWhatsAppCredentials();

    return NextResponse.json({
      config,
      credentials: {
        isConfigured: creds.isConfigured,
        hasVerifyToken: Boolean(creds.verifyToken),
        hasAppSecret: Boolean(creds.appSecret),
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro ao carregar configuração.' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  try {
    await connectDB();
    const body = await req.json();

    const update: Record<string, any> = {};
    if (typeof body.enabled === 'boolean') update.enabled = body.enabled;
    if (typeof body.agentName === 'string') update.agentName = body.agentName.trim();
    if (typeof body.systemInstructions === 'string') {
      update.systemInstructions = body.systemInstructions;
    }
    if (typeof body.extraFaq === 'string') update.extraFaq = body.extraFaq;
    if (Array.isArray(body.handoffKeywords)) {
      update.handoffKeywords = body.handoffKeywords
        .map((k: any) => String(k).trim())
        .filter(Boolean);
    }
    if (typeof body.debounceMs === 'number') {
      update.debounceMs = Math.max(0, Math.min(15000, body.debounceMs));
    }
    if (typeof body.maxHistoryMessages === 'number') {
      update.maxHistoryMessages = Math.max(4, Math.min(40, body.maxHistoryMessages));
    }

    const updated = await WhatsAppAgentConfig.findOneAndUpdate(
      { key: 'default' },
      { $set: update },
      { upsert: true, new: true }
    );

    return NextResponse.json({ config: updated });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro ao salvar configuração.' },
      { status: 500 }
    );
  }
}
