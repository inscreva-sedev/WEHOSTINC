import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB (~10-15s de áudio)
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_REQUESTS = 15;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_MAX_REQUESTS) {
    return false;
  }
  entry.count += 1;
  return true;
}

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'unknown';
}

async function transcribeWithGemini(
  buffer: Buffer,
  mimeType: string,
  language: string
): Promise<string | null> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiKey) return null;

  const cleanMime = mimeType.split(';')[0].trim() || 'audio/webm';
  const base64Audio = buffer.toString('base64');
  const langLabel = language === 'en' ? 'English' : 'Portuguese';
  const prompt = `Transcribe the spoken domain name or business name from this audio (${langLabel}). Return ONLY the spoken words (no quotes, no explanation). If there is no speech, return an empty string.`;

  for (const model of ['gemini-2.0-flash', 'gemini-1.5-flash']) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  {
                    inline_data: {
                      mime_type: cleanMime,
                      data: base64Audio,
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0,
              maxOutputTokens: 64,
            },
          }),
          signal: AbortSignal.timeout(15_000),
        }
      );

      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (typeof text === 'string') {
          return text.trim();
        }
      }
    } catch {
      // try next model
    }
  }

  return null;
}

async function transcribeWithOpenAI(
  buffer: Buffer,
  mimeType: string,
  language: string
): Promise<string | null> {
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!openaiKey) return null;

  const cleanMime = mimeType.split(';')[0].trim() || 'audio/webm';
  const ext = cleanMime.includes('mp4') || cleanMime.includes('m4a')
    ? 'm4a'
    : cleanMime.includes('ogg')
    ? 'ogg'
    : cleanMime.includes('wav')
    ? 'wav'
    : 'webm';

  const form = new FormData();
  const uint8 = new Uint8Array(buffer);
  form.append('file', new Blob([uint8], { type: cleanMime }), `domain-voice.${ext}`);
  form.append('model', 'whisper-1');
  form.append('language', language === 'en' ? 'en' : 'pt');

  try {
    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${openaiKey}`,
      },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });

    if (res.ok) {
      const data = await res.json();
      if (typeof data?.text === 'string') {
        return data.text.trim();
      }
    }
  } catch {
    // ignore
  }

  return null;
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    if (!checkRateLimit(ip)) {
      return NextResponse.json(
        { success: false, error: 'Muitas tentativas. Aguarde alguns minutos.' },
        { status: 429 }
      );
    }

    const formData = await req.formData();
    const audioFile = formData.get('audio');
    const language = String(formData.get('language') || 'pt').toLowerCase();

    if (!audioFile || !(audioFile instanceof Blob)) {
      return NextResponse.json(
        { success: false, error: 'Áudio não enviado.' },
        { status: 400 }
      );
    }

    if (audioFile.size === 0 || audioFile.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { success: false, error: 'Tamanho de áudio inválido (máximo 2 MB).' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await audioFile.arrayBuffer());
    const mimeType = audioFile.type || 'audio/webm';

    const transcript =
      (await transcribeWithGemini(buffer, mimeType, language)) ??
      (await transcribeWithOpenAI(buffer, mimeType, language));

    if (transcript === null) {
      return NextResponse.json(
        { success: false, error: 'Serviço de transcrição indisponível no momento.' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      transcript,
    });
  } catch (err) {
    console.error('[Transcribe Domain] Erro:', err);
    return NextResponse.json(
      { success: false, error: 'Erro ao transcrever o áudio.' },
      { status: 500 }
    );
  }
}
