# Store27 Eletros

Loja online independente de eletrônicos com integração **nativa** ao **Mercado Pago Brasil** utilizando exclusivamente a **API de Orders (`/v1/orders`)** e **MercadoPago.js V2** em **Checkout Transparente** (pagamento 100% dentro da própria loja, sem redirecionamento externo e sem uso da API legada de Payments).

---

## Stack

- **Frontend & Backend:** Next.js (App Router) + TypeScript
- **Estilização:** Tailwind CSS v4
- **Banco de Dados & Segurança:** Supabase (PostgreSQL + Row Level Security)
- **Pagamentos:** Mercado Pago Brasil — API de Orders (`/v1/orders`) + MercadoPago.js V2 (`Application ID: 63470033331856`)
- **Hospedagem:** Vercel (Produção e Preview)

---

## Funcionalidades de Pagamento (Checkout Transparente)

- **Pix:** geração de QR Code em imagem (`qr_code_base64`) e código **Pix Copia e Cola** (`qr_code`) com atualização automática de status em tempo real.
- **Cartão de Crédito:** campos PCI criptografados (iframe) pelo **MercadoPago.js V2**, detecção automática de bandeira (BIN), consulta de banco emissor e parcelamento em **até 12x** conforme disponibilidade da conta, com tokenização segura de uso único.
- **Boleto Bancário:** emissão registrada com endereço completo do pagador, linha digitável para cópia imediata e link oficial do boleto (`ticket_url`).

---

## Rotas de Backend

| Método | Rota | Responsabilidade |
| --- | --- | --- |
| `POST` | `/api/mercadopago/checkout` | Valida carrinho, busca preços e estoque exclusivamente no Supabase, cria `orders` + `order_items`, chama `POST /v1/orders` com `X-Idempotency-Key` e retorna dados do pagamento + token de acesso do pedido. |
| `POST` | `/api/mercadopago/webhook` | Valida assinatura `x-signature` (HMAC-SHA256 com `data.id` em minúsculas), aplica idempotência em `webhook_events`, consulta `GET /v1/orders/{id}` diretamente no Mercado Pago e atualiza `orders` e `payments` no Supabase. |
| `GET` | `/api/mercadopago/status/[orderId]` | Verifica propriedade do pedido via `x-order-token` (comparação em tempo constante contra `access_token_hash`), reconcilia status com `GET /v1/orders/{id}` quando em aberto e retorna o resumo atualizado. |
| `GET` | `/api/products` | Lista produtos ativos do catálogo respeitando RLS (`active = true`). |

---

## URL Exata do Webhook para Cadastrar no Mercado Pago

Após publicar na Vercel (ou usar um túnel HTTPS em desenvolvimento), cadastre exatamente esta URL no painel do Mercado Pago:

```text
https://<SEU-DOMINIO-VERCEL>/api/mercadopago/webhook
```

Exemplo com domínio padrão da Vercel:

```text
https://store27eletros.vercel.app/api/mercadopago/webhook
```

### Como configurar no Painel de Desenvolvedores do Mercado Pago

1. Acesse **Mercado Pago Developers → Suas integrações** e abra a aplicação **`63470033331856`**.
2. No menu lateral, clique em **Webhooks → Configurar notificações**.
3. Configure URLs separadas usando o seletor **Teste / Produção**:
   - **Modo Teste:** URL do seu ambiente de Preview/Staging (`https://<preview-ou-tunnel>/api/mercadopago/webhook`).
   - **Modo Produção:** URL de produção (`https://<seu-dominio-vercel>/api/mercadopago/webhook`).
4. Marque o tópico **Order (Orders API / `order`)**.
5. Salve e revele a **Assinatura secreta** gerada — salve-a na variável `MERCADO_PAGO_WEBHOOK_SECRET`.

---

## Credenciais Pendentes de Preenchimento

Copie `.env.example` para `.env.local` (desenvolvimento) e configure as mesmas variáveis na **Vercel** (separando `Preview/Development` com credenciais de **Teste** e `Production` com credenciais de **Produção**):

| Variável | Onde obter | Escopo | Status |
| --- | --- | --- | --- |
| `MERCADO_PAGO_APPLICATION_ID` | Painel Mercado Pago Developers | Servidor | **Preenchido (`63470033331856`)** |
| `NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY` | Mercado Pago → Credenciais (Public Key) | Público (Frontend) | **Pendente** |
| `MERCADO_PAGO_ACCESS_TOKEN` | Mercado Pago → Credenciais (Access Token) | **Segredo (Servidor)** | **Pendente** |
| `MERCADO_PAGO_WEBHOOK_SECRET` | Mercado Pago → Webhooks → Assinatura secreta | **Segredo (Servidor)** | **Pendente** |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API → Project URL | Público | **Pendente** |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API → `anon` key | Público | **Pendente** |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → `service_role` key | **Segredo (Servidor)** | **Pendente** |
| `NEXT_PUBLIC_SITE_URL` | URL pública da loja (ex.: `https://store27eletros.vercel.app`) | Público | **Pendente em produção** |

