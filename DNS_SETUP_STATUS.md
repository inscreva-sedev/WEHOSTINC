# Estado da Integração de DNS e Venda de Domínios — WeHostHere

**Data:** 2026-12-14  
**Último commit:** `0d982c9` (`main`)

---

## 1. O que já foi feito

### Correção do erro `500` em `GET /api/dns-zones/[domain]`
- **Causa raiz identificada:** o cluster MongoDB Atlas (plano M0 Free) tinha atingido o limite rígido de **500/500 coleções** em 63 bases de dados, impedindo a criação automática de `wehostheredb.dnszones` e `wehostheredb.dnsrecords`.
- **Limpeza realizada (0 documentos perdidos):**
  - Removidas **4 coleções vazias** em `wehostheredb`: `animes`, `mangas`, `seasons`, `shorts`.
  - Removidas **9 bases de dados 100% vazias** no cluster (16 coleções libertadas):
    `escoladeproducaomusicaldb` (8), `aegisforecastingdb` (1), `aromanaturaldb` (1), `flipdb` (1), `lavatsongodb` (1), `muvdb` (1), `olamundodb` (1), `planactadacadb` (1), `wagaserviced` (1).
- **Estado atual do cluster MongoDB Atlas:** `54` bases de dados | **`483 / 500` coleções** (`17` vagas livres).
- **Zonas confirmadas em produção:**
  - `msservices.co.mz` (`ZONE-MXMXFNWK`, `active`)
  - `inscreva-se.com` (`ZONE-MXMXYBIR`, `active`, 5 registos importados: `2× A` + `3× CAA`)

### Melhorias no código (commits enviados para `origin/main`)
- **`5d86ac9`** — Em `src/app/dashboard/domains/[domain]/dns/page.tsx`: título alterado de `Zona DNS — {domain}` para `Zona DNS - {domain}`.
- **`2284ada`** — Em `src/app/dashboard/domains/[domain]/dns/page.tsx`:
  - Banner de **estado de delegação em tempo real** via `GET /api/tools/dns?domain=...&type=ALL` (`Delegado à WeHostHere`, `Delegação parcial`, `Gerido noutro provedor`).
  - Cartão **"DNS Público Atual (Somente leitura)"** mostrando os registos ativos na internet mesmo para domínios ainda noutro provedor.
  - Botão **"Importar (N)"** para pré-carregar registos compatíveis (`A`, `AAAA`, `CNAME`, `MX`, `TXT`, `SRV`, `CAA`) na zona interna sem duplicar e sem afetar o DNS público.
- **`0d982c9`** — Hardening seguro (sem alterar o comportamento de produção):
  - `src/app/api/dns-zones/[domain]/route.ts`: sufixo aleatório no `id` da zona (`ZONE-...-XXXX`).
  - `src/app/api/dns-zones/[domain]/records/route.ts`: sufixo aleatório no `id` + tratamento de `E11000` em criação concorrente + validação de `zone` nula.
  - `src/lib/reseller.ts`: integração Namecheap agora envia `Nameservers` (`DNS_NAMESERVERS`), usa `RESELLER_CLIENT_IP` e valida `<ApiResponse Status="ERROR">` no XML antes de devolver sucesso.
  - `render.yaml`: declaradas as variáveis DNS e de revenda com `sync: false`.

---

## 2. Como funciona hoje (Arquitetura)

- **Frontend (Vercel):** `/dashboard/domains/[domain]/dns`
- **API de Zonas (Render via rewrite em `next.config.js`):** `/api/dns-zones/*` → `wehostinc.onrender.com`
- **API de Consulta DNS Pública (Vercel direta):** `/api/tools/dns`
- **Banco de dados (MongoDB Atlas):** `wehostheredb.dnszones` e `wehostheredb.dnsrecords`
- **Provider DNS:** `deSEC` (`ns1.desec.io`, `ns2.desec.org`) — gratuito, gere **apenas registos DNS** (não vende nem regista domínios).

> **Importante:** um domínio só passa a usar os registos da WeHostHere depois que os **nameservers no registador** forem alterados para `ns1.desec.io` e `ns2.desec.org`.

---

