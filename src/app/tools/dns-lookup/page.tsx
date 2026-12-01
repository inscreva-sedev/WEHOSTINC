import type { Metadata } from 'next';
import DomainToolsWorkspace from '@/components/tools/DomainToolsWorkspace';
import { buildDomainToolMetadata } from '@/lib/domainTools/seoMeta';

export const metadata: Metadata = buildDomainToolMetadata({
  path: '/tools/dns-lookup',
  title: 'DNS Lookup — Consultar Registos A, AAAA, MX, TXT, CNAME, NS | WEHOSTHERE',
  description:
    'Verifique em tempo real os registos DNS de qualquer domínio: A, AAAA, MX, CNAME, TXT, NS, SOA, CAA e SRV com TTL e prioridade.',
  keywords: [
    'dns lookup',
    'consultar registos dns',
    'verificar mx',
    'verificar txt spf',
    'dns checker',
    'wehosthere',
  ],
});

export default function DnsLookupPage() {
  return (
    <DomainToolsWorkspace
      initialTool="dns"
      lockRouteCanonical
      pageTitle="DNS Record Lookup"
      pageSubtitle="Inspeciona registos A, AAAA, MX, CNAME, TXT, NS, SOA, CAA e SRV com valores de TTL e prioridade diretamente a partir de resolvedores DNS públicos e DNS-over-HTTPS."
    />
  );
}
