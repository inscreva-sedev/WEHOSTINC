import type { Metadata } from 'next';
import DomainToolsWorkspace from '@/components/tools/DomainToolsWorkspace';
import { buildDomainToolMetadata } from '@/lib/domainTools/seoMeta';

export const metadata: Metadata = buildDomainToolMetadata({
  path: '/tools/developer-tools',
  title: 'Developer Tools — JSON, JWT, Base64, URL, Hash MD5/SHA-256 & Regex | WEHOSTHERE',
  description:
    'Utilitários rápidos para programadores diretamente no navegador: formatador JSON, JWT Decoder, Base64, URL Encode/Decode, UUID v4, Timestamp Unix, MD5/SHA-256 e Regex.',
  keywords: ['json formatter', 'jwt decoder', 'base64', 'hash sha256', 'regex tester', 'wehosthere'],
});

export default function DeveloperToolsPage() {
  return (
    <DomainToolsWorkspace
      initialTool="developer"
      lockRouteCanonical
      pageTitle="Developer Utilities"
      pageSubtitle="Conjunto de ferramentas práticas (JSON, JWT, Base64, URL, Timestamp, UUID, Hash MD5/SHA-256 e Regex) processadas localmente no seu navegador."
    />
  );
}
