import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import InvoiceModel from '@/lib/models/Invoice';
import { generateInvoicePdf } from '@/lib/invoiceGenerator';
import { getSessionUser, hasValidInternalAuth, isAdminRole } from '@/lib/serverAuth';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const isInternal = hasValidInternalAuth(req);
    const sessionUser = isInternal ? null : await getSessionUser(req);

    if (!isInternal && !sessionUser) {
      return NextResponse.json({ success: false, error: 'Não autorizado' }, { status: 401 });
    }

    await connectDB();

    const isAdmin = isInternal || isAdminRole(sessionUser?.role);
    const userEmail = (sessionUser?.email || '').toLowerCase().trim();

    const invoiceId = decodeURIComponent(params.id || '').trim();
    const escapedId = invoiceId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const invoice = await InvoiceModel.findOne({
      $or: [
        { id: invoiceId },
        { invoiceNumber: invoiceId },
        { id: { $regex: new RegExp(`^${escapedId}$`, 'i') } },
        { invoiceNumber: { $regex: new RegExp(`^${escapedId}$`, 'i') } }
      ]
    }).lean();
    
    if (!invoice || Array.isArray(invoice)) {
      return NextResponse.json({ success: false, error: 'Fatura não encontrada' }, { status: 404 });
    }

    // Verificar permissão: admin, chamada interna ou cliente dono da fatura
    const isOwner = Boolean(userEmail && invoice.customerEmail?.toLowerCase().trim() === userEmail);
    if (!isAdmin && !isOwner) {
      return NextResponse.json({ success: false, error: 'Não autorizado' }, { status: 403 });
    }

    // Gerar PDF
    const pdfBase64 = await generateInvoicePdf({
      invoiceNumber: invoice.invoiceNumber,
      invoiceRef: invoice.id,
      customerName: invoice.customerName,
      customerEmail: invoice.customerEmail,
      customerPhone: invoice.customerPhone,
      issuedAt: invoice.issuedAt,
      servicePeriodStart: invoice.servicePeriodStart,
      servicePeriodEnd: invoice.servicePeriodEnd,
      dueDate: invoice.dueDate,
      status: invoice.status,
      paymentMethod: invoice.paymentMethod,
      items: invoice.items as any,
      subtotal: invoice.subtotal,
      discount: invoice.discount,
      total: invoice.total,
      currency: invoice.currency,
      notes: invoice.notes
    });

    // Converter base64 para buffer
    const pdfBuffer = Buffer.from(pdfBase64, 'base64');

    // Retornar PDF
    return new NextResponse(pdfBuffer, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="Fatura-${invoice.invoiceNumber}.pdf"`,
        'Content-Length': pdfBuffer.length.toString()
      }
    });
  } catch (e) {
    console.error('[API/invoices/pdf] Erro ao gerar PDF:', e);
    return NextResponse.json({ success: false, error: 'Erro ao gerar PDF' }, { status: 500 });
  }
}