## 3. O que ainda falta configurar (curto prazo)

### No painel do **Render** (`wehosthere-backend`)
Confirmar que as variáveis abaixo existem **sem aspas duplas literais**:
- `DNS_PROVIDER` = `desec`
- `DESEC_API_TOKEN` = *(token da API do deSEC)*
- `DNS_NAMESERVERS` = `ns1.desec.io,ns2.desec.org`

### Testes de validação em produção
- [ ] Testar o botão **Sincronizar** em `/dashboard/domains/inscreva-se.com/dns` e confirmar que a zona aparece no painel do **deSEC**.
- [ ] Conferir no registador de **`inscreva-se.com`** os NS configurados (foi detetada mistura/propagação entre `ns1/ns2.vercel-dns.com` e `ns1/ns2.turbohostserver.com`, e `SOA` `a.misconfigured.dns.server.invalid` no lado da TurboHost).
- [ ] Escolher **1 domínio piloto** (ou o próximo domínio novo) para testar a delegação real para `ns1.desec.io` / `ns2.desec.org` (site + email + SSL).
  - *Antes de trocar os NS de qualquer domínio antigo:* confirmar e adicionar manualmente subdomínios que a consulta pública não lista (`www`, `mail`, `autoconfig`, `autodiscover`, `_dmarc`, DKIM, `TXT` de verificação Google, etc.).

---

## 4. Onde criar conta para vender domínios diretamente na WeHostHere (Modelo B)

O **deSEC** apenas gere DNS. Para **registar/renovar domínios diretamente pela WeHostHere** (o cliente paga em MZN por M-Pesa/e-Mola/Kivora/Stripe e a WeHostHere paga o atacado por trás):

- **Domínios internacionais (`.com`, `.net`, `.org`, etc.):**
  - **Namecheap API** *(já existe esboço em `src/lib/reseller.ts`)* — criar conta de revenda/API, adicionar saldo pré-pago e colocar o IP de saída do servidor na whitelist (`RESELLER_CLIENT_IP`).
  - **Alternativas:** ResellerClub, OpenSRS (Tucows), Porkbun API.
- **Domínios `.co.mz` / `.mz`:**
  - Normalmente continuam via **registador local / CIUEM** (fluxo semi-automático: cliente paga na WeHostHere → equipa regista e já aponta os NS para `ns1.desec.io` e `ns2.desec.org`).

### Variáveis a preencher no Render quando a conta de revenda estiver pronta
- `RESELLER_PROVIDER` = `namecheap` *(ou o provedor escolhido)*
- `RESELLER_API_USER` = *(utilizador API)*
- `RESELLER_API_KEY` = *(chave API)*
- `RESELLER_CLIENT_IP` = *(IP autorizado na whitelist do registador)*

---

## 5. O que falta no código para automação completa (Modelo A → Modelo B)

- [ ] **Unificar preço do registo de domínios:** hoje há `890 * years` em `src/app/api/domains/register/route.ts` e `3000` em `src/lib/reseller.ts` (definir o preço oficial único).
- [ ] **Ligar pagamento confirmado → registo automático:** quando o webhook confirmar que a `Order` foi paga, chamar `registerDomainWithProvider()` e criar automaticamente a `DnsZone` com os registos iniciais no deSEC.
- [ ] **Completar integração real do provedor escolhido** (se não for Namecheap, implementar a chamada real no `else` de `src/lib/reseller.ts`).
- [ ] **Fluxo de transferências:** código EPP/Auth → pedido pago → iniciar transferência no registador → usar botão **Importar** antes de apontar os NS para `ns1.desec.io` / `ns2.desec.org`.

---

## 6. Pontos de atenção futuros

- **MongoDB Atlas (`483 / 500` coleções):** quando possível, rever os 3 pares de bases de dados duplicados (`crocodilo_vigilante`/`crocodilo_vigilantedb`, `gabrielarmindo`/`gabrielarmindodb`, `neolife`/`neolifedb`) ou planear upgrade do cluster M0.
- **CSP na consola (não relacionado ao DNS):** os avisos de `googlesyndication.com` e `connect.facebook.net` vêm da diretiva `script-src` em `next.config.js`.
