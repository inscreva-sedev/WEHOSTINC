export interface ScheduledNewsTemplate {
  dayOffset: number; // 1 = amanhã, 10 = daqui a 10 dias
  title: string;
  slug: string;
  excerpt: string;
  category: 'news' | 'tutorial' | 'announcement' | 'update' | 'feature';
  tags: string[];
  featured: boolean;
  coverImage: string;
  content: string;
  seo: {
    metaTitle: string;
    metaDescription: string;
    keywords: string[];
  };
}

export const SCHEDULED_NEWS_PACK_10: ScheduledNewsTemplate[] = [
  {
    dayOffset: 1,
    title: 'Como preparar a presença digital da sua empresa para 2027',
    slug: 'como-preparar-presenca-digital-empresa-2027',
    excerpt:
      'Um guia prático em 5 passos para empresas em Moçambique entrarem em 2027 com domínio próprio, e-mail corporativo, website rápido e captação ativa de clientes.',
    category: 'news',
    tags: ['2027', 'presença digital', 'empresas', 'moçambique'],
    featured: true,
    coverImage: '/blog/news-01-presenca-digital-2027.jpg',
    content: `
      <p>O início de um novo ano é o momento ideal para rever a forma como a sua empresa se apresenta na internet. Em Moçambique, cada vez mais clientes, parceiros e instituições verificam o website e o e-mail oficial de um fornecedor antes de fechar negócio ou adjudicar uma proposta.</p>
      <h2>1. Garanta o seu domínio próprio</h2>
      <p>Ter um endereço como <strong>suaempresa.co.mz</strong> ou <strong>suaempresa.com</strong> em nome da empresa protege a sua marca e facilita ser encontrado no Google.</p>
      <h2>2. Substitua e-mails gratuitos por e-mail corporativo</h2>
      <p>Enviar orçamentos a partir de <em>geral@suaempresa.co.mz</em> ou <em>comercial@suaempresa.co.mz</em> transmite organização e aumenta imediatamente a taxa de resposta.</p>
      <h2>3. Atualize o website para dispositivos móveis</h2>
      <p>A maioria dos acessos em Moçambique acontece pelo telemóvel. Certifique-se de que o seu site carrega depressa, tem textos claros e inclui botão direto para WhatsApp.</p>
      <h2>4. Ative segurança (SSL) e backups</h2>
      <p>O cadeado HTTPS evita alertas do navegador e protege os formulários de contacto dos seus visitantes.</p>
      <h2>5. Defina um plano simples de conteúdo</h2>
      <p>Publicar notícias, novidades e guias úteis mantém a sua empresa ativa e melhora o posicionamento orgânico ao longo do ano.</p>
      <p><strong>Pronto para dar este passo?</strong> Na WEHOSTHERE configuramos domínio, e-mail corporativo, hospedagem e website completo com suporte local em Moçambique.</p>
    `.trim(),
    seo: {
      metaTitle: 'Como preparar a presença digital da sua empresa para 2027 | WEHOSTHERE',
      metaDescription:
        'Guia prático para empresas em Moçambique organizarem domínio, e-mail corporativo, website e segurança digital em 2027.',
      keywords: ['presença digital', 'empresas moçambique', '2027', 'wehosthere'],
    },
  },
  {
    dayOffset: 2,
    title: 'Por que o e-mail corporativo aumenta a confiança em propostas comerciais',
    slug: 'por-que-email-corporativo-aumenta-confianca-propostas',
    excerpt:
      'Entenda o impacto real de trocar um endereço gratuito (@gmail.com) por um e-mail profissional (@suaempresa.co.mz) nas suas vendas e candidaturas a concursos.',
    category: 'news',
    tags: ['email corporativo', 'credibilidade', 'b2b', 'vendas'],
    featured: false,
    coverImage: '/blog/news-02-email-corporativo.jpg',
    content: `
      <p>Quando envia uma proposta comercial, o seu endereço de e-mail é a primeira impressão da empresa - ainda antes de o cliente abrir o PDF ou ler o primeiro parágrafo.</p>
      <h2>A diferença na perceção de valor</h2>
      <p>Endereços gratuitos são ótimos para uso pessoal, mas em negociações B2B e concursos podem gerar dúvidas sobre a dimensão e a formalidade do fornecedor. Um e-mail com o domínio da própria empresa confirma que existe estrutura profissional por trás da marca.</p>
      <h2>Vantagens práticas para a equipa</h2>
      <ul>
        <li><strong>Organização por departamento:</strong> geral@, comercial@, financeiro@ e suporte@.</li>
        <li><strong>Controlo interno:</strong> as contas pertencem à empresa, mesmo quando alguém sai da equipa.</li>
        <li><strong>Melhor entregabilidade:</strong> com registos SPF, DKIM e DMARC bem configurados, os seus e-mails chegam à caixa principal.</li>
      </ul>
      <p>Na WEHOSTHERE, ativamos o seu domínio e as suas contas de e-mail corporativo em poucos dias, com webmail moderno e configuração assistida no telemóvel e no computador.</p>
    `.trim(),
    seo: {
      metaTitle: 'E-mail corporativo e confiança nas propostas B2B | WEHOSTHERE',
      metaDescription:
        'Saiba por que usar um e-mail profissional com domínio próprio aumenta a taxa de resposta e a credibilidade da sua empresa.',
      keywords: ['email corporativo', 'email profissional moçambique', 'vendas b2b'],
    },
  },
  {
    dayOffset: 3,
    title: 'Domínio .co.mz vs .com: qual escolher para o seu negócio em Moçambique?',
    slug: 'dominio-co-mz-vs-com-qual-escolher-mocambique',
    excerpt:
      'Compare vantagens, confiança local, SEO e alcance internacional entre as extensões .co.mz e .com antes de registar o endereço do seu projeto.',
    category: 'tutorial',
    tags: ['domínios', '.co.mz', '.com', 'seo'],
    featured: false,
    coverImage: '/blog/news-03-dominio-comz-vs-com.jpg',
    content: `
      <p>Uma das dúvidas mais frequentes de quem está a lançar uma marca em Moçambique é escolher entre <strong>.co.mz</strong> e <strong>.com</strong>. A boa notícia é que não existe uma única resposta certa: tudo depende do foco do seu negócio.</p>
      <h2>Quando escolher .co.mz</h2>
      <ul>
        <li>O seu público principal está em Moçambique.</li>
        <li>Quer reforçar identidade e presença local junto de clientes e concursos nacionais.</li>
        <li>O nome exato da sua marca já foi registado em .com.</li>
      </ul>
      <h2>Quando escolher .com</h2>
      <ul>
        <li>O projeto atende clientes em vários países ou na diáspora.</li>
        <li>Quer uma extensão globalmente reconhecida e fácil de memorizar.</li>
      </ul>
      <h2>A melhor prática para marcas em crescimento</h2>
      <p>Sempre que possível, registe ambas as extensões e redirecione uma para a outra. Assim protege o nome da sua empresa contra concorrência e evita erros de digitação.</p>
      <p>Pesquise a disponibilidade do seu domínio na WEHOSTHERE e garanta o endereço antes que outra pessoa registe.</p>
    `.trim(),
    seo: {
      metaTitle: 'Domínio .co.mz vs .com em Moçambique | Guia WEHOSTHERE',
      metaDescription:
        'Descubra qual extensão de domínio faz mais sentido para a sua empresa em Moçambique: .co.mz, .com ou ambas.',
      keywords: ['domínio co.mz', 'registar domínio moçambique', 'domínio com'],
    },
  },
  {
    dayOffset: 4,
    title: '5 erros comuns ao escolher hospedagem web para sites empresariais',
    slug: '5-erros-comuns-escolher-hospedagem-web',
    excerpt:
      'Evite lentidão, quedas constantes e falta de suporte técnico conhecendo os erros mais comuns antes de contratar um plano de hospedagem.',
    category: 'tutorial',
    tags: ['hospedagem web', 'infraestrutura', 'dicas', 'sites'],
    featured: false,
    coverImage: '/blog/news-04-hospedagem-web.jpg',
    content: `
      <p>Escolher a hospedagem certa vai muito além do preço mensal. Um servidor instável pode derrubar o seu website precisamente quando um cliente importante tenta entrar em contacto.</p>
      <h2>Os 5 erros mais frequentes</h2>
      <ol>
        <li><strong>Olhar apenas para o valor mais baixo:</strong> planos demasiado limitados costumam sofrer com lentidão em picos de acesso.</li>
        <li><strong>Ignorar o suporte local:</strong> quando há urgência, ter suporte rápido em português faz toda a diferença.</li>
        <li><strong>Não verificar se inclui SSL:</strong> hoje o HTTPS é indispensável para segurança e SEO.</li>
        <li><strong>Esquecer os backups automáticos:</strong> imprevistos acontecem, e ter cópias de segurança evita prejuízos graves.</li>
        <li><strong>Não considerar crescimento futuro:</strong> escolha uma plataforma onde possa evoluir de plano sem perder dados.</li>
      </ol>
      <p>Os planos da WEHOSTHERE foram desenhados para empresas moçambicanas, com SSL incluído, estabilidade e pagamentos locais via M-Pesa, e-Mola ou transferência bancária.</p>
    `.trim(),
    seo: {
      metaTitle: '5 erros ao escolher hospedagem web empresarial | WEHOSTHERE',
      metaDescription:
        'Conheça os erros mais comuns na escolha de alojamento web e garanta velocidade, segurança e suporte para o seu site.',
      keywords: ['hospedagem web', 'alojamento web moçambique', 'erros hospedagem'],
    },
  },
  {
    dayOffset: 5,
    title: 'Tendências digitais de 2027 para PMEs em Moçambique',
    slug: 'tendencias-digitais-2027-pmes-mocambique',
    excerpt:
      'Atendimento rápido pelo WhatsApp, sites pensados para telemóvel, automação com IA e credibilidade online: o que mais vai influenciar as vendas em 2027.',
    category: 'announcement',
    tags: ['tendências', '2027', 'pmes', 'ia'],
    featured: false,
    coverImage: '/blog/news-05-tendencias-digitais-2027.jpg',
    content: `
      <p>No fecho de 2026, uma coisa ficou clara: empresas com presença digital organizada vendem mais, respondem mais depressa e constroem autoridade com menos esforço.</p>
      <h2>O que ganha força em 2027</h2>
      <ul>
        <li><strong>Jornada mobile-first:</strong> clientes querem abrir o site, perceber o serviço em segundos e iniciar conversa pelo WhatsApp num toque.</li>
        <li><strong>Comunicação profissional:</strong> domínio próprio e e-mail corporativo tornam-se o padrão mínimo esperado por parceiros.</li>
        <li><strong>Automação acessível:</strong> respostas iniciais assistidas e fluxos organizados reduzem o tempo de espera de potenciais clientes.</li>
        <li><strong>Conteúdo prático:</strong> artigos e tutoriais que respondem às dúvidas reais do mercado geram visitas contínuas sem depender só de anúncios.</li>
      </ul>
      <p>A equipa WEHOSTHERE deseja-lhe um excelente encerramento de 2026 e um 2027 de grandes conquistas digitais!</p>
    `.trim(),
    seo: {
      metaTitle: 'Tendências digitais de 2027 para PMEs em Moçambique | WEHOSTHERE',
      metaDescription:
        'Descubra as principais tendências digitais que vão ajudar pequenas e médias empresas a crescer em 2027.',
      keywords: ['tendências 2027', 'pmes moçambique', 'transformação digital'],
    },
  },
  {
    dayOffset: 6,
    title: 'Bem-vindo a 2027: checklist rápido para ativar o seu site e e-mail',
    slug: 'checklist-rapido-2027-site-email-corporativo',
    excerpt:
      'Comece o novo ano com o pé direito: siga este checklist objetivo para colocar a marca da sua empresa online em poucos dias.',
    category: 'news',
    tags: ['2027', 'checklist', 'lançamento', 'wehosthere'],
    featured: true,
    coverImage: '/blog/news-06-checklist-2027.jpg',
    content: `
      <p>Feliz 2027! Se uma das suas metas para este ano é profissionalizar a imagem da sua empresa na internet, use este checklist simples para sair do papel ainda em janeiro.</p>
      <h2>Checklist essencial</h2>
      <ul>
        <li>Definir e registar o domínio principal (ex.: <em>suaempresa.co.mz</em>).</li>
        <li>Criar pelo menos duas contas de e-mail corporativo (ex.: <em>geral@</em> e <em>comercial@</em>).</li>
        <li>Publicar um website claro com serviços, portfólio/provas sociais e contacto direto.</li>
        <li>Ativar certificado SSL (HTTPS) e testar o site no telemóvel.</li>
        <li>Atualizar assinatura de e-mail, cartões de visita e redes sociais com os novos links.</li>
      </ul>
      <p>Se preferir poupar tempo, fale connosco pelo WhatsApp: a WEHOSTHERE entrega tudo configurado e pronto a usar.</p>
    `.trim(),
    seo: {
      metaTitle: 'Checklist digital 2027: site e e-mail corporativo | WEHOSTHERE',
      metaDescription:
        'Checklist rápido para colocar o domínio, e-mail corporativo e website da sua empresa online logo em janeiro de 2027.',
      keywords: ['checklist 2027', 'criar site empresa', 'email corporativo'],
    },
  },
  {
    dayOffset: 7,
    title: 'O que é certificado SSL e por que ele protege os seus clientes',
    slug: 'o-que-e-certificado-ssl-protege-clientes',
    excerpt:
      'Saiba como funciona o cadeado HTTPS, por que os navegadores alertam sites sem SSL e como isso afeta a confiança e o ranking no Google.',
    category: 'tutorial',
    tags: ['ssl', 'https', 'segurança', 'seo'],
    featured: false,
    coverImage: '/blog/news-07-certificado-ssl.jpg',
    content: `
      <p>Quando visita um website e vê o aviso <em>"Não seguro"</em> na barra do navegador, a reação imediata é sair. É exatamente para evitar isso que existe o <strong>certificado SSL</strong>.</p>
      <h2>Como o SSL funciona</h2>
      <p>O SSL cria uma ligação encriptada entre o navegador do visitante e o servidor do website. Isso impede que terceiros intercetem dados enviados em formulários, logins ou pedidos de orçamento.</p>
      <h2>Benefícios diretos</h2>
      <ul>
        <li><strong>Mais confiança:</strong> exibe o cadeado seguro e remove alertas vermelhos.</li>
        <li><strong>Melhor SEO:</strong> o Google prioriza páginas em HTTPS nos resultados de pesquisa.</li>
        <li><strong>Integridade da marca:</strong> essencial para lojas, portais e sites institucionais.</li>
      </ul>
      <p>Todos os projetos publicados com a WEHOSTHERE contam com suporte a HTTPS/SSL para que a sua empresa navegue com segurança desde o primeiro dia.</p>
    `.trim(),
    seo: {
      metaTitle: 'O que é certificado SSL e por que é essencial | WEHOSTHERE',
      metaDescription:
        'Entenda o papel do SSL/HTTPS na segurança, na confiança dos visitantes e no posicionamento no Google.',
      keywords: ['certificado ssl', 'https', 'segurança web'],
    },
  },
  {
    dayOffset: 8,
    title: 'Como integrar o WhatsApp no seu site para gerar mais contactos',
    slug: 'como-integrar-whatsapp-site-gerar-contactos',
    excerpt:
      'Descubra onde posicionar o botão do WhatsApp e como criar mensagens pré-preenchidas que facilitam o primeiro contacto do cliente.',
    category: 'feature',
    tags: ['whatsapp', 'conversão', 'vendas', 'site'],
    featured: false,
    coverImage: '/blog/news-08-whatsapp-site.jpg',
    content: `
      <p>Em Moçambique, o WhatsApp é o canal preferido para tirar dúvidas rápidas e pedir orçamentos. Integrá-lo corretamente no seu website pode aumentar drasticamente o número de oportunidades comerciais.</p>
      <h2>Boas práticas de integração</h2>
      <ul>
        <li><strong>Botão visível no telemóvel:</strong> coloque o ícone de acesso rápido sem tapar o conteúdo principal.</li>
        <li><strong>Mensagem pré-preenchida:</strong> poupe tempo ao visitante com um texto inicial como <em>"Olá, gostaria de saber mais sobre..."</em>.</li>
        <li><strong>Chamadas para ação específicas:</strong> use botões de WhatsApp junto a cada serviço ou plano.</li>
        <li><strong>Tempo de resposta:</strong> combine a integração com uma rotina rápida de atendimento comercial.</li>
      </ul>
      <p>Nos websites criados pela WEHOSTHERE, já incluímos fluxos de contacto otimizados para transformar visitas em conversas reais.</p>
    `.trim(),
    seo: {
      metaTitle: 'Integrar WhatsApp no site para gerar clientes | WEHOSTHERE',
      metaDescription:
        'Veja como posicionar o botão do WhatsApp e usar mensagens prontas para aumentar conversões no seu website.',
      keywords: ['whatsapp no site', 'gerar contactos', 'conversão web'],
    },
  },
  {
    dayOffset: 9,
    title: 'Velocidade do website: por que cada segundo extra afasta clientes',
    slug: 'velocidade-website-por-que-cada-segundo-importa',
    excerpt:
      'Páginas lentas aumentam a taxa de abandono e prejudicam o posicionamento no Google. Conheça os ajustes simples que aceleram o seu site.',
    category: 'update',
    tags: ['performance', 'velocidade', 'seo', 'hospedagem'],
    featured: false,
    coverImage: '/blog/news-09-velocidade-website.jpg',
    content: `
      <p>Quem navega pelo telemóvel em redes móveis não espera muito tempo para uma página abrir. Se o seu website demora vários segundos para mostrar o conteúdo, parte dos potenciais clientes fecha o separador antes mesmo de conhecer os seus serviços.</p>
      <h2>Ações que aceleram o seu site</h2>
      <ul>
        <li><strong>Comprimir imagens:</strong> fotos muito pesadas são a principal causa de lentidão.</li>
        <li><strong>Evitar scripts desnecessários:</strong> carregue apenas recursos que agregam valor real.</li>
        <li><strong>Usar cache e hospedagem confiável:</strong> um servidor bem configurado reduz o tempo de resposta.</li>
        <li><strong>Testar em ecrãs reais:</strong> verifique sempre o desempenho no 4G/telemóvel.</li>
      </ul>
      <p>Performance e estabilidade fazem parte do padrão da WEHOSTHERE para garantir uma experiência rápida aos seus visitantes.</p>
    `.trim(),
    seo: {
      metaTitle: 'Velocidade do website e impacto nas vendas | WEHOSTHERE',
      metaDescription:
        'Saiba por que um site rápido converte mais clientes e quais otimizações fazem maior diferença.',
      keywords: ['velocidade site', 'performance web', 'otimização seo'],
    },
  },
  {
    dayOffset: 10,
    title: 'Guia para páginas institucionais que geram pedidos de orçamento',
    slug: 'guia-paginas-institucionais-geram-orcamentos',
    excerpt:
      'Estrutura recomendada para apresentar serviços, provas sociais e chamadas para ação claras sem poluição visual.',
    category: 'tutorial',
    tags: ['websites', 'design', 'orçamentos', 'estratégia'],
    featured: false,
    coverImage: '/blog/news-10-paginas-institucionais.jpg',
    content: `
      <p>Muitas empresas têm um website bonito, mas que raramente gera pedidos de orçamento. O segredo está em organizar a página para responder rapidamente às perguntas que todo cliente faz.</p>
      <h2>Estrutura ideal de uma página de serviços</h2>
      <ol>
        <li><strong>Proposta de valor clara no topo:</strong> explique em uma frase o que faz e para quem.</li>
        <li><strong>Serviços objetivos:</strong> organize por blocos curtos com benefícios concretos.</li>
        <li><strong>Prova social / portfólio:</strong> mostre projetos reais, clientes ou resultados alcançados.</li>
        <li><strong>Perguntas frequentes:</strong> antecipe dúvidas sobre prazos, suporte e formas de pagamento.</li>
        <li><strong>Contacto sem fricção:</strong> formulário curto, e-mail corporativo e botão de WhatsApp.</li>
      </ol>
      <p>Quer transformar o seu website num verdadeiro canal comercial em 2027? Fale com a equipa WEHOSTHERE e receba uma proposta ajustada à sua empresa.</p>
    `.trim(),
    seo: {
      metaTitle: 'Guia de páginas institucionais que geram orçamentos | WEHOSTHERE',
      metaDescription:
        'Aprenda a estruturar o site da sua empresa para transmitir credibilidade e gerar mais pedidos de orçamento.',
      keywords: ['website institucional', 'gerar orçamentos', 'web design moçambique'],
    },
  },
];
