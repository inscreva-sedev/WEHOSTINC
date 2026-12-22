import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';
import { sendEvolutionStatusMessage } from '@/lib/whatsapp/evolutionApi';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  try {
    const { type, content, caption, backgroundColor } = await req.json();

    if (!type || !String(content || '').trim()) {
      return NextResponse.json(
        { error: 'type e content são obrigatórios.' },
        { status: 400 }
      );
    }

    const cleanContent =
      type === 'text'
        ? String(content).trim()
        : String(content).replace(/^data:[^;]+;base64,/, '');

    const res = await sendEvolutionStatusMessage({
      type,
      content: cleanContent,
      caption: caption ? String(caption).trim() : '',
      backgroundColor: backgroundColor || '#171a20',
    });

    if (!res.success) {
      return NextResponse.json(
        { error: res.error || 'Falha ao publicar Status.' },
        { status: 502 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro ao publicar Status.' },
      { status: 500 }
    );
  }
}
