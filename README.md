# WEHOSTHERE - Plataforma de Hospedagem de Sites e Email

Plataforma MVP de hospedagem de sites e email profissional, desenvolvida com Next.js e TypeScript.

## 🚀 Funcionalidades

### Landing Page
- Design moderno e responsivo
- Apresentação de planos de hospedagem
- Informações sobre recursos e benefícios
- Call-to-action para cadastro

### Sistema de Autenticação
- Cadastro de novos usuários
- Login com email e senha
- Gerenciamento de sessão (simulado com localStorage)
- Proteção de rotas privadas

### Painel do Cliente (Dashboard)
- Visão geral da conta
- Estatísticas de uso
- Ações rápidas
- Atividade recente

### Gestão de Sites
- Adicionar novos sites
- Listar sites configurados
- Status dos sites (ativo, pendente, suspenso)
- Informações de armazenamento e tráfego
- Excluir sites

### Gestão de Email
- Criar contas de email profissionais
- Listar contas configuradas
- Status das contas
- Informações de configuração (POP3, IMAP, SMTP)
- Excluir contas

### Sistema de Planos
- 3 planos: Básico, Profissional, Empresarial
- Upgrade de plano
- Recursos por plano (sites, emails, armazenamento)
- Histórico de pagamentos

### Configurações da Conta
- Atualizar perfil (nome, email)
- Alterar senha
- Informações da conta
- Zona de perigo (excluir conta)

### Painel Administrativo
- Dashboard administrativo com estatísticas
- Gestão de usuários cadastrados
- Visualização de sites e emails
- Distribuição de planos
- Atividade recente do sistema
- Ações rápidas de gestão

## 🛠️ Tecnologias

- **Next.js 14** - Framework React
- **TypeScript** - Tipagem estática
- **Tailwind CSS** - Estilização
- **Lucide React** - Ícones
- **localStorage** - Simulação de banco de dados

## 📦 Instalação

### Pré-requisitos
- Node.js 18+ instalado
- npm ou yarn

### Passos

1. **Navegue até o diretório do projeto:**
   ```bash
   cd wehosthere
   ```

2. **Instale as dependências:**
   ```bash
   npm install
   ```

3. **Execute o servidor de desenvolvimento:**
   ```bash
   npm run dev
   ```

4. **Acesse no navegador:**
   ```
   http://localhost:3000
   ```

## 📁 Estrutura do Projeto

```
wehosthere/
├── src/
│   ├── app/
│   │   ├── admin/             # Painel administrativo
│   │   │   └── page.tsx       # Dashboard admin
│   │   ├── dashboard/
│   │   │   ├── billing/       # Sistema de pagamentos
│   │   │   ├── email/         # Gestão de email
│   │   │   ├── settings/      # Configurações da conta
│   │   │   ├── sites/         # Gestão de sites
│   │   │   └── page.tsx       # Dashboard principal
│   │   ├── login/             # Página de login
│   │   ├── register/          # Página de cadastro
│   │   ├── layout.tsx         # Layout principal
│   │   ├── page.tsx           # Landing page
│   │   └── globals.css        # Estilos globais
│   ├── components/            # Componentes reutilizáveis
│   └── lib/
│       ├── auth.ts            # Sistema de autenticação
│       └── data.ts            # Gestão de dados
├── public/                    # Arquivos estáticos
├── .gitignore
├── package.json
├── tsconfig.json
├── tailwind.config.ts
└── next.config.js
```

## 🎨 Design

- **Cores:** Paleta azul profissional
- **Responsivo:** Funciona em desktop, tablet e mobile
- **Ícones:** Lucide React para consistência visual
- **Framework:** Tailwind CSS para estilização rápida

## 🔐 Segurança

⚠️ **AVISO IMPORTANTE:** Este é um MVP com fins de demonstração. O sistema de autenticação usa localStorage e as senhas são armazenadas em texto simples. Em produção, você deve:

- Usar NextAuth.js ou similar para autenticação
- Implementar bcrypt ou similar para hash de senhas
- Usar banco de dados real (PostgreSQL, MySQL, etc.)
- Implementar HTTPS
- Adicionar validação de email
- Implementar recuperação de senha
- Adicionar proteção contra CSRF

