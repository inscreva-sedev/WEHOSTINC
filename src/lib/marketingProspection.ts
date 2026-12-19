export type LeadEmailProvider = 'gmail' | 'yahoo' | 'hotmail' | 'outlook' | 'corporativo' | 'outro';
export type LeadPriority = 'alta' | 'media' | 'baixa';
export type LeadStatus =
  | 'aguarda_validacao'
  | 'validado'
  | 'contactado'
  | 'respondeu'
  | 'convertido'
  | 'opt_out';

export interface ParsedLeadInput {
  companyName: string;
  email: string;
  contactName: string;
  sector: string;
  priority: LeadPriority;
  emailProvider: LeadEmailProvider;
  suggestedDomain: string;
  suggestedEmail: string;
}

export interface ProspectionTemplate {
  id: string;
  name: string;
  badge: string;
  subject: string;
  body: string;
}

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

const HIGH_PRIORITY_SECTORS = [
  'tecnologia',
  'engenharia',
  'consultoria',
  'imobiliária',
  'imobiliaria',
  'construção',
  'construcao',
  'informática',
  'informatica',
  'serviços empresariais',
  'servicos empresariais',
  'serviços / it',
  'servicos / it',
  'projectos',
  'projetos',
  'turismo',
  'comunicação',
  'comunicacao',
];

const LOW_PRIORITY_SECTORS = ['limpeza', 'serralharia', 'papelaria'];

export function detectEmailProvider(email: string): LeadEmailProvider {
  const domain = (email.split('@')[1] || '').toLowerCase().trim();
  if (domain === 'gmail.com' || domain === 'googlemail.com') return 'gmail';
  if (domain.startsWith('yahoo.')) return 'yahoo';
  if (domain.startsWith('hotmail.') || domain.startsWith('live.')) return 'hotmail';
  if (domain.startsWith('outlook.') || domain === 'msn.com') return 'outlook';
  if (domain && domain.includes('.')) return 'corporativo';
  return 'outro';
}

export function suggestCorporateDomain(companyName: string): string {
  const cleaned = companyName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(lda|ltda|ltd|sa|s\.a|sarl|inc|corp|corporation|pvt|e\.i)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();

  const stopWords = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'para', 'com', 'a', 'o']);
  const tokens = cleaned
    .split(/\s+/)
    .filter((t) => t.length > 0 && !stopWords.has(t));

  let slug = tokens.slice(0, 2).join('');
  if (!slug || slug.length < 3) {
    slug = tokens.join('') || 'suaempresa';
  }
  if (slug.length > 22) {
    slug = slug.slice(0, 22);
  }

  return `${slug}.co.mz`;
}

export function suggestCorporateEmail(companyName: string, domain?: string): string {
  const targetDomain = domain || suggestCorporateDomain(companyName);
  return `geral@${targetDomain}`;
}

export function inferCommercialPriority(sector: string, provider: LeadEmailProvider): LeadPriority {
  const normalized = sector.toLowerCase().trim();
  if (HIGH_PRIORITY_SECTORS.some((s) => normalized.includes(s))) {
    return 'alta';
  }
  if (LOW_PRIORITY_SECTORS.some((s) => normalized.includes(s))) {
    return provider === 'gmail' ? 'media' : 'baixa';
  }
  return 'media';
}

/**
 * Faz o parse flexível de listas coladas (TSV/Excel, CSV, ponto-e-vírgula ou texto simples).
 * Suporta diretamente tabelas do tipo:
 * "01\tARTSOFT Tecnologia e Inovação\tartsoftmoz@gmail.com\tTecnologia"
 */
