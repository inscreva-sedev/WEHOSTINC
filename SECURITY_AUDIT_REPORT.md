# SECURITY AUDIT REPORT — WEHOSTHERE

**Data da Auditoria:** 2026-12-21  
**Escopo:** Aplicação Next.js (`wehosthere/`), API Routes (`src/app/api/**`), Autenticação e Sessões (`src/lib/serverAuth.ts`, `src/lib/auth.ts`, `next-auth`), Frontend (`src/app/webmail/page.tsx`, `dangerouslySetInnerHTML`), Uploads (`src/app/api/upload/route.ts`, `src/app/api/webmail/upload-attachment/route.ts`), Proxy de E-mail (`mail-proxy/proxy.js`), Configurações (`next.config.js`, `vercel.json`, `debug_users.js`) e Dependências (`package.json`).

---

## 1. Estado de Preparação para Produção

> **ESTADO: NÃO PRONTO PARA PRODUÇÃO (Ação Manual Obrigatória Pendente)**
>
> Todas as vulnerabilidades críticas e altas identificadas no código-fonte foram **corrigidas e validadas**. Contudo, o projecto **não pode ser declarado seguro para produção** enquanto não forem concluídas as seguintes ações operacionais e de dependências fora do alcance do código estático:
> 1. **Rotação Imediata de Credenciais MongoDB Atlas:** O ficheiro `debug_users.js` (rastreado no Git) continha uma URI `mongodb+srv://...` com utilizador e palavra-passe em texto limpo. A palavra-passe da base de dados deve ser **rodada imediatamente** no MongoDB Atlas e o histórico Git deve ser limpo (`git filter-repo` / BFG).
> 2. **Auditoria de Dependências Online (`npm audit`) & Atualização do Next.js:** O ambiente de execução não tinha acesso de rede a `registry.npmjs.org` (`ENOTFOUND registry.npmjs.org`), pelo que `npm audit` não pôde consultar a base de dados de CVEs online. Além disso, `package.json` fixa `next: "14.2.5"` (versão com CVEs públicos conhecidos na série 14.2.x; recomenda-se atualizar para a versão `14.2.x` ou `15.x` mais recente com correções de segurança após executar `npm audit` com rede).
> 3. **Higiene de Ficheiros Locais:** Confirmar que `.env.local` nunca é versionado (está no `.gitignore`) e rodar eventuais segredos se tiverem sido partilhados.

---

## 2. Resumo Executivo das Vulnerabilidades Encontradas e Corrigidas

| Severidade | Categoria | Ficheiro(s) Afetado(s) | Estado |
| :--- | :--- | :--- | :--- |
| **CRÍTICA** | Credenciais de BD Hardcoded no Repositório | `debug_users.js` | **Corrigido no código** (pendente rotação da password no Atlas + limpeza Git) |
| **CRÍTICA** | Stored XSS no Webmail (HTML sem sanitização) | `src/app/webmail/page.tsx`, `src/lib/sanitizeHtml.ts` | **Corrigido e testado** |
| **CRÍTICA** | Bypass de Autenticação via `Referer`/`Origin`/`x-user-email` em Faturas PDF | `src/app/api/invoices/[id]/pdf/route.ts` | **Corrigido** |
| **CRÍTICA** | Endpoints Admin/Financeiros/Academia sem Autenticação (CRUD, Aprovação de Pedidos, Preços, Cupões, Inscrições, Comissões, Registo de Domínios) | `manual-clients`, `monthly-payments`, `academy/sales`, `academy/coupons`, `academy/analytics`, `courses`, `modules`, `lessons`, `enrollments`, `affiliates/conversion`, `domains/register`, `systems`, `system-accesses`, `rental-requests`, `certificates`, `course-progress` | **Corrigido** |
| **ALTA** | Sequestro de Notificações Push Admin (Privilege Escalation via `isAdmin`/`role` no body) e Spam em Massa | `src/app/api/push/subscribe/route.ts`, `push/broadcast`, `push/send`, `push/test`, `affiliates/push/test`, `revista/broadcast-story`, `notifications/sales` | **Corrigido** |
| **ALTA** | SSRF + Header `x-user-id` Falsificável em Monitores de Uptime | `src/app/api/uptime/monitors/route.ts`, `uptime/monitors/[id]/route.ts`, `uptime/check/route.ts`, `uptime/reports/monthly/route.ts` | **Corrigido** |
| **ALTA** | Endpoints de Automação de Marketing e Dados de Clientes sem Autenticação | `src/app/api/marketing/abandoned-cart/process`, `inactive-clients/detect`, `inactive-clients/reactivate`, `upselling/analyze` | **Corrigido** |
| **ALTA** | Upload de Ficheiros (`POST /api/upload`) sem Autenticação | `src/app/api/upload/route.ts` | **Corrigido** |
| **ALTA** | Acesso/Manipulação de Tickets de Suporte sem Autenticação | `src/app/api/tickets/route.ts` | **Corrigido** |
| **ALTA** | Endpoints de Assinaturas Kivora sem Autenticação | `src/app/api/subscriptions/route.ts`, `src/app/api/subscriptions/[id]/route.ts` | **Corrigido** |
| **MÉDIA** | Path Traversal via TLS SNI no Proxy de E-mail | `mail-proxy/proxy.js` | **Corrigido** |
| **MÉDIA** | XML Injection e Sanitização de Filename em Perfil Apple `.mobileconfig` | `src/app/api/emails/mobileconfig/route.ts` | **Corrigido** |
| **MÉDIA** | Bloco morto não autenticado `update_plan` e resposta não sanitizada em `/api/users` | `src/app/api/users/route.ts` | **Corrigido** |
| **MÉDIA** | Dependências Desatualizadas (`next: 14.2.5`) & `npm audit` offline | `package.json` | **Pendente** (requer rede / atualização) |

