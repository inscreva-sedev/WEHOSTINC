import type { Metadata } from 'next';
import DomainToolsWorkspace from '@/components/tools/DomainToolsWorkspace';
import { buildDomainToolMetadata } from '@/lib/domainTools/seoMeta';

export const metadata: Metadata = buildDomainToolMetadata({
  path: '/tools',
  title: 'Domain Tools - WHOIS, RDAP, DNS, IP, SSL & Website Checker | WEHOSTHERE',
  description:
    'Ferramentas gratuitas da WEHOSTHERE para consultar WHOIS/RDAP, registos DNS (A, AAAA, MX, CNAME, TXT, NS, SOA, CAA, SRV), IP, Nameservers, HTTP e certificados SSL/TLS.',
  keywords: [
    'domain tools',
    'whois lookup',
    'rdap lookup',
    'dns lookup',
    'ip lookup',
    'ssl checker',
    'nameserver lookup',
    'website checker',
    'wehosthere',
  ],
});

export default function DomainToolsHomePage() {
  return (
    <DomainToolsWorkspace
      initialTool="whois"
      pageTitle="WeHostHere Domain Tools"
      pageSubtitle="Central de diagnóstico técnico de domínios, DNS, endereços IP, Nameservers, disponibilidade HTTP e certificados SSL/TLS - tudo em infraestrutura própria."
    />
  );
}
