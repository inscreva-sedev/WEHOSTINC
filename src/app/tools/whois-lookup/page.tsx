import type { Metadata } from 'next';
import DomainToolsWorkspace from '@/components/tools/DomainToolsWorkspace';
import { buildDomainToolMetadata } from '@/lib/domainTools/seoMeta';

export const metadata: Metadata = buildDomainToolMetadata({
  path: '/tools/whois-lookup',
  title: 'WHOIS / RDAP Lookup - Consultar Registo de Domínios | WEHOSTHERE',
  description:
    'Consulte registrar, datas de criação e expiração, estados EPP, nameservers e dados RDAP/WHOIS de qualquer domínio (.com, .co.mz, .org, .net e mais).',
  keywords: [
    'whois lookup',
    'rdap lookup',
    'consultar domínio',
    'quem registou domínio',
    'whois moçambique',
    'wehosthere',
  ],
});

export default function WhoisLookupPage() {
  return (
    <DomainToolsWorkspace
      initialTool="whois"
      lockRouteCanonical
      pageTitle="WHOIS & RDAP Domain Lookup"
      pageSubtitle="Verifica informações oficiais de registo, registrar responsável, datas de criação/expiração, nameservers e proteção de privacidade usando IANA RDAP com fallback WHOIS."
    />
  );
}