---

## 3. Detalhe Técnico das Vulnerabilidades e Correções Aplicadas

### 3.1. Credenciais Hardcoded em `debug_users.js` (CRÍTICA)
- **Problema:** `debug_users.js` (rastreado pelo Git) continha a string de ligação completa do MongoDB Atlas (`mongodb+srv://karinganastudio23:...@cluster0.oe0akin.mongodb.net/wehostheredb`).
- **Correção:** Substituído por `process.env.MONGODB_URI` com falha segura (`process.exit(1)`) se a variável não estiver definida.
- **Ação Obrigatória:** Rodar a palavra-passe do utilizador `karinganastudio23` no MongoDB Atlas e purgar o histórico do Git.

### 3.2. Stored XSS no Cliente de Webmail (CRÍTICA)
- **Problema:** `src/app/webmail/page.tsx` renderizava `cleanBody` via `dangerouslySetInnerHTML={{ __html: cleanBody }}` sem sanitizar `<script>`, `<iframe>`, `<svg>`, manipuladores `on*` (`onerror`, `onload`, `onclick`) nem esquemas `javascript:` / `vbscript:` / `data:text/html`.
- **Correção:** Criado `src/lib/sanitizeHtml.ts` com `sanitizeEmailHtml(rawHtml)` e aplicado antes da renderização em `src/app/webmail/page.tsx`. Adicionados testes unitários em `tests/securityAudit.test.ts`.

### 3.3. Bypass de Autenticação em `GET /api/invoices/[id]/pdf` (CRÍTICA)
- **Problema:** A rota confiava em cabeçalhos falsificáveis (`Referer` contendo `/admin`, `Origin` contendo `wehosthere.com` ou ausente, `x-user-email` e query `customerEmail`), permitindo que qualquer atacante descarregasse faturas PDF (com PII) de qualquer cliente.
- **Correção:** Substituído por `getSessionUser(req)` e `hasValidInternalAuth(req)`, exigindo sessão autenticada e validando `isAdminRole(sessionUser.role)` ou correspondência exata com `invoice.customerEmail`.

### 3.4. Falta de Autenticação / Autorização em Rotas Críticas (CRÍTICA / ALTA)
Foram protegidas com `requireAdmin(req)`, `requireAuth(req)` (com verificação de propriedade/IDOR), `requireCronSecret(req)` e/ou `hasValidInternalAuth(req)` as seguintes rotas:
- **Financeiro & Clientes:** `src/app/api/manual-clients/route.ts`, `src/app/api/monthly-payments/route.ts`, `src/app/api/subscriptions/route.ts`, `src/app/api/subscriptions/[id]/route.ts`.
- **Academia & Vendas:** `src/app/api/courses/route.ts`, `src/app/api/modules/route.ts`, `src/app/api/lessons/route.ts`, `src/app/api/academy/sales/route.ts`, `src/app/api/academy/coupons/route.ts` (validação pública `GET ?code=` mantida; listagem e `POST` restritos a admin), `src/app/api/academy/analytics/route.ts`, `src/app/api/enrollments/route.ts`, `src/app/api/certificates/route.ts` (`verify` mantido público), `src/app/api/course-progress/route.ts`.
- **Afiliados & Domínios:** `src/app/api/affiliates/conversion/route.ts`, `src/app/api/domains/register/route.ts`.
- **Sistemas & Suporte:** `src/app/api/systems/route.ts`, `src/app/api/system-accesses/route.ts`, `src/app/api/rental-requests/route.ts`, `src/app/api/tickets/route.ts`.
- **Marketing & Broadcasts:** `src/app/api/marketing/abandoned-cart/process/route.ts`, `src/app/api/marketing/inactive-clients/detect/route.ts`, `src/app/api/marketing/inactive-clients/reactivate/route.ts`, `src/app/api/marketing/upselling/analyze/route.ts`, `src/app/api/revista/broadcast-story/route.ts`, `src/app/api/notifications/sales/route.ts`.

