import { NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import { requireAdmin } from '@/lib/serverAuth';

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function classifyPdf(filename: string): { category: string; description: string } {
  const lower = filename.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (lower.includes('cv') || lower.includes('curriculo') || lower.includes('resume')) {
    return {
      category: 'CV & Perfil',
      description: 'Curriculum Vitae / Perfil técnico do consultor ou equipa',
    };
  }
  if (lower.includes('portfolio')) {
    return {
      category: 'Portfólio',
      description: 'Portfólio de projectos e trabalhos similares realizados',
    };
  }
  if (lower.includes('proposta') || lower.includes('tecnica') || lower.includes('financeira')) {
    return {
      category: 'Proposta',
      description: 'Proposta técnica e/ou financeira para cliente ou concurso',
    };
  }
  if (lower.includes('email') || lower.includes('corporativo')) {
    return {
      category: 'E-mail Corporativo',
      description: 'Apresentação de e-mail corporativo (credibilidade vs @gmail.com, pagamento M-Pesa/e-Mola)',
    };
  }
  if (lower.includes('dominio') || lower.includes('domain')) {
    return {
      category: 'Domínios & Hospedagem',
      description: 'Apresentação de registo de domínios (.co.mz, .com, .org.mz, .net) e hospedagem',
    };
  }
  if (lower.includes('website') || lower.includes('site') || lower.includes('plataforma')) {
    return {
      category: 'Websites & Plataformas',
      description: 'Apresentação de criação de websites e plataformas digitais para empresas',
    };
  }
  return {
    category: 'Brochura PDF',
    description: 'Material comercial em PDF',
  };
}

export async function GET(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    const anexosDir = path.join(process.cwd(), 'public', 'anexos');
    let entries: string[] = [];
    try {
      entries = await fs.readdir(anexosDir);
    } catch {
      return NextResponse.json({ success: true, attachments: [] });
    }

    const pdfFiles = entries.filter((name) => name.toLowerCase().endsWith('.pdf')).sort();
    const attachments = await Promise.all(
      pdfFiles.map(async (filename) => {
        const fullPath = path.join(anexosDir, filename);
        const stat = await fs.stat(fullPath);
        const meta = classifyPdf(filename);
        return {
          filename,
          sizeBytes: stat.size,
          sizeLabel: formatFileSize(stat.size),
          publicUrl: `/anexos/${encodeURIComponent(filename)}`,
          category: meta.category,
          description: meta.description,
        };
      })
    );

    return NextResponse.json({ success: true, attachments });
  } catch (err: any) {
    console.error('[Marketing Attachments GET] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao listar anexos PDF.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: 'Selecione um ficheiro PDF para carregar.' },
        { status: 400 }
      );
    }

    const rawName = path.basename(file.name || 'documento.pdf').trim();
    if (!rawName.toLowerCase().endsWith('.pdf')) {
      return NextResponse.json(
        { success: false, error: 'Apenas ficheiros .pdf são suportados.' },
        { status: 400 }
      );
    }

    if (file.size > 12 * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: 'O ficheiro excede o limite máximo de 12 MB.' },
        { status: 400 }
      );
    }

    const safeName = rawName.replace(/[<>:"/\\|?*]+/g, '_');
    const anexosDir = path.join(process.cwd(), 'public', 'anexos');
    await fs.mkdir(anexosDir, { recursive: true });

    const buffer = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(path.join(anexosDir, safeName), buffer);

    const meta = classifyPdf(safeName);
    return NextResponse.json({
      success: true,
      attachment: {
        filename: safeName,
        sizeBytes: buffer.length,
        sizeLabel: formatFileSize(buffer.length),
        publicUrl: `/anexos/${encodeURIComponent(safeName)}`,
        category: meta.category,
        description: meta.description,
      },
    });
  } catch (err: any) {
    console.error('[Marketing Attachments POST] Erro:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao carregar anexo PDF.' },
      { status: 500 }
    );
  }
}