export function parseLeadsText(rawText: string): {
  leads: ParsedLeadInput[];
  duplicatesRemoved: number;
  skippedLines: number;
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const seenEmails = new Set<string>();
  const leads: ParsedLeadInput[] = [];
  let duplicatesRemoved = 0;
  let skippedLines = 0;

  for (const line of lines) {
    const emailMatch = line.match(EMAIL_REGEX);
    if (!emailMatch) {
      skippedLines++;
      continue;
    }

    const email = emailMatch[0].toLowerCase().trim();
    if (seenEmails.has(email)) {
      duplicatesRemoved++;
      continue;
    }

    // Detectar separador predominante
    let parts: string[];
    if (line.includes('\t')) {
      parts = line.split('\t').map((p) => p.trim());
    } else if (line.includes(';')) {
      parts = line.split(';').map((p) => p.trim());
    } else if (line.includes(',')) {
      // Cuidado com "Quality Service, Lda" em CSV: só separar por vírgula se o email estiver isolado numa coluna
      const commaParts = line.split(',').map((p) => p.trim());
      parts = commaParts;
    } else if (line.includes(' - ')) {
      parts = line.split(' - ').map((p) => p.trim());
    } else {
      parts = [line];
    }

    const emailIndex = parts.findIndex((p) => EMAIL_REGEX.test(p));
    let companyName = '';
    let sector = 'Geral';
    const contactName = '';

    if (parts.length >= 2 && emailIndex >= 0) {
      // Remover coluna inicial se for apenas número de ordem (ex.: "01", "1", "01.")
      const beforeEmail = parts
        .slice(0, emailIndex)
        .filter((p) => p && !/^\d+\.?$/.test(p));
      const afterEmail = parts
        .slice(emailIndex + 1)
        .filter((p) => p && !/^\d+\.?$/.test(p));

      if (beforeEmail.length > 0) {
        companyName = beforeEmail.join(', ');
      }
      if (afterEmail.length > 0) {
        sector = afterEmail[0];
      }
    }

    if (!companyName) {
      // Fallback: derivar nome amigável a partir do prefixo do e-mail
      const prefix = email.split('@')[0].replace(/[._-]+/g, ' ').trim();
      companyName = prefix
        .split(' ')
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
        .join(' ');
    }

    const emailProvider = detectEmailProvider(email);
    const suggestedDomain = suggestCorporateDomain(companyName);
    const suggestedEmail = suggestCorporateEmail(companyName, suggestedDomain);
    const priority = inferCommercialPriority(sector, emailProvider);

    seenEmails.add(email);
    leads.push({
      companyName,
      email,
      contactName,
      sector: sector || 'Geral',
      priority,
      emailProvider,
      suggestedDomain,
      suggestedEmail,
    });
  }

  return { leads, duplicatesRemoved, skippedLines };
}

export const DEFAULT_MARKETING_FROM = 'info@wehosthere.com';
export const WHATSAPP_NUMBER = '258848335618';

