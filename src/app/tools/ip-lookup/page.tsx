import type { Metadata } from 'next';
import DomainToolsWorkspace from '@/components/tools/DomainToolsWorkspace';
import { buildDomainToolMetadata } from '@/lib/domainTools/seoMeta';

export const metadata: Metadata = buildDomainToolMetadata({
  path: '/tools/ip-lookup',
  title: 'IP Lookup — Consultar Endereço IPv4/IPv6, ASN, ISP & Geolocalização | WEHOSTHERE',
  description:
    'Consulte detalhes completos de qualquer endereço IPv4 ou IPv6: país, região, organização, ISP, ASN, prefixo CIDR e dados públicos RDAP.',
  keywords: [
    'ip lookup',
    'whois ip',
    'consultar ip',
    'verificar asn',
    'geolocalização ip',
    'wehosthere',
  ],
});

export default function IpLookupPage() {
  return (
    <DomainToolsWorkspace
      initialTool="ip"
      lockRouteCanonical
      pageTitle="IPv4 & IPv6 Address Lookup"
      pageSubtitle="Consulta país, região, organização, ISP, ASN, prefixo CIDR e registo público RIR/RDAP para qualquer endereço IPv4 ou IPv6."
    />
  );
}
