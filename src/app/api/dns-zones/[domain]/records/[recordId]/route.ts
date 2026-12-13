import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { DnsRecordModel } from '@/lib/models/DnsZone';
import { canAccessDomain } from '@/lib/serverAuth';
import { validateDnsRecord, displayName } from '@/lib/dnsZone';
import { syncDnsZone } from '@/lib/dnsSync';

function cleanDomain(raw: string): string {
  return String(raw || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
}

async function findOwnedRecord(req: NextRequest, domain: string, recordId: string) {
  const access = await canAccessDomain(req, domain);
  if (!access) return { error: NextResponse.json({ error: 'Não autorizado' }, { status: 403 }) };
  const record = await DnsRecordModel.findOne({ id: recordId, domain });
  if (!record) return { error: NextResponse.json({ error: 'Registo não encontrado' }, { status: 404 }) };
  return { record, access };
}

// PATCH - atualizar registo
export async function PATCH(req: NextRequest, { params }: { params: { domain: string; recordId: string } }) {
  try {
    const domain = cleanDomain(params.domain);
    await connectDB();
    const ctx = await findOwnedRecord(req, domain, params.recordId);
    if ('error' in ctx) return ctx.error;

    const body = await req.json();
    // Merge com valores atuais para validar o registo completo
    const merged = {
      type: body.type ?? ctx.record!.type,
      name: body.name ?? ctx.record!.name,
      content: body.content ?? ctx.record!.content,
      ttl: body.ttl ?? ctx.record!.ttl,
      priority: body.priority ?? ctx.record!.priority,
    };
    const validated = validateDnsRecord(merged, domain);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const r = validated.record;
    ctx.record!.type = r.type;
    ctx.record!.name = r.name;
    ctx.record!.content = r.content;
    ctx.record!.ttl = r.ttl;
    ctx.record!.priority = r.priority;
    ctx.record!.updatedAt = new Date().toISOString();
    await ctx.record!.save();

    const sync = await syncDnsZone(domain);

    return NextResponse.json({
      success: true,
      record: { ...ctx.record!.toObject(), fqdn: displayName(r.name, domain) },
      dnsSync: sync,
    });
  } catch (error) {
    console.error('[DnsRecord PATCH] Erro:', error);
    return NextResponse.json({ error: 'Erro ao atualizar registo DNS' }, { status: 500 });
  }
}

// DELETE - remover registo
export async function DELETE(req: NextRequest, { params }: { params: { domain: string; recordId: string } }) {
  try {
    const domain = cleanDomain(params.domain);
    await connectDB();
    const ctx = await findOwnedRecord(req, domain, params.recordId);
    if ('error' in ctx) return ctx.error;

    await DnsRecordModel.deleteOne({ id: params.recordId, domain });
    const sync = await syncDnsZone(domain);
    return NextResponse.json({ success: true, dnsSync: sync });
  } catch (error) {
    console.error('[DnsRecord DELETE] Erro:', error);
    return NextResponse.json({ error: 'Erro ao eliminar registo DNS' }, { status: 500 });
  }
}
