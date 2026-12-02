import type { Metadata } from 'next';
import DomainToolsWorkspace from '@/components/tools/DomainToolsWorkspace';
import { buildDomainToolMetadata } from '@/lib/domainTools/seoMeta';

export const metadata: Metadata = buildDomainToolMetadata({
  path: '/tools/domain-health',
  title: 'Domain Health Dashboard - Auditoria DNS, SSL, Email & Segurança | WEHOSTHERE',
  description:
    'Avalie a saúde completa de qualquer domínio com pontuação 0–100, análise DNS, SSL/TLS, SPF/DKIM/DMARC, headers HTTP, DNSSEC, Assistente IA e relatório PDF.',
  keywords: ['domain health', 'auditoria domínio', 'health score', 'diagnostico dns ssl', 'wehosthere'],
});

export default function DomainHealthPage() {
  return (
    <DomainToolsWorkspace
      initialTool="health"
      lockRouteCanonical
      pageTitle="Domain Health Dashboard"
      pageSubtitle="Executa numa única auditoria verificações reais de DNS, SSL/TLS, autenticação de e-mail, disponibilidade HTTP, cabeçalhos de segurança e DNSSEC com score transparente de 0 a 100."
    />
  );
}