export function buildWhatsAppLink(companyName?: string): string {
  const company = (companyName || '').trim();
  const message = company
    ? `Olá WEHOSTHERE, recebi o vosso e-mail para a ${company} e gostaria de saber mais sobre os serviços de e-mail corporativo, domínio e desenvolvimento de plataformas.`
    : 'Olá WEHOSTHERE, recebi o vosso e-mail e gostaria de saber mais sobre os serviços de e-mail corporativo, domínio e desenvolvimento de plataformas.';
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

export function renderMarketingTemplate(
  template: string,
  lead: {
    companyName: string;
    email: string;
    sector?: string;
    suggestedDomain?: string;
    suggestedEmail?: string;
    contactName?: string;
  }
): string {
  const domain = lead.suggestedDomain || suggestCorporateDomain(lead.companyName);
  const corpEmail = lead.suggestedEmail || suggestCorporateEmail(lead.companyName, domain);
  const nextYear = String(new Date().getFullYear() + 1);

  const vars: Record<string, string> = {
    '{{nome_empresa}}': lead.companyName || 'sua empresa',
    '{{email_atual}}': lead.email || '',
    '{{sector}}': lead.sector || 'o seu sector',
    '{{sugestao_dominio}}': domain,
    '{{sugestao_email}}': corpEmail,
    '{{nome_contacto}}': lead.contactName || `Equipa ${lead.companyName}`,
    '{{ano_proximo}}': nextYear,
    '{{link_whatsapp}}': buildWhatsAppLink(lead.companyName),
  };

  let output = template;
  for (const [key, value] of Object.entries(vars)) {
    output = output.split(key).join(value);
  }
  return output;
}

export const DEFAULT_PROSPECTION_TEMPLATES: ProspectionTemplate[] = [
  {
    id: 'dezembro_completo',
    name: 'Campanha Dezembro - E-mail Corporativo, Domínio & Plataformas',
    badge: 'Recomendado',
    subject: '{{nome_empresa}}: comece {{ano_proximo}} com e-mail corporativo ({{sugestao_email}})',
    body: `Olá equipa da {{nome_empresa}},

Esperamos que estejam a ter um excelente fecho de ano no sector de {{sector}}.

Notámos que a {{nome_empresa}} ainda utiliza um endereço gratuito ({{email_atual}}) na comunicação externa. Hoje, quando um cliente ou parceiro recebe uma proposta de um e-mail profissional como {{sugestao_email}}, a perceção de credibilidade e confiança aumenta imediatamente.

Na WEHOSTHERE, ajudamos empresas em Moçambique a profissionalizar a sua presença digital de ponta a ponta:

• Domínio próprio ({{sugestao_dominio}} ou .com) registado em nome da vossa empresa
• E-mails corporativos profissionais (geral@, comercial@, financeiro@) com webmail rápido e seguro
• Desenvolvimento de websites e plataformas digitais à medida para atrair e converter mais clientes

Como estamos em dezembro, preparámos condições especiais de arranque para que a {{nome_empresa}} entre em {{ano_proximo}} com imagem corporativa completa e sem complicações técnicas - tratamos de toda a configuração por vós.

Podemos enviar-vos uma proposta simples (ou marcar uma chamada de 10 minutos) esta semana? Basta responder a este e-mail ou clicar no botão do WhatsApp abaixo.

Com os melhores cumprimentos,
Equipa Comercial - WEHOSTHERE
https://www.wehosthere.com`,
  },
  {
    id: 'curto_direto_gmail',
    name: 'Abordagem Curta 1-para-1 (Alta taxa de resposta)',
    badge: 'Curto & Direto',
    subject: 'Sugestão rápida para a {{nome_empresa}} ({{sugestao_dominio}})',
    body: `Olá equipa da {{nome_empresa}},

Tudo bem?

Reparei que comunicam através de {{email_atual}}. Já consideraram passar para um e-mail corporativo com o vosso próprio domínio, como {{sugestao_email}}?

Na WEHOSTHERE configuramos o domínio, as contas de e-mail corporativo e, caso precisem, o vosso site ou plataforma digital em poucos dias - com suporte local em Moçambique.

Se fizer sentido preparar esta melhoria ainda antes de {{ano_proximo}}, respondam a este e-mail com "SIM" ou cliquem no botão do WhatsApp abaixo para falar connosco e envio os valores e opções sem compromisso.

Abraço,
Equipa WEHOSTHERE
https://www.wehosthere.com`,
  },
  {
    id: 'followup_7dias',
    name: 'Follow-up Educado (5–7 dias depois)',
    badge: 'Follow-up',
    subject: 'Re: E-mail corporativo e presença digital para {{nome_empresa}}',
    body: `Olá novamente, equipa da {{nome_empresa}},

Enviei uma mensagem há alguns dias sobre a possibilidade de configurarmos o domínio {{sugestao_dominio}}, e-mails corporativos ({{sugestao_email}}) e/ou uma plataforma digital para a {{nome_empresa}}.

Sei que dezembro é um mês corrido, por isso só queria confirmar se este tema faz sentido para os vossos planos de {{ano_proximo}} ou se preferem que retomemos o contacto em janeiro.

Fico ao dispor caso queiram ver um orçamento rápido - podem responder a este e-mail ou clicar no botão do WhatsApp abaixo.

    Com os melhores cumprimentos,
Equipa Comercial - WEHOSTHERE
https://www.wehosthere.com`,
  },
  {
    id: 'visual_3_imagens',
    name: 'Campanha Visual - 3 Imagens (Domínio, E-mail & Website)',
    badge: 'Visual',
    subject: '{{nome_empresa}}: Domínio, E-mail Corporativo e Website para {{ano_proximo}}',
    body: `Olá equipa da {{nome_empresa}},

Queremos ajudar a {{nome_empresa}} a entrar em {{ano_proximo}} com uma imagem digital profissional: passando de {{email_atual}} para {{sugestao_email}}, com domínio próprio ({{sugestao_dominio}}) e website ou plataforma à medida.

Veja abaixo os nossos 3 serviços principais e clique no botão do WhatsApp se quiser receber uma proposta rápida.

Com os melhores cumprimentos,
Equipa Comercial - WEHOSTHERE`,
  },
];

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Gera HTML limpo e leve (estilo carta profissional B2B) para maximizar entrega na aba Principal do Gmail.
 */
export function buildMarketingEmailHtml(opts: {
  bodyText: string;
  unsubscribeUrl: string;
  siteUrl?: string;
  whatsappUrl?: string;
  includeVisualGallery?: boolean;
}): string {
  const siteUrl = opts.siteUrl || 'https://www.wehosthere.com';
  const paragraphs = opts.bodyText
    .split(/\n{2,}/)
    .map((block) => {
      const escaped = escapeHtml(block.trim()).replace(/\n/g, '<br/>');
      return `<p style="margin:0 0 14px 0;color:#1f2937;font-size:15px;line-height:1.65;">${escaped}</p>`;
    })
    .join('');

  const visualGalleryBlock = opts.includeVisualGallery
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 16px 0;border-collapse:collapse;">
        <tr>
          <td width="33.33%" valign="top" style="padding:4px;">
            <a href="${siteUrl}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:block;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;background:#f9fafb;">
              <img src="${siteUrl}/anexos/Wehosthere-1.png" alt="Domínio e Hospedagem WEHOSTHERE" style="width:100%;height:auto;display:block;" />
              <div style="padding:8px 6px;font-size:11px;font-weight:700;color:#111827;text-align:center;">Domínio &amp; Site</div>
            </a>
          </td>
          <td width="33.33%" valign="top" style="padding:4px;">
            <a href="${siteUrl}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:block;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;background:#f9fafb;">
              <img src="${siteUrl}/anexos/Wehosthere-2.png" alt="E-mail Corporativo WEHOSTHERE" style="width:100%;height:auto;display:block;" />
              <div style="padding:8px 6px;font-size:11px;font-weight:700;color:#111827;text-align:center;">E-mail Corporativo</div>
            </a>
          </td>
          <td width="33.33%" valign="top" style="padding:4px;">
            <a href="${siteUrl}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:block;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;background:#f9fafb;">
              <img src="${siteUrl}/anexos/Wehosthere-3.png" alt="Criação de Websites WEHOSTHERE" style="width:100%;height:auto;display:block;" />
              <div style="padding:8px 6px;font-size:11px;font-weight:700;color:#111827;text-align:center;">Websites</div>
            </a>
          </td>
        </tr>
      </table>`
    : '';

  const whatsappBlock = opts.whatsappUrl
    ? `<div style="margin:22px 0 8px 0;">
        <a href="${opts.whatsappUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;background-color:#16a34a;color:#ffffff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:600;">Falar no WhatsApp: +258 84 833 5618</a>
      </div>`
    : '';

  return `
    <div style="font-family:'Segoe UI',Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;color:#1f2937;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
      <div style="background:#fcfdf9;border-bottom:1px solid #e5e7eb;">
        <img src="https://www.wehosthere.com/socialbanner.jpg" alt="WEHOSTHERE" style="width:100%;max-width:100%;height:auto;display:block;" />
      </div>

      <div style="padding:24px 24px 20px 24px;">
        <div>
          ${paragraphs}
        </div>

        ${visualGalleryBlock}

        ${whatsappBlock}

        <div style="margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;line-height:1.5;">
          <p style="margin:0 0 6px 0;">Enviado pela equipa comercial da <a href="${siteUrl}" style="color:#2563eb;text-decoration:none;">WEHOSTHERE</a> (info@wehosthere.com).</p>
          <p style="margin:0;">Caso não deseje receber mais comunicações comerciais nossas, <a href="${opts.unsubscribeUrl}" style="color:#6b7280;text-decoration:underline;">clique aqui para cancelar</a>.</p>
        </div>
      </div>
    </div>
  `;
}
