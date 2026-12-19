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
