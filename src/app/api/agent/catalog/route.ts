import { NextRequest, NextResponse } from 'next/server';
import { getAgentCatalog } from '@/lib/agentCommerce';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get('category') || 'all';
    const query = searchParams.get('q') || searchParams.get('query') || '';

    const data = await getAgentCatalog({ category, query });

    return NextResponse.json(
      { success: true, ...data },
      {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
        },
      }
    );
  } catch (error) {
    console.error('[Agent Catalog API Error]:', error);
    return NextResponse.json(
      { success: false, error: 'Erro ao carregar o catálogo WEHOSTHERE.' },
      { status: 500 }
    );
  }
}