## 🚀 Próximos Passos (Para Produção)

1. **Backend Real:**
   - Implementar API com Node.js/Express
   - Conectar banco de dados real
   - Implementar autenticação JWT

2. **Integração de Pagamento:**
   - Integrar Stripe ou PayPal
   - Implementar webhooks
   - Gestão de assinaturas

3. **Integração de Hospedagem:**
   - Conectar com APIs de provedores (DigitalOcean, AWS)
   - Implementar gestão de servidores
   - Configurar DNS automático

4. **Sistema de Email Real:**
   - Integrar com serviços de email (Mailgun, SendGrid)
   - Configurar servidores de email (Postfix, Dovecot)
   - Implementar webmail

5. **Painel Administrativo:**
   - Gestão de usuários
   - Relatórios e analytics
   - Suporte ao cliente

6. **Recursos Adicionais:**
   - Sistema de tickets de suporte
   - Certificado SSL automático
   - CDN integrado
   - Backup automático

## 💳 Pagamentos Online (VPay Moçambique)

A integração com a **VPay** está documentada em [VPAY_INTEGRATION.md](./VPAY_INTEGRATION.md), incluindo variáveis de ambiente (`VPAY_BASE_URL`, `VPAY_CLIENT_ID`, `VPAY_CLIENT_SECRET`, `VPAY_WEBHOOK_SECRET`, `VPAY_ENVIRONMENT`), configuração manual do webhook `https://www.wehosthere.com/api/webhooks/vpay`, execução dos testes (`npm test`) e limitações documentadas.

## 🎯 Prospecção B2B, Analytics & Captação Automática com IA

- **Analytics em Tempo Real (`/admin`):** nos painéis *Online Agora* e *Vistos recentemente*, as rotas exibidas são clicáveis para abrir diretamente a página visualizada pelo visitante.
- **Gestão de Prospecção (`/admin/comunicacao`):** importação de listas (TSV/CSV), funil de leads (`aguarda_validacao`, `validado`, `contactado`, `respondeu`, `convertido`, `opt_out`), validação DNS MX, verificação de disponibilidade de domínios `.co.mz`, campanhas em lote com pausa/retoma, tracking de aberturas/cliques, follow-ups automáticos e deteção de respostas via IMAP.
- **Busca de Leads com IA em Tempo Real (`/api/admin/marketing/leads/ai-discover`):**
  - Usa `GEMINI_API_KEY` (Google Search Grounding) com fallback automático para `OPENROUTER_API_KEY` (`OPENROUTER_MODEL`, ex.: `openai/gpt-oss-20b`) + pesquisa web.
  - Suporta filtros por **sector/nicho**, **cidade/província**, **tipo de e-mail** (`Todos`, `Apenas Gmail`, `Apenas E-mail Corporativo`, `Apenas E-mails Gratuitos`), **quantidade** (até 25 por busca), validação MX, deduplicação automática e **revisão prévia** (selecionar, remover ou descartar antes de importar).
- **Cron Inteligente com Meta Diária (`/api/cron/ai-lead-hunter`):**
  - Protegido por `Authorization: Bearer <CRON_SECRET>`, com meta diária de **100 novas empresas** (`00:00–09:00` `Africa/Maputo` / `0 22,23,0-7 * * *` UTC).
  - Roda automaticamente entre sectores e cidades/províncias caso encontre empresas já existentes na base até fechar o lote da hora/meta diária e envia notificação Push aos administradores ao concluir os 100 leads do dia.

## 📝 Licença

Este projeto é um MVP demonstrativo. Sinta-se livre para usar como base para seu projeto comercial.

## 👨‍💻 Desenvolvimento

Desenvolvido como MVP da plataforma WEHOSTHERE - Solução completa em hospedagem de sites e email.

---

**Nota:** Para executar este projeto, você precisa habilitar a execução de scripts no PowerShell se estiver usando Windows:

```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```

Depois, você pode executar os comandos npm normalmente.