### 3.5. Sequestro de Push Admin & Spam em Massa (ALTA)
- **Problema:** `POST /api/push/subscribe` aceitava `isAdmin` e `role` diretamente do corpo da requisição sem verificar sessão, permitindo que qualquer atacante recebesse alertas administrativos. Além disso, `/api/push/broadcast`, `/api/push/send`, `/api/push/test` e `/api/affiliates/push/test` não exigiam autenticação.
- **Correção:** `push/subscribe` agora deriva `isAdmin`, `role`, `userId` e `userEmail` exclusivamente de `getSessionUser(req)`. As rotas de envio/teste/broadcast passaram a exigir `requireAdmin`/`requireAuth` + propriedade ou `hasValidInternalAuth`.

### 3.6. SSRF e Cabeçalho `x-user-id` Falsificável em Monitores de Uptime (ALTA)
- **Problema:** `uptime/monitors` e `uptime/monitors/[id]` confiavam no cabeçalho `x-user-id` sem sessão, e `uptime/check` fazia `fetch(monitor.url)` diretamente sem proteção contra SSRF (permitindo sondar `127.0.0.1` ou `169.254.169.254`).
- **Correção:** Autenticação via `requireAuth(req)`, validação de URL pública via `assertSafePublicHostname` na criação/atualização e substituição de `fetch` por `safeFetchPublicUrl` em `uptime/check`. `uptime/reports/monthly` protegido com `requireAdmin`/`requireCronSecret`/`hasValidInternalAuth`.

### 3.7. Upload de Ficheiros Sem Autenticação (ALTA)
- **Problema:** Em `src/app/api/upload/route.ts`, apenas `GET` verificava sessão; `POST` permitia uploads públicos até 10 MB para o Cloudinary.
- **Correção:** `POST /api/upload` agora exige `getWebmailSessionEmail(req)` ou `getSessionUser(req)`.

### 3.8. Path Traversal via TLS SNI, XML Injection e Higiene de `/api/users` (MÉDIA)
- **`mail-proxy/proxy.js`:** `sniCallback` agora valida `servername` (`^[a-z0-9.-]+$`, sem `..`) e verifica que `path.resolve(...)` permanece dentro de `CONFIG.certsDir`.
- **`src/app/api/emails/mobileconfig/route.ts`:** Aplicado `escapeXml` aos parâmetros interpolados no XML e sanitização do nome de ficheiro no cabeçalho `Content-Disposition`.
- **`src/app/api/users/route.ts`:** Removido o bloco morto duplicado `action === 'update_plan'` sem `requireAdmin` e sanitizada a resposta de `update_confirmation_code` com `sanitizeSafeUser`.

---

## 4. Evidências de Testes e Verificações Executadas (Após a Última Edição)

1. **Suite de Testes Unitários (`npm test`):**
   - Comando: `tsc -p tsconfig.test.json && node --test .tmp-test/tests/vpay.test.js .tmp-test/tests/billingDueDate.test.js .tmp-test/tests/domainTools.test.js .tmp-test/tests/securityAudit.test.js`
   - Resultado: **33 testes executados, 33 aprovados, 0 falhas, 0 ignorados** (inclui 2 novos testes de sanitização XSS em `tests/securityAudit.test.ts`).
2. **Verificação de Tipos TypeScript (`npx tsc --noEmit` com `NODE_OPTIONS=--max-old-space-size=4096`):**
   - Resultado: **0 erros em `src/` e `tests/`**. Apenas 4 avisos pré-existentes de artefactos gerados em `.next/types/app/ref/[code]/{layout,page}.ts` (módulo inexistente em `.next/types`).
3. **Verificação de Sintaxe JS (`node -c`):**
   - `node -c mail-proxy/proxy.js` e `node -c debug_users.js`: **Exit code 0**.
4. **Auditoria de Dependências (`npm audit --json`):**
   - Resultado: **Não concluída** por ausência de rede no sandbox (`getaddrinfo ENOTFOUND registry.npmjs.org`). Deve ser executada em ambiente com acesso à internet antes do deploy.

---

## 5. Áreas Verificadas Sem Vulnerabilidades Críticas Adicionais
- **Webhooks de Pagamento (`vpay`, `stripe`, `kivora`, `mpesa`):** Verificação HMAC-SHA256 / segredo com `timingSafeEqual` e modo *fail-closed* quando o segredo não está configurado; `vpayPricing.ts` calcula preços no servidor; `/api/test/simulate-payment` bloqueado em produção com `blockInProduction()`.
- **Webmail Image Proxy (`src/app/api/webmail/image-proxy/route.ts`):** Protegido contra SSRF via `safeFetchPublicUrl`, valida `content-type` `image/*`, limita a 8 MB e aplica CSP `sandbox` para SVGs.
- **Autenticação & Reset de Password (`src/lib/serverAuth.ts`, `src/app/api/auth/reset-password/route.ts`, `confirm-email/route.ts`):** Cookies `httpOnly`, `sameSite: 'lax'`, `secure` em produção, tokens HMAC-SHA256 com `timingSafeCompare`, invalidação por `passwordChangedAt`, `jti` de uso único e `rateLimit`.
