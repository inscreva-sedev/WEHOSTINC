import dns from 'dns/promises';
import {
  getAgentCatalog,
  buildAgentCheckoutLink,
  getAgentOrderStatus,
} from '@/lib/agentCommerce';
import { getDomainPrice, sanitizeDomainName } from '@/lib/domains';
import { extractRegistrableDomain } from '@/lib/domainTools/validators';

export interface WhatsAppToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, any>;
    required?: string[];
  };
}

export const WHATSAPP_AGENT_TOOLS: WhatsAppToolDefinition[] = [
  {
    name: 'consultar_catalogo',
    description:
      'Consulta preços atualizados e especificações de hospedagem, domínios ou produtos da loja WEHOSTHERE.',
    parameters: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['all', 'hosting', 'domains', 'store'],
          description: 'Categoria a consultar: all, hosting, domains ou store.',
        },
        query: {
          type: 'string',
          description: 'Termo de filtro opcional (ex: "pro", ".co.mz", "router").',
        },
      },
    },
  },
  {
    name: 'verificar_dominio',
    description:
      'Verifica em tempo real se um nome de domínio (ex: empresa.co.mz ou loja.com) está disponível para registo e informa o preço anual.',
    parameters: {
      type: 'object',
      properties: {
        domain: {
          type: 'string',
          description: 'Nome completo do domínio a verificar (ex: minhaempresa.co.mz).',
        },
      },
      required: ['domain'],
    },
  },
  {
    name: 'gerar_link_checkout',
    description:
      'Gera um link direto e seguro de pagamento (M-Pesa, e-Mola, Visa/Mastercard) para contratar hospedagem, domínio ou produto da loja.',
    parameters: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['hosting', 'domain', 'store'],
          description: 'Tipo de item: hosting, domain ou store.',
        },
        planId: {
          type: 'string',
          description: 'ID do plano de hospedagem (basic, pro, enterprise, website_creation).',
        },
        domain: {
          type: 'string',
          description: 'Domínio completo (opcional para hosting, obrigatório para domain).',
        },
        billingCycle: {
          type: 'string',
          enum: ['monthly', 'annual'],
          description: 'Ciclo de faturação (monthly ou annual).',
        },
        productId: {
          type: 'string',
          description: 'ID ou slug do produto da loja (quando type=store).',
        },
      },
      required: ['type'],
    },
  },
  {
    name: 'consultar_pedido',
    description:
      'Consulta o estado de um pedido ou pagamento pelo código/referência fornecido pelo cliente.',
    parameters: {
      type: 'object',
      properties: {
        reference: {
          type: 'string',
          description: 'Código ou referência do pedido.',
        },
      },
      required: ['reference'],
    },
  },
  {
    name: 'transferir_para_humano',
    description:
      'Transfere o atendimento para um agente humano da equipa WEHOSTHERE quando o cliente solicitar ou quando o caso exigir intervenção manual.',
    parameters: {
      type: 'object',
      properties: {
        reason: {
          type: 'string',
          description: 'Motivo resumido da transferência para a equipa.',
        },
      },
      required: ['reason'],
    },
  },
];

async function checkDomainQuick(rawDomain: string) {
  const cleanDomain = extractRegistrableDomain(rawDomain);
  if (!cleanDomain || !cleanDomain.includes('.')) {
    return {
      success: false,
      error: 'Informe um domínio válido com extensão (ex: empresa.co.mz ou empresa.com).',
    };
  }

  const { extension } = sanitizeDomainName(cleanDomain);
  const priceMzn = getDomainPrice(extension);

  try {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  } catch {
    // ignore
  }

  let isTaken = false;
  try {
    const records = await Promise.race([
      dns.resolve4(cleanDomain),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500)),
    ]);
    if (Array.isArray(records) && records.length > 0) isTaken = true;
  } catch (err: any) {
    if (err?.code === 'ENODATA' || err?.code === 'ESERVFAIL') isTaken = true;
  }

  if (!isTaken) {
    try {
      const ns = await Promise.race([
        dns.resolveNs(cleanDomain),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500)),
      ]);
      if (Array.isArray(ns) && ns.length > 0) isTaken = true;
    } catch (err: any) {
      if (err?.code === 'ENODATA' || err?.code === 'ESERVFAIL') isTaken = true;
    }
  }

  return {
    success: true,
    domain: cleanDomain,
    extension,
    available: !isTaken,
    priceAnnualMzn: priceMzn,
    note: isTaken
      ? `O domínio ${cleanDomain} já parece estar registado.`
      : `O domínio ${cleanDomain} está aparentemente disponível! Preço anual: ${priceMzn.toLocaleString('pt-MZ')} MT/ano.`,
  };
}

export async function executeWhatsAppTool(
  name: string,
  args: Record<string, any>
): Promise<{ result: any; handoffReason?: string }> {
  try {
    switch (name) {
      case 'consultar_catalogo': {
        const catalog = await getAgentCatalog({
          category: args?.category || 'all',
          query: args?.query || '',
        });
        return {
          result: {
            merchant: catalog.merchant,
            counts: catalog.counts,
            catalog: {
              hosting: catalog.catalog.hosting,
              domains: catalog.catalog.domains.slice(0, 15),
              store: catalog.catalog.store.slice(0, 12),
            },
          },
        };
      }
      case 'verificar_dominio': {
        const res = await checkDomainQuick(String(args?.domain || ''));
        return { result: res };
      }
      case 'gerar_link_checkout': {
        const res = await buildAgentCheckoutLink({
          type: args?.type || 'hosting',
          planId: args?.planId,
          domain: args?.domain,
          billingCycle: args?.billingCycle,
          productId: args?.productId,
        });
        return { result: res };
      }
      case 'consultar_pedido': {
        const res = await getAgentOrderStatus(String(args?.reference || ''));
        return { result: res };
      }
      case 'transferir_para_humano': {
        const reason = String(args?.reason || 'Solicitado pelo cliente').trim();
        return {
          result: {
            success: true,
            transferred: true,
            reason,
          },
          handoffReason: reason,
        };
      }
      default:
        return { result: { error: `Ferramenta desconhecida: ${name}` } };
    }
  } catch (err: any) {
    return { result: { error: err?.message || 'Erro ao executar ferramenta.' } };
  }
}
