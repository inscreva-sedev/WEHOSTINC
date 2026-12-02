import type { Metadata } from 'next';
import DomainToolsWorkspace from '@/components/tools/DomainToolsWorkspace';
import { buildDomainToolMetadata } from '@/lib/domainTools/seoMeta';

export const metadata: Metadata = buildDomainToolMetadata({
  path: '/tools/ssl-checker',
  title: 'SSL Checker - Verificar Certificado SSL/TLS e Expiração | WEHOSTHERE',
  description:
    'Analise certificados SSL/TLS em tempo real: entidade emissora, data de emissão e expiração, domínios protegidos (SANs), validade e dias restantes.',
  keywords: [
    'ssl checker',
    'verificar certificado ssl',
    'testar https',
    'validade certificado tls',
    'ssl lookup',
    'wehosthere',
  ],
});

export default function SslCheckerPage() {
  return (
    <DomainToolsWorkspace
      initialTool="ssl"
      lockRouteCanonical
      pageTitle="SSL / TLS Certificate Checker"
      pageSubtitle="Estabelece ligação TLS direta ao servidor para inspecionar o emissor, datas de emissão/expiração, domínios SAN protegidos, cadeia de confiança e dias restantes."
    />
  );
}
