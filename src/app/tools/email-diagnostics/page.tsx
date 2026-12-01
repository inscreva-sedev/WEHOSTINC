import type { Metadata } from 'next';
import DomainToolsWorkspace from '@/components/tools/DomainToolsWorkspace';
import { buildDomainToolMetadata } from '@/lib/domainTools/seoMeta';

export const metadata: Metadata = buildDomainToolMetadata({
  path: '/tools/email-diagnostics',
  title: 'Email Diagnostics — Verificar MX, SPF, DKIM, DMARC & SMTP | WEHOSTHERE',
  description:
    'Analise entregabilidade de e-mail corporativo: registos MX, validação SPF, seletores DKIM, política DMARC e teste SMTP/STARTTLS.',
  keywords: ['spf checker', 'dkim checker', 'dmarc checker', 'mx lookup', 'teste smtp', 'wehosthere'],
});

export default function EmailDiagnosticsPage() {
  return (
    <DomainToolsWorkspace
      initialTool="email"
      lockRouteCanonical
      pageTitle="Email Deliverability & Security Diagnostics"
      pageSubtitle="Verifica registos MX, SPF, DKIM, DMARC, Reverse DNS e handshake SMTP/STARTTLS para detetar falhas de entrega e spoofing."
    />
  );
}
