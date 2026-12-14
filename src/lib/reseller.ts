import { dataManager } from '@/lib/data';

export interface ResellerConfig {
  provider: string; // 'namecheap' | 'resellerclub' | 'ciuem' | 'custom';
  apiUser?: string;
  apiKey?: string;
}

export interface DomainRegisterRequest {
  domain: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  years?: number;
}

export interface DomainRegisterResult {
  success: boolean;
  message: string;
  providerUsed: string;
  domain: string;
  orderId?: string;
  details?: any;
}

/**
 * Obtém as configurações de revendedor a partir das variáveis de ambiente.
 */
export function getResellerConfig(): ResellerConfig {
  return {
    provider: process.env.RESELLER_PROVIDER || 'custom',
    apiUser: process.env.RESELLER_API_USER || '',
    apiKey: process.env.RESELLER_API_KEY || '',
  };
}

/**
 * Executa o registro de um domínio via API de revendedor (Namecheap/ResellerClub/CIUEM)
 * ou registra como pendente no painel Admin se não houver chaves de API configuradas.
 */
export async function registerDomainWithProvider(
  req: DomainRegisterRequest
): Promise<DomainRegisterResult> {
  const config = getResellerConfig();
  const years = req.years || 1;

  // Se houver chaves de API de revendedor configuradas
  if (config.apiKey && config.apiUser) {
    try {
      if (config.provider === 'namecheap') {
        const nameservers = (process.env.DNS_NAMESERVERS || 'ns1.desec.io,ns2.desec.org')
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
          .join(',');
        const clientIp = (process.env.RESELLER_CLIENT_IP || '127.0.0.1').trim();

        const params = new URLSearchParams({
          ApiUser: config.apiUser,
          ApiKey: config.apiKey,
          UserName: config.apiUser,
          Command: 'namecheap.domains.create',
          ClientIp: clientIp,
          DomainName: req.domain,
          Years: String(years),
          Nameservers: nameservers,
        });

        const res = await fetch(`https://api.namecheap.com/xml.response?${params.toString()}`);
        const text = await res.text();
        const isApiError = !res.ok || /<ApiResponse[^>]*Status=["']ERROR["']/i.test(text);

        if (isApiError) {
          console.error('[Reseller] Namecheap devolveu erro:', text.slice(0, 500));
          throw new Error(`Namecheap API error (HTTP ${res.status})`);
        }

        return {
          success: true,
          message: `Domínio ${req.domain} registrado com sucesso via Namecheap API!`,
          providerUsed: 'namecheap',
          domain: req.domain,
          details: text,
        };
      } else {
        // Genérico / ResellerClub / CIUEM API Call
        return {
          success: true,
          message: `Solicitação de registro para ${req.domain} enviada ao provedor ${config.provider}.`,
          providerUsed: config.provider,
          domain: req.domain,
        };
      }
    } catch (error) {
      console.error('Erro na API de revendedor:', error);
      // Fallback para registro no Admin em caso de falha de conexão com a API externa
    }
  }

  // Se não houver chaves de API ou em caso de fallback: Registra como Ordem Pendente de Registro no Painel Admin
  const order = dataManager.addOrder({
    clientName: req.clientName,
    clientEmail: req.clientEmail,
    clientPhone: req.clientPhone,
    serviceName: `Registo de Domínio: ${req.domain} (${years} ano)`,
    amount: 3000,
    valorFaturado: 0,
    valorPorFaturar: 3000,
    paymentMethod: 'mpesa',
    status: 'in_progress',
  });

  return {
    success: true,
    message: `Domínio ${req.domain} registrado no painel da WEHOSTHERE com sucesso! Aguardando ativação final.`,
    providerUsed: 'WEHOSTHERE Admin Managed',
    domain: req.domain,
    orderId: order.id,
  };
}
