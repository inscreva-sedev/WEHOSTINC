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
  layout?: 'marketing' | 'formal';
  includeVisualGallery?: boolean;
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
export const WHATSAPP_NUMBER = '258847877405';

export function sanitizeWhatsAppNumber(input?: string): string {
  const digits = String(input || '').replace(/\D+/g, '');
  return digits.length >= 9 && digits.length <= 15 ? digits : WHATSAPP_NUMBER;
}

export function formatWhatsAppDisplay(input?: string): string {
  const digits = sanitizeWhatsAppNumber(input);
  if (digits.startsWith('258') && digits.length === 12) {
    return `+258 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
  }
  return `+${digits}`;
}

export function buildWhatsAppLink(companyName?: string, whatsappNumber?: string): string {
  const targetNumber = sanitizeWhatsAppNumber(whatsappNumber);
  const company = (companyName || '').trim();
  const message = company
    ? `Olá WEHOSTHERE, recebi o vosso e-mail para a ${company} e gostaria de saber mais sobre os serviços de e-mail corporativo, domínio e desenvolvimento de plataformas.`
    : 'Olá WEHOSTHERE, recebi o vosso e-mail e gostaria de saber mais sobre os serviços de e-mail corporativo, domínio e desenvolvimento de plataformas.';
  return `https://wa.me/${targetNumber}?text=${encodeURIComponent(message)}`;
}

const UNKNOWN_SECTORS = new Set(['geral', 'outro', 'outros', 'n/a', 'na', 'desconhecido', 'o seu sector', '-']);

export function isKnownSector(sector?: string): boolean {
  const clean = (sector || '').trim().toLowerCase();
  return clean.length >= 2 && !UNKNOWN_SECTORS.has(clean);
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
    reference?: string;
    whatsappNumber?: string;
  }
): string {
  const domain = lead.suggestedDomain || suggestCorporateDomain(lead.companyName);
  const corpEmail = lead.suggestedEmail || suggestCorporateEmail(lead.companyName, domain);
  const nowDate = new Date();
  const targetYear = String(
    nowDate.getMonth() === 11 ? nowDate.getFullYear() + 1 : nowDate.getFullYear()
  );
  const knownSector = isKnownSector(lead.sector);

  let output = template;
  if (!knownSector) {
    // Remove menções ao sector quando não é conhecido com certeza (evita "no sector de Geral")
    output = output
      .replace(/\s+no sector de\s+\{\{sector\}\}/gi, '')
      .replace(/\s+do sector de\s+\{\{sector\}\}/gi, '');
  }

  const vars: Record<string, string> = {
    '{{nome_empresa}}': lead.companyName || 'sua empresa',
    '{{email_atual}}': lead.email || '',
    '{{sector}}': knownSector ? (lead.sector || '').trim() : '',
    '{{sugestao_dominio}}': domain,
    '{{sugestao_email}}': corpEmail,
    '{{nome_contacto}}': lead.contactName || `Equipa ${lead.companyName}`,
    '{{ano_proximo}}': targetYear,
    '{{link_whatsapp}}': buildWhatsAppLink(lead.companyName, lead.whatsappNumber),
    '{{numero_whatsapp}}': formatWhatsAppDisplay(lead.whatsappNumber),
    '{{referencia}}': (lead.reference || '').trim() || 'N/A',
    '{{link_portfolio}}': 'https://www.wehosthere.com/#portfolio',
  };

  for (const [key, value] of Object.entries(vars)) {
    output = output.split(key).join(value);
  }
  return output;
}

