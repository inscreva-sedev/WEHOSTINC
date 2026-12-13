import { NextResponse } from 'next/server';
import { getConfiguredDnsProvider } from '@/lib/dnsProviders/base';

// GET - nameservers públicos do provider DNS configurado (sem auth)
export async function GET() {
  const provider = getConfiguredDnsProvider();
  return NextResponse.json({
    success: true,
    provider: provider ? provider.getProviderType() : null,
    nameservers: provider ? provider.getNameservers() : [],
  });
}