> **Nunca** exponha `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_WEBHOOK_SECRET` ou `SUPABASE_SERVICE_ROLE_KEY` com prefixo `NEXT_PUBLIC_` nem commite `.env.local`.

---

## Banco de Dados (Supabase SQL Migrations)

As migrations versionadas estão em `supabase/migrations/`:

1. `supabase/migrations/202612310001_initial_schema.sql` — Cria as tabelas `products`, `orders`, `order_items`, `payments` e `webhook_events`, índices, triggers de `updated_at` e ativa **Row Level Security (RLS)** com política restritiva (*deny-by-default* nas tabelas sensíveis; leitura pública apenas de `products` ativos).
2. `supabase/migrations/202612310002_seed_products.sql` — Popula o catálogo inicial da Store27 Eletros de forma idempotente (`ON CONFLICT DO NOTHING`).

### Como aplicar no Supabase

- **Via SQL Editor (painel web):** cole e execute `202612310001_initial_schema.sql` e depois `202612310002_seed_products.sql`.
- **Via Supabase CLI:**

```bash
supabase link --project-ref <SEU_PROJECT_REF>
supabase db push
```

---

## Desenvolvimento Local (Sem Cobranças Reais)

> **Importante:** Durante o desenvolvimento local, utilize **exclusivamente credenciais do ambiente de Teste** do Mercado Pago. Não realize cobranças reais em ambiente de desenvolvimento.

```bash
# 1. Instalar dependências
npm install

# 2. Criar arquivo de ambiente local
cp .env.example .env.local
# Preencha .env.local com credenciais de TESTE do Mercado Pago e seu projeto Supabase

# 3. Rodar testes automatizados e checagem de tipos
npm run typecheck
npm run test
npm run lint

# 4. Iniciar servidor local
npm run dev
```

Acesse `http://localhost:3000`.

### Testes recomendados no ambiente Sandbox/Teste do Mercado Pago

- **Pix de teste:** use credenciais de Teste e nome do pagador `APRO` para simular criação (`action_required`) seguida de aprovação automática.
- **Cartão de teste:** utilize os cartões oficiais de teste da documentação do Mercado Pago Brasil com os nomes de titular de aprovação/recusa (`APRO`, `OTHE`, `CONT`, `CALL`, `FUND`, `SECU`, `EXPI`, `FORM`).
- **Boleto de teste:** gera uma order em `action_required` (`waiting_payment`) com linha digitável e `ticket_url`.
- **Webhook:** use o botão **Simular notificação** no painel do Mercado Pago apontando para o seu endpoint HTTPS e valide o registro na tabela `webhook_events`.

---

## Deploy na Vercel

1. Conecte o repositório `ruhtrasoriedem/store27eletros` na **Vercel** (`Add New → Project`).
2. Configure o Framework Preset como **Next.js** (detectado automaticamente).
3. Cadastre todas as variáveis de ambiente listadas em `.env.example`:
   - Em **Development / Preview:** use credenciais de **Teste** do Mercado Pago.
   - Em **Production:** use credenciais de **Produção** do Mercado Pago e defina `NEXT_PUBLIC_SITE_URL=https://<seu-dominio>`.
4. Faça o deploy e copie a URL final de produção.
5. Cadastre `https://<seu-dominio>/api/mercadopago/webhook` no painel de Webhooks do Mercado Pago (tópico `Order`), revele o segredo gerado, salve em `MERCADO_PAGO_WEBHOOK_SECRET` na Vercel e faça um redeploy.

---

## Arquitetura de Segurança Aplicada

- **Preços exclusivamente no backend:** `POST /api/mercadopago/checkout` ignora quaisquer valores enviados pelo frontend, consulta os produtos ativos no Supabase e calcula subtotal, frete e total em centavos inteiros.
- **Reconciliação de valores:** antes de marcar um pedido como `paid`, o backend compara `total_amount` e `total_paid_amount` retornados por `GET /v1/orders/{id}` contra `orders.total_cents`.
- **Zero dados sensíveis de cartão:** campos PCI rodam dentro de iframes do MercadoPago.js V2; o backend bloqueia explicitamente qualquer payload que contenha `cardNumber`, `cvv` ou `securityCode` e remove o `token` antes de salvar metadados diagnósticos.
- **Validação de propriedade do pedido:** cada pedido gera um token criptográfico aleatório armazenado apenas como hash SHA-256 (`access_token_hash`), exigido via header `x-order-token` em `GET /api/mercadopago/status/[orderId]`.
- **Idempotência ponta a ponta:** `X-Idempotency-Key` no `POST /v1/orders` e chave única `event_key` na tabela `webhook_events` contra reenvios concorrentes.
- **Logs sanitizados:** mensagens de erro removem tokens Bearer, credenciais `APP_USR-`/`TEST-` e JWTs antes de qualquer persistência.