export const DEFAULT_PROSPECTION_TEMPLATES: ProspectionTemplate[] = [
  {
    id: 'janeiro_arranque_email',
    name: 'Janeiro 2027 · 1 - Arranque de Ano (E-mail Corporativo & Domínio)',
    badge: 'Recomendado · 2027',
    layout: 'marketing',
    includeVisualGallery: true,
    subject: '{{nome_empresa}}: novo ano, nova imagem profissional ({{sugestao_email}})',
    body: `Olá equipa da {{nome_empresa}},

Desejamos-vos um excelente arranque de {{ano_proximo}}!

O início de ano é o melhor momento para reforçar a credibilidade da {{nome_empresa}} perante clientes, parceiros e concursos. Notámos que ainda utilizam um endereço gratuito ({{email_atual}}), quando um e-mail corporativo como {{sugestao_email}} transmite muito mais confiança em cada proposta enviada.

Na WEHOSTHERE, tratamos de toda a configuração por vós em poucos dias:

• Domínio próprio ({{sugestao_dominio}} ou .com) registado em nome da vossa empresa
• Contas de e-mail corporativo (geral@, comercial@, financeiro@) com webmail rápido e seguro
• Migração e configuração assistida no telemóvel e computador
• Suporte local em Moçambique

Querem começar {{ano_proximo}} com este passo feito sem complicações técnicas? Respondam a este e-mail com "INTERESSADO" ou cliquem no botão do WhatsApp abaixo ({{numero_whatsapp}}) e enviamos uma proposta simples e sem compromisso.

Com os melhores cumprimentos,
Equipa Comercial - WEHOSTHERE
https://www.wehosthere.com`,
  },
  {
    id: 'janeiro_website_presenca',
    name: 'Janeiro 2027 · 2 - Website Profissional & Presença Digital',
    badge: 'Jan 2027 · 2',
    layout: 'marketing',
    includeVisualGallery: true,
    subject: '{{nome_empresa}}: um website profissional para atrair mais clientes em {{ano_proximo}}',
    body: `Olá equipa da {{nome_empresa}},

Esperamos que o arranque de {{ano_proximo}} esteja a correr da melhor forma!

Hoje, antes de fechar negócio ou adjudicar um serviço, a maioria dos clientes e parceiros procura a empresa no Google. Quando não encontram um website profissional, muitos acabam por avançar com a concorrência.

Na WEHOSTHERE, concebemos websites institucionais e plataformas digitais rápidas, modernas e adaptadas ao telemóvel - já com domínio próprio ({{sugestao_dominio}}), certificado de segurança SSL e integração direta com WhatsApp para gerar contactos reais.

Podem ver alguns dos nossos projetos em produção em:
{{link_portfolio}}

Se um website atualizado faz parte dos vossos planos para {{ano_proximo}}, respondam a este e-mail ou falem connosco pelo WhatsApp abaixo ({{numero_whatsapp}}) para vos enviarmos opções e prazos adequados à {{nome_empresa}}.

Com os melhores cumprimentos,
Equipa Comercial & Engenharia - WEHOSTHERE
https://www.wehosthere.com`,
  },
  {
    id: 'janeiro_curto_direto',
    name: 'Janeiro 2027 · 3 - Abordagem Curta (Alta Taxa de Resposta)',
    badge: 'Jan 2027 · 3',
    layout: 'marketing',
    includeVisualGallery: false,
    subject: 'Pergunta rápida para a {{nome_empresa}} ({{sugestao_dominio}})',
    body: `Olá equipa da {{nome_empresa}},

Bom ano!

Uma pergunta rápida: nos planos de {{ano_proximo}}, já têm previsto passar de {{email_atual}} para um e-mail corporativo como {{sugestao_email}} - ou lançar/renovar o vosso website?

Na WEHOSTHERE tratamos de tudo de ponta a ponta com suporte local em Maputo e preços acessíveis para empresas moçambicanas.

Se fizer sentido ver uma simulação rápida, respondam com "SIM" ou cliquem no botão do WhatsApp abaixo ({{numero_whatsapp}}).

Abraço,
Equipa WEHOSTHERE
https://www.wehosthere.com`,
  },
  {
    id: 'janeiro_pacote_completo',
    name: 'Janeiro 2027 · 4 - Pacote Completo (Domínio + E-mail + Website)',
    badge: 'Jan 2027 · 4',
    layout: 'marketing',
    includeVisualGallery: true,
    subject: 'Pacote Digital {{ano_proximo}} para a {{nome_empresa}} (Domínio + E-mail + Site)',
    body: `Olá equipa da {{nome_empresa}},

Para simplificar a digitalização das empresas em {{ano_proximo}}, reunimos numa única solução tudo o que a {{nome_empresa}} precisa para ter uma presença online profissional e credível:

1. Registo de domínio próprio ({{sugestao_dominio}} ou .com)
2. E-mails corporativos profissionais ({{sugestao_email}}, comercial@, financeiro@)
3. Website institucional responsivo com botão de WhatsApp e SSL incluído
4. Hospedagem segura, rápida e acompanhamento técnico em Moçambique

Com este pacote, a vossa equipa não perde tempo a lidar com vários fornecedores técnicos - nós entregamos tudo pronto a funcionar e com facilidades de pagamento locais (M-Pesa, e-Mola ou transferência bancária).

Gostariam de receber os detalhes e valores do Pacote Digital {{ano_proximo}}? Basta responder a este e-mail ou clicar no botão do WhatsApp abaixo ({{numero_whatsapp}}).

Com os melhores cumprimentos,
Equipa Comercial - WEHOSTHERE
https://www.wehosthere.com`,
  },
  {
    id: 'janeiro_followup_2027',
    name: 'Janeiro 2027 · 5 - Retoma de Contacto / Follow-up de Janeiro',
    badge: 'Jan 2027 · 5',
    layout: 'marketing',
    includeVisualGallery: false,
    subject: 'Re: Presença digital e e-mail corporativo da {{nome_empresa}} em {{ano_proximo}}',
    body: `Olá novamente, equipa da {{nome_empresa}},

Em dezembro deixámos uma mensagem sobre a possibilidade de configurarmos o domínio {{sugestao_dominio}}, e-mails corporativos ({{sugestao_email}}) e/ou website profissional para a {{nome_empresa}}.

Como sabemos que o fim de ano é sempre agitado, estamos a retomar o contacto agora em janeiro para confirmar se este é um bom momento para vos enviarmos uma proposta rápida e sem compromisso.

Podem responder a este e-mail (ou indicar se preferem falar noutro mês) ou clicar no botão do WhatsApp abaixo ({{numero_whatsapp}}).

Com os melhores cumprimentos,
Equipa Comercial - WEHOSTHERE
https://www.wehosthere.com`,
  },
  {
    id: 'dezembro_completo',
    name: 'Campanha Fim de Ano - E-mail Corporativo, Domínio & Plataformas',
    badge: 'Arquivo',
    subject: '{{nome_empresa}}: comece {{ano_proximo}} com e-mail corporativo ({{sugestao_email}})',
    body: `Olá equipa da {{nome_empresa}},

Esperamos que estejam a ter um excelente fecho de ano.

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
    name: 'Campanha Visual - Apenas Imagens + Botão WhatsApp',
    badge: 'Visual',
    layout: 'marketing',
    subject: '{{nome_empresa}}: Domínio, E-mail Corporativo e Website para {{ano_proximo}}',
    body: `Olá equipa da {{nome_empresa}},`,
  },
  {
    id: 'proposta_consultor_individual',
    name: 'Candidatura Consultor Individual (Afonso Domingos / WEHOSTHERE)',
    badge: 'Individual',
    layout: 'formal',
    subject: 'Proposta – Desenvolvimento do Website',
    body: `Exmos. Senhores da {{nome_empresa}},

Em resposta aos Termos de Referência (Ref.: {{referencia}}), venho por este meio submeter a minha candidatura e proposta técnica e financeira na qualidade de Consultor Individual para o desenho e desenvolvimento do website institucional e interactivo da vossa conferência.

Sou Afonso Domingos, Especialista em TI, Desenvolvimento Web Full-Stack, UI/UX e Branding Digital baseado em Maputo, e fundador da plataforma WEHOSTHERE. Desde 2018, tenho concebido e implementado websites institucionais, portais corporativos e plataformas digitais para eventos e organizações em Moçambique, incluindo:
• Inscreva-se (https://inscreva-se.com) – Plataforma completa de gestão de eventos, inscrições online e bilhética
• ABN • AfroBiz Network (https://www.abnafrobiznetwork.com) – Ecossistema digital de eventos, mentoria e networking institucional
• MUV Educação & Engenharia (https://www.muv.co.mz) – Portal institucional e formação técnico-profissional
• Gabriel Armindo (https://www.gabrielarmindo.com) – Portfólio profissional para especialista MEAL (sector de desenvolvimento)
• Portfólio completo: {{link_portfolio}}

Seguem em anexo os documentos solicitados:
1. Proposta Técnica (compreensão dos TdR, arquitectura/sitemap, metodologia em 7 fases, cronograma de execução em 4–6 semanas e garantia pós-lançamento)
2. Proposta Financeira (discriminação clara entre custos únicos de consultoria/desenvolvimento e custos recorrentes opcionais de domínio, SSL e alojamento)
3. Curriculum Vitae (Afonso Domingos) com referências profissionais

Coloco-me inteiramente à disposição para qualquer esclarecimento adicional ou reunião de apresentação.

Com os melhores cumprimentos,
Afonso Domingos
Consultor Individual – Desenvolvimento Web, UI/UX & Plataformas Digitais (WEHOSTHERE)
Maputo, Moçambique | +258 84 787 7405
karinganastudio23@gmail.com | info@wehosthere.com
https://www.wehosthere.com`,
  },
  {
    id: 'proposta_consultoria_formal',
    name: 'Candidatura Formal a Consultoria / Concurso (Website & Plataformas)',
    badge: 'Proposta Formal',
    layout: 'formal',
    subject: 'Proposta – Desenvolvimento do Website',
    body: `Exmos. Senhores da {{nome_empresa}},

Em resposta aos Termos de Referência (Ref.: {{referencia}}), vimos por este meio submeter a nossa proposta técnica e financeira para a concepção, desenvolvimento e publicação do website institucional e interactivo.

Na WEHOSTHERE (Maputo, Moçambique), acumulamos experiência comprovada no desenvolvimento de websites institucionais, portais corporativos e plataformas digitais para eventos e organizações em Moçambique, incluindo:
• Inscreva-se (https://inscreva-se.com) – Plataforma completa de gestão de eventos, inscrições online e bilhética
• ABN • AfroBiz Network (https://www.abnafrobiznetwork.com) – Ecossistema digital de eventos, mentoria e networking institucional
• MUV Educação & Engenharia (https://www.muv.co.mz) – Portal institucional e formação técnico-profissional
• Gabriel Armindo (https://www.gabrielarmindo.com) – Portfólio profissional para especialista MEAL (sector de desenvolvimento)
• Portfólio completo: {{link_portfolio}}

Seguem em anexo os documentos solicitados:
1. Proposta Técnica (metodologia em 7 fases, arquitectura, UX/UI, cronograma de execução em 4–6 semanas, equipa e garantia pós-lançamento)
2. Proposta Financeira (discriminação clara entre custos únicos de desenvolvimento e custos recorrentes de domínio, SSL e alojamento)
3. Curriculum Vitae & Portfólio de trabalhos relevantes

Permanecemos inteiramente disponíveis para qualquer esclarecimento adicional ou apresentação técnica.

Com os melhores cumprimentos,
Equipa Técnica & Consultoria – WEHOSTHERE
Maputo, Moçambique | +258 84 787 7405
https://www.wehosthere.com`,
  },
  {
    id: 'proposta_website_cliente',
    name: 'Proposta Directa 1-para-1 – Website, Domínio & E-mail Corporativo',
    badge: 'Proposta 1-para-1',
    layout: 'formal',
    subject: 'Proposta de Desenvolvimento Web e Presença Digital – {{nome_empresa}}',
    body: `Exma. Equipa da {{nome_empresa}},

Conforme o nosso interesse em apoiar a consolidação digital da {{nome_empresa}}, enviamos em anexo a nossa apresentação de soluções para desenvolvimento de website institucional, registo de domínio próprio ({{sugestao_dominio}}) e contas de e-mail corporativo ({{sugestao_email}}).

O nosso foco é entregar uma plataforma moderna, responsiva, segura (SSL), optimizada para motores de busca (SEO) e com gestão simplificada de conteúdos, acompanhada de formação e suporte local em Moçambique.

Podem consultar alguns dos nossos projectos em produção em {{link_portfolio}} e os detalhes técnicos nos documentos em anexo.

Caso desejem agendar uma breve reunião de alinhamento (presencial em Maputo ou online), basta responder a este e-mail ou contactar-nos directamente pelo WhatsApp abaixo.

Com os melhores cumprimentos,
Equipa Comercial & Engenharia – WEHOSTHERE
Maputo, Moçambique | +258 84 787 7405
https://www.wehosthere.com`,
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
  whatsappNumber?: string;
  includeVisualGallery?: boolean;
  layout?: 'marketing' | 'formal';
  campaignId?: string;
  leadId?: string;
}): string {
  const siteUrl = opts.siteUrl || 'https://www.wehosthere.com';
  const isFormal = opts.layout === 'formal';
  const canTrack = Boolean(opts.campaignId || opts.leadId);
  const trackClick = (dest: string) => {
    if (!canTrack) return dest;
    const params = new URLSearchParams({ type: 'click', url: dest });
    if (opts.campaignId) params.set('cid', opts.campaignId);
    if (opts.leadId) params.set('lid', opts.leadId);
    return `${siteUrl}/api/marketing/track?${params.toString()}`;
  };
  const trackedSiteUrl = trackClick(siteUrl);
  const trackingPixel = canTrack
    ? `<img src="${siteUrl}/api/marketing/track?type=open${opts.campaignId ? `&cid=${encodeURIComponent(opts.campaignId)}` : ''}${opts.leadId ? `&lid=${encodeURIComponent(opts.leadId)}` : ''}" width="1" height="1" alt="" style="display:none;width:1px;height:1px;border:0;" />`
    : '';
  const paragraphs = opts.bodyText
    .split(/\n{2,}/)
    .map((block) => {
      const escaped = escapeHtml(block.trim()).replace(/\n/g, '<br/>');
      return `<p style="margin:0 0 14px 0;color:#1f2937;font-size:15px;line-height:1.65;">${escaped}</p>`;
    })
    .join('');

  const visualGalleryBlock = opts.includeVisualGallery
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 18px 0;border-collapse:collapse;">
        <tr>
          <td width="33.33%" valign="top" style="padding:4px;">
            <a href="${siteUrl}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:block;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
              <img src="${siteUrl}/anexos/Wehosthere-1.png" alt="Domínio e Hospedagem WEHOSTHERE" style="width:100%;height:auto;display:block;" />
            </a>
          </td>
          <td width="33.33%" valign="top" style="padding:4px;">
            <a href="${siteUrl}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:block;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
              <img src="${siteUrl}/anexos/Wehosthere-2.png" alt="E-mail Corporativo WEHOSTHERE" style="width:100%;height:auto;display:block;" />
            </a>
          </td>
          <td width="33.33%" valign="top" style="padding:4px;">
            <a href="${siteUrl}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:block;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
              <img src="${siteUrl}/anexos/Wehosthere-3.png" alt="Criação de Websites WEHOSTHERE" style="width:100%;height:auto;display:block;" />
            </a>
          </td>
        </tr>
      </table>`
    : '';

  const formattedWhatsapp = formatWhatsAppDisplay(opts.whatsappNumber);
  const whatsappBlock = opts.whatsappUrl
    ? `<div style="margin:22px 0 8px 0;">
        <a href="${opts.whatsappUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 20px;background-color:#16a34a;color:#ffffff;text-decoration:none;border-radius:6px;font-size:13px;font-weight:600;">Falar no WhatsApp: ${escapeHtml(formattedWhatsapp)}</a>
      </div>`
    : '';

  const headerBlock = isFormal
    ? `<div style="background:#171a20;padding:18px 24px;border-bottom:3px solid #3e6ae1;">
        <div style="font-size:18px;font-weight:700;letter-spacing:0.06em;color:#ffffff;">WEHOSTHERE</div>
        <div style="font-size:12px;color:#cbd5e1;margin-top:2px;">Engenharia Web, Plataformas Digitais &amp; Infraestrutura Cloud · Maputo, Moçambique</div>
      </div>`
    : `<div style="background:#fcfdf9;border-bottom:1px solid #e5e7eb;">
        <img src="https://www.wehosthere.com/socialbanner.jpg" alt="WEHOSTHERE" style="width:100%;max-width:100%;height:auto;display:block;" />
      </div>`;

  const footerBlock = isFormal
    ? `<div style="margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;line-height:1.5;">
        <p style="margin:0 0 4px 0;"><strong style="color:#1f2937;">WEHOSTHERE</strong> · Maputo, Moçambique</p>
        <p style="margin:0;">Website: <a href="${trackedSiteUrl}" style="color:#2563eb;text-decoration:none;">${siteUrl}</a> · Portfólio: <a href="${trackClick(`${siteUrl}/#portfolio`)}" style="color:#2563eb;text-decoration:none;">${siteUrl}/#portfolio</a> · Tel/WhatsApp: ${escapeHtml(formattedWhatsapp)}</p>
      </div>`
    : `<div style="margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;line-height:1.5;">
        <p style="margin:0 0 6px 0;">Enviado pela equipa comercial da <a href="${trackedSiteUrl}" style="color:#2563eb;text-decoration:none;">WEHOSTHERE</a> (info@wehosthere.com).</p>
        <p style="margin:0;">Caso não deseje receber mais comunicações comerciais nossas, <a href="${opts.unsubscribeUrl}" style="color:#6b7280;text-decoration:underline;">clique aqui para cancelar</a>.</p>
      </div>`;

  return `
    <div style="font-family:'Segoe UI',Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;color:#1f2937;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
      ${headerBlock}

      <div style="padding:24px 24px 20px 24px;">
        <div>
          ${paragraphs}
        </div>

        ${visualGalleryBlock}

        ${whatsappBlock}

        ${footerBlock}
      </div>
      ${trackingPixel}
    </div>
  `;
}

export function cleanCampaignDisplayLabel(rawLabel: string): string {
  const nowDate = new Date();
  const targetYear = String(
    nowDate.getMonth() === 11 ? nowDate.getFullYear() + 1 : nowDate.getFullYear()
  );
  return (rawLabel || '')
    .replace(/\{\{nome_empresa\}\}/gi, '[Empresa]')
    .replace(/\{\{ano_proximo\}\}/gi, targetYear)
    .replace(/\{\{dominio_sugerido\}\}/gi, 'empresa.co.mz')
    .replace(/\{\{email_sugerido\}\}/gi, 'geral@empresa.co.mz')
    .replace(/\{\{[^}]+\}\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getSectorOpeningHook(
  sector: string,
  companyName = '{{nome_empresa}}',
  suggestedDomain = '{{dominio_sugerido}}'
): string {
  const s = (sector || '').toLowerCase();
  if (s.includes('imobili')) {
    return `No sector imobiliário, os compradores avaliam a confiança da agência logo no primeiro contacto - enviar propostas a partir de ${suggestedDomain} em vez de um Gmail gratuito transmite muito mais segurança na negociação de imóveis.`;
  }
  if (s.includes('engenharia') || s.includes('constru')) {
    return `Em concursos e orçamentos de engenharia e construção, apresentar a ${companyName} com domínio próprio (${suggestedDomain}) e e-mail corporativo reforça a credibilidade técnica da empresa junto a clientes e parceiros.`;
  }
  if (s.includes('tecnolog') || s.includes('inform') || s.includes('it')) {
    return `Como empresa de tecnologia, ter a infraestrutura digital da ${companyName} alinhada com o domínio ${suggestedDomain} e caixas corporativas dedicadas é essencial para a imagem técnica perante clientes B2B.`;
  }
  if (s.includes('turismo') || s.includes('hotel') || s.includes('evento')) {
    return `No sector de turismo e eventos, reservas e pedidos de orçamento respondidos com e-mail corporativo (${suggestedDomain}) aumentam significativamente a taxa de confirmação dos clientes.`;
  }
  if (s.includes('agro') || s.includes('comérc') || s.includes('comerc')) {
    return `Para fornecedores e parceiros comerciais, comunicar através de um endereço oficial em ${suggestedDomain} dá à ${companyName} uma presença empresarial imediata e profissional.`;
  }
  return `Para empresas em crescimento como a ${companyName}, substituir o e-mail gratuito por um endereço oficial em ${suggestedDomain} eleva de imediato a confiança de clientes e parceiros.`;
}
