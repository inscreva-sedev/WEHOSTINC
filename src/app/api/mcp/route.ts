import { NextRequest, NextResponse } from 'next/server';
import {
  AGENT_BASE_URL,
  buildAgentCheckoutLink,
  getAgentCatalog,
  getAgentOrderStatus,
} from '@/lib/agentCommerce';
import { checkDomainCommercialAvailability } from '@/lib/domainTools/availability';

export const dynamic = 'force-dynamic';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id',
};

const MCP_TOOLS = [
  {
    name: 'list_catalog',
    description:
      'Lista planos de hospedagem, preços de domínios (.co.mz, .com, etc.) e produtos da Loja WEHOSTHERE com stock e preços reais em MZN.',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['all', 'hosting', 'domains', 'store'],
          description: 'Categoria do catálogo a consultar (padrão: all).',
        },
        query: {
          type: 'string',
          description: 'Termo opcional para filtrar produtos, planos ou extensões.',
        },
      },
    },
  },
  {
    name: 'check_domain',
    description:
      'Verifica em tempo real a disponibilidade comercial e o preço oficial em MZN de um domínio (ex: minhaempresa.co.mz ou startup.com).',
    inputSchema: {
      type: 'object',
      properties: {
        domain: {
          type: 'string',
          description: 'Nome completo do domínio a verificar (ex: empresa.co.mz).',
        },
      },
      required: ['domain'],
    },
  },
  {
    name: 'create_checkout_link',
    description:
      'Gera um link seguro de checkout WEHOSTHERE (Agent-to-Human handoff) para hospedagem, domínio ou produto da Loja, com suporte opcional a código de afiliado (30% comissão) e cupão.',
    inputSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['hosting', 'domain', 'store'],
          description: 'Tipo de compra: hosting, domain ou store.',
        },
        planId: {
          type: 'string',
          description: 'ID do plano de hospedagem (ex: basic, pro, enterprise) quando type="hosting".',
        },
        domain: {
          type: 'string',
          description: 'Domínio completo (ex: empresa.co.mz) para type="domain" ou combinado com hosting.',
        },
        billingCycle: {
          type: 'string',
          enum: ['monthly', 'annual'],
          description: 'Ciclo de faturação para hospedagem (monthly ou annual).',
        },
        productId: {
          type: 'string',
          description: 'ID ou slug do produto da Loja quando type="store".',
        },
        affiliateCode: {
          type: 'string',
          description: 'Código de afiliado opcional para atribuição automática de comissão.',
        },
        coupon: {
          type: 'string',
          description: 'Código de cupão promocional opcional.',
        },
      },
      required: ['type'],
    },
  },
  {
    name: 'check_order_status',
    description:
      'Consulta o estado de pagamento e entrega de um pedido WEHOSTHERE pelo número de pedido ou referência (sem expor dados pessoais).',
    inputSchema: {
      type: 'object',
      properties: {
        orderRef: {
          type: 'string',
          description: 'ID ou referência do pedido/encomenda.',
        },
      },
      required: ['orderRef'],
    },
  },
];

function jsonRpcOk(id: any, result: any) {
  return NextResponse.json(
    { jsonrpc: '2.0', id: id ?? null, result },
    { headers: CORS_HEADERS }
  );
}

function jsonRpcError(id: any, code: number, message: string) {
  return NextResponse.json(
    { jsonrpc: '2.0', id: id ?? null, error: { code, message } },
    { status: 200, headers: CORS_HEADERS }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  return NextResponse.json(
    {
      name: 'WEHOSTHERE Agentic Commerce MCP Server',
      version: '1.0.0',
      protocol: 'MCP JSON-RPC 2.0 (Streamable HTTP)',
      endpoint: `${AGENT_BASE_URL}/api/mcp`,
      catalogEndpoint: `${AGENT_BASE_URL}/api/agent/catalog`,
      checkoutEndpoint: `${AGENT_BASE_URL}/api/agent/checkout-link`,
      manifest: `${AGENT_BASE_URL}/.well-known/agent.json`,
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    },
    { headers: CORS_HEADERS }
  );
}

export async function POST(request: NextRequest) {
  let payload: any;
  try {
    payload = await request.json();
  } catch {
    return jsonRpcError(null, -32700, 'Parse error: JSON inválido.');
  }

  const { id, method, params } = payload || {};

  if (method === 'initialize') {
    return jsonRpcOk(id, {
      protocolVersion: '2024-11-05',
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: {
        name: 'wehosthere-commerce-mcp',
        version: '1.0.0',
      },
    });
  }

  if (method === 'notifications/initialized' || method === 'ping') {
    return jsonRpcOk(id, {});
  }

  if (method === 'tools/list') {
    return jsonRpcOk(id, { tools: MCP_TOOLS });
  }

  if (method === 'tools/call') {
    const toolName = String(params?.name || '');
    const args = (params?.arguments && typeof params.arguments === 'object') ? params.arguments : {};

    try {
      let data: any;

      if (toolName === 'list_catalog') {
        data = await getAgentCatalog({
          category: typeof args.category === 'string' ? args.category : 'all',
          query: typeof args.query === 'string' ? args.query : '',
        });
      } else if (toolName === 'check_domain') {
        const rawDomain = String(args.domain || '').trim();
        if (!rawDomain) {
          return jsonRpcError(id, -32602, 'Parâmetro obrigatório em falta: domain');
        }
        const check = await checkDomainCommercialAvailability(rawDomain);
        data = {
          ...check,
          checkoutUrl: check.checkoutUrl.startsWith('http')
            ? check.checkoutUrl
            : `${AGENT_BASE_URL}${check.checkoutUrl}`,
        };
      } else if (toolName === 'create_checkout_link') {
        data = await buildAgentCheckoutLink({
          type: args.type,
          planId: args.planId,
          domain: args.domain,
          billingCycle: args.billingCycle,
          productId: args.productId,
          affiliateCode: args.affiliateCode,
          coupon: args.coupon,
        });
      } else if (toolName === 'check_order_status') {
        const orderRef = String(args.orderRef || '').trim();
        if (!orderRef) {
          return jsonRpcError(id, -32602, 'Parâmetro obrigatório em falta: orderRef');
        }
        data = await getAgentOrderStatus(orderRef);
      } else {
        return jsonRpcError(id, -32601, `Ferramenta desconhecida: ${toolName}`);
      }

      return jsonRpcOk(id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify(data, null, 2),
          },
        ],
        structuredContent: data,
        isError: data?.success === false,
      });
    } catch (err) {
      console.error(`[MCP Tool Error: ${toolName}]`, err);
      return jsonRpcError(id, -32603, 'Erro interno ao executar ferramenta MCP.');
    }
  }

  return jsonRpcError(id, -32601, `Método MCP não suportado: ${String(method || '')}`);
}
