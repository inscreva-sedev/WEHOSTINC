import type { Metadata } from 'next';
import DomainToolsWorkspace from '@/components/tools/DomainToolsWorkspace';
import { buildDomainToolMetadata } from '@/lib/domainTools/seoMeta';

export const metadata: Metadata = buildDomainToolMetadata({
  path: '/tools/nameserver-lookup',
  title: 'Nameserver Lookup — Consultar Servidores DNS de Domínios | WEHOSTHERE',
  description:
    'Identifique os Nameservers (NS) de qualquer domínio, os endereços IP associados, o estado de resolução e registos A/AAAA/MX/SOA relacionados.',
  keywords: [
    'nameserver lookup',
    'ns lookup',
    'consultar nameservers',
    'verificar dns domínio',
    'wehosthere',
  ],
});

export default function NameserverLookupPage() {
  return (
    <DomainToolsWorkspace
      initialTool="nameservers"
      lockRouteCanonical
      pageTitle="Nameserver Lookup"
      pageSubtitle="Identifica os servidores DNS autoritativos de qualquer domínio, resolve os respetivos IPs IPv4/IPv6 e testa o estado real de resolução."
    />
  );
}
