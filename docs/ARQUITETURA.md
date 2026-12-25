# Fina — Documento de Arquitetura

> Sistema de controle e **planejamento** financeiro **multiusuário**, orientado a eventos (NATS). Roda 100% na sua máquina, com **front-end** (Next.js) e **back-end** (API + worker NestJS) em pastas separadas.
>
> Este documento é a fonte de verdade da arquitetura. Toda decisão relevante está aqui com o motivo, e toda funcionalidade tem caso de uso escrito (§7).
>
> Versão **v3 (consolidada)**: junta o documento original (v1) e a revisão de escopo (v2), acrescenta a arquitetura em camadas (§4), a separação física front/back (§5) e o catálogo completo de casos de uso (§7). As seções 17, 18 e 19 registram, em ordem, o que cada revisão mudou — inclusive os erros encontrados na v2 e corrigidos aqui.

## Sumário

| #     | Seção                        | O que responde                                              |
| ----- | ---------------------------- | ----------------------------------------------------------- |
| 1     | Visão geral                  | O que é e quais princípios não se negociam                  |
| 2     | Stack                        | Cada tecnologia e por quê                                   |
| 3     | Topologia                    | Quais processos sobem e como conversam                      |
| 4     | **Arquitetura em camadas**   | Onde cada tipo de código mora e o que pode importar o quê   |
| 5     | **Estrutura do repositório** | `frontend/`, `backend/` e `shared/` pasta a pasta           |
| 6     | Funcionalidades              | O escopo em uma página                                      |
| 7     | **Casos de uso**             | O catálogo completo, com ator, regra, exceções e endpoint   |
| 8     | Modelo de dados              | Tabelas, campos, índices e derivados                        |
| 9     | Eventos e worker             | Subjects, garantias, crons e regras críticas                |
| 10    | API (REST)                   | Rotas, pipeline e autenticação                              |
| 11    | Front-end                    | Proxy, estado, SSE, telas e o sistema visual                |
| 12    | Como roda                    | Docker, `.env`, backup                                      |
| 13    | Segurança                    | Ameaças tratadas e como                                     |
| 14    | Testes                       | O que é testado em cada nível                               |
| 15    | Roadmap                      | Ordem de entrega                                            |
| 16    | Decisões tomadas             | Respostas fechadas                                          |
| 17–19 | Revisões                     | v1 crítica, v2 escopo, v3 consolidação                      |
| 20–21 | O que mudou na prática       | A construção contra o documento, e o redesenho da interface |
| 22    | **Etapa 11**                 | Sugestões, simulação, variação, fecho do mês e PWA          |
| 23    | **Etapa 12**                 | Paleta Ardósia, tema, Início, importação por banco          |
| 24    | **Livre até o fim do mês**   | O cálculo, o que entra nele e o que não conta duas vezes    |
| 25    | **Calma**                    | O visual recomeçado em cima do livre                        |
| 26    | **Grafite**                  | O rio do mês, a navegação fixa e a cor com significado      |

---

## 1. Visão geral

**Objetivo:** controlar e **planejar** o dinheiro. Registrar o que entrou e saiu, saber para onde o dinheiro vai e, principalmente, **prever** o que vai acontecer: quanto está previsto para entrar (fixo, variável ou incerto), quanto vai sair, quanto vai sobrar em cada mês e quanto é preciso guardar para cumprir as metas. Contas, cartões, transações, lançamentos previstos, orçamentos, metas, previsão de fluxo de caixa e relatórios, com importação de extratos para não precisar digitar tudo na mão. Serve N usuários, cada um com seus dados isolados, com a opção de compartilhar um espaço (ex.: casal).

**Princípios:**

1. **Local-first.** Um `docker compose up` sobe tudo. Nada depende de serviço externo. Seus dados ficam em volumes Docker no seu disco, com script de backup.
2. **Front-end e back-end separados fisicamente.** `frontend/` e `backend/` são duas árvores independentes que só se falam por HTTP, usando contratos que vivem em `shared/`. O front nunca importa código do back — e o lint quebra o build se tentar (§4.3).
3. **API e worker desacoplados.** Os dois só se falam por eventos no NATS. O que eles compartilham vive em `backend/packages/`.
4. **Multiusuário e multi-workspace desde o dia 1.** Todo dado financeiro pertence a um **workspace**; usuários são membros com papéis. Isolamento garantido em toda query.
5. **Fonte única de verdade = transações (passado) + lançamentos previstos (futuro).** Saldo, fatura, orçamento, meta e previsão são sempre **calculados** na hora da leitura. Nunca existe um número pré-calculado que possa estar desatualizado quando o usuário olha.
6. **Dinheiro nunca é `float`.** Todo valor é inteiro em centavos.
7. **Nada é apagado de verdade.** Soft delete + log de auditoria.
8. **Escrita síncrona, efeitos colaterais assíncronos.** A API grava e responde. O que não precisa acontecer _antes_ da resposta (parsear extrato, mandar e-mail, checar alerta de orçamento) vira evento e roda no worker.
9. **Um único caminho de escrita.** Toda escrita financeira, venha da API ou do worker, passa pelos casos de uso de `backend/packages/core`. Regras de fatura, parcela, auditoria e outbox existem em um lugar só.
10. **Dependência aponta para dentro.** Apresentação → aplicação → domínio. O domínio não conhece banco, HTTP nem fila (§4.3).
11. **TypeScript de ponta a ponta.** Schemas Zod em `shared/` validam formulário, request e evento — os três com o mesmo código.

---

## 2. Stack

| Camada                  | Tecnologia                                                                                        | Por quê                                                                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Front                   | **Next.js 15** (App Router) + TypeScript                                                          | Pedido seu. Também atua como **proxy** da API (`/api/*` → `api:3001`) para que browser, cookies e SSE fiquem numa única origem.                                                                  |
| UI                      | **Tailwind CSS** + **shadcn/ui**                                                                  | Componentes acessíveis, código no repo, tema claro/escuro.                                                                                                                                       |
| Estado servidor (front) | **TanStack Query**                                                                                | Cache, refetch, invalidação por evento SSE.                                                                                                                                                      |
| Formulários             | **react-hook-form** + **Zod**                                                                     | Mesmo schema da API valida no browser.                                                                                                                                                           |
| Filtros na URL          | **nuqs**                                                                                          | Período e filtros viram link compartilhável.                                                                                                                                                     |
| Gráficos                | **Recharts**                                                                                      | Suficiente para dashboards financeiros.                                                                                                                                                          |
| API                     | **NestJS 11** (Node 24)                                                                           | Modular, DI, guards, pipes, transporte NATS nativo.                                                                                                                                              |
| Worker                  | **NestJS 11** (híbrido: consumidor NATS + cron)                                                   | Mesmo framework e padrão de módulo. Sem HTTP público.                                                                                                                                            |
| Mensageria              | **NATS 2.10 + JetStream**                                                                         | Um binário leve, persistência, _at-least-once_, subjects hierárquicos. Mais simples que Kafka/RabbitMQ para este porte.                                                                          |
| ORM                     | **Prisma 6**                                                                                      | Schema declarativo, migrations, tipagem gerada. Isolado em `backend/packages/db`.                                                                                                                |
| Banco                   | **PostgreSQL 16**                                                                                 | Robusto, agregações rápidas com índice. Um banco para os dois serviços (§9.5).                                                                                                                   |
| Validação               | **Zod** (via `nestjs-zod`)                                                                        | Um schema = DTO + validação + tipo, compartilhado com o front.                                                                                                                                   |
| Auth                    | **JWT** em cookie `httpOnly` + **argon2** + refresh rotativo                                      | Sessões por usuário, revogáveis.                                                                                                                                                                 |
| Tempo real              | **SSE** na API, proxiado pelo Next                                                                | Só servidor → cliente. Mais simples que WebSocket.                                                                                                                                               |
| Arquivos                | Disco local (`./data/uploads`), volume compartilhado API/worker                                   | Sem S3.                                                                                                                                                                                          |
| E-mail (opcional)       | **Nodemailer** + SMTP; **Mailpit** em dev                                                         | Convites, reset, alertas. Sem SMTP, só in-app.                                                                                                                                                   |
| Monorepo                | **pnpm workspaces** + **Turborepo**                                                               |                                                                                                                                                                                                  |
| Infra local             | **Docker Compose**                                                                                |                                                                                                                                                                                                  |
| Observabilidade         | **pino** (JSON com `requestId`/`eventId`) + `/health` por serviço + NATS monitor `:8222`          |                                                                                                                                                                                                  |
| Testes                  | **Vitest** + **Supertest** + **Testcontainers** (Postgres e NATS reais) + **Playwright** (fase 2) |                                                                                                                                                                                                  |
| Qualidade               | ESLint + Prettier + Husky + GitHub Actions + **`no-restricted-imports` por bloco**                | A regra de dependência da §4.3 falha no CI, não vira boa intenção. A checagem é pelo especificador do import (`@fina/core`), que é exato porque todo cruzamento entre pacotes acontece por nome. |

**Alternativas descartadas:**

- _Monólito sem worker_: cron dentro da API impede réplicas e importação grande trava request.
- _Seis microserviços por entidade_: transação, fatura e orçamento são acoplados; separar bancos criaria consistência eventual onde você precisa de consistência forte. A fronteira certa hoje é **síncrono vs. assíncrono**.
- _Read model / view materializada para relatórios_: cria o problema "lancei e o dashboard não mudou". O volume (dezenas de milhares de linhas por workspace) é resolvido por índice. Fica como otimização futura documentada (§9.5).
- _RabbitMQ / Kafka / BullMQ_: mais pesados ou só fila. NATS JetStream cobre pub/sub + fila + replay num container.
- _SQLite_: sem concorrência real entre dois serviços.
- _FastAPI_, _tRPC_, _Next full-stack_: perdem os contratos compartilhados ou a separação front/back que este documento exige.
- _Dois repositórios separados (um front, um back)_: perderia o contrato tipado compartilhado e obrigaria a publicar um pacote npm a cada campo novo. A separação aqui é por **pasta + regra de lint**, que dá o mesmo isolamento sem esse custo. Se um dia os times se separarem, `shared/` vira o pacote publicado e cada pasta vira um repo, sem reescrever nada.

---

## 3. Topologia

```
                 ┌───────────────────────────┐
   browser ─────►│  web (Next) :3000         │   frontend/web
                 │  · páginas                │
                 │  · /api/* ──proxy──┐      │
                 └────────────────────┼──────┘
                                      ▼
                            ┌──────────────┐
                            │  api (Nest)  │   backend/apps/api
                            │  :3001       │
                            └──┬───────┬───┘
                               │ SQL   │ publish / core-subscribe (SSE)
                               ▼       ▼
                     ┌───────────┐  ┌──────────────┐
                     │ postgres  │  │ nats (JS)    │
                     └───────────┘  └──────┬───────┘
                           ▲               │ durable consumers
                           │ SQL           ▼
                        ┌──┴──────────────────┐
                        │  worker (Nest)      │   backend/apps/worker
                        │  · imports          │
                        │  · crons            │
                        │  · notifications    │
                        │  · alertas          │
                        └─────────┬───────────┘
                                  │ SMTP
                                  ▼
                              mailpit (dev)
```

- **web**: o browser só fala com `localhost:3000`. O Next reescreve `/api/*` para a API. Sem CORS, cookie numa origem só, SSE atravessa o proxy. Em produção esse papel pode passar para um Caddy/Traefik sem mudar nada no código.
- **api**: dona das escritas que o usuário faz. Publica eventos _depois_ do commit (outbox, §9.3).
- **worker**: consome eventos e roda crons. Escreve via `backend/packages/core`, o mesmo código da API.
- Cada serviço pode ter N réplicas: API é stateless; worker usa _queue groups_ e locks no Postgres.

---

## 4. Arquitetura em camadas

Esta seção existe para responder uma pergunta só: **quando eu for escrever uma linha de código, onde ela vai?** Se a resposta estiver clara, a arquitetura se mantém sozinha ao longo dos meses.

### 4.1 Estilo arquitetural

**Monólito modular em camadas, com dois runtimes no back-end e um front-end desacoplado.**

Três blocos físicos no repositório:

| Bloco       | O que é                                                                 | Roda onde            |
| ----------- | ----------------------------------------------------------------------- | -------------------- |
| `frontend/` | O aplicativo Next.js. Só apresentação e acesso a dados por HTTP.        | browser + Node (SSR) |
| `backend/`  | API HTTP, worker e as camadas de aplicação, domínio e infraestrutura.   | Node                 |
| `shared/`   | O contrato entre os dois: schemas Zod, enums, tipos, utilitários puros. | ambos                |

Por que não "clean architecture" com interface para tudo: o custo de uma porta/adaptador para cada repositório não se paga num sistema de um banco só. O que se aproveita da ideia — e é obrigatório aqui — é a **regra de dependência** (§4.3) e um **domínio puro e testável** sem I/O.

### 4.2 As camadas

```
┌──────────────────────────── frontend/ ──────────────────────────────────┐
│ APRESENTAÇÃO   páginas Next, layouts, componentes, gráficos, formulários│
│ ACESSO A DADOS hooks TanStack Query + api-client + stream SSE           │
└────────────────────────────────┬────────────────────────────────────────┘
                                 │  HTTP/JSON validado pelos schemas de shared/
┌────────────────────────────────▼─────────── backend/ ───────────────────┐
│ INTERFACE      apps/api: controllers, guards, pipes, filtros            │
│                apps/worker: consumers NATS, jobs de cron                │
│                   ↓ só chama caso de uso, nunca Prisma                  │
│ APLICAÇÃO      packages/core: casos de uso (escrita) e queries (leitura)│
│                Único caminho de escrita: $transaction + audit + outbox  │
│                   ↓ usa regra pura e repositório                        │
│ DOMÍNIO        packages/domain: funções puras, sem I/O, sem framework   │
│                resolveInvoice, splitInstallments, expandOccurrences,    │
│                computeForecast, savingsPlan, computeInvoice             │
│ INFRAESTRUTURA packages/db (Prisma), packages/events (NATS),            │
│                adapters de mail e storage                               │
└─────────────────────────────────────────────────────────────────────────┘
                 shared/  contracts · utils · parsers
                 (não depende de nada; todo mundo depende dele)
```

Leitura do diagrama: **a seta sempre desce**. Interface conhece aplicação; aplicação conhece domínio e infraestrutura; domínio não conhece ninguém. `shared/` é folha: não importa nada do projeto.

### 4.3 Regra de dependência

```
frontend/web         ──►  shared/*
backend/apps/api     ──►  shared/*  backend/packages/{core, events}
backend/apps/worker  ──►  shared/*  backend/packages/{core, events}
backend/packages/core    ──►  shared/*  backend/packages/{domain, db, events}
backend/packages/events  ──►  shared/contracts
backend/packages/domain  ──►  shared/{contracts, utils, parsers}
backend/packages/db      ──►  (só Prisma)
shared/*                 ──►  (nada do projeto)
```

Proibições que o ESLint transforma em erro de build (`tooling/eslint-config/index.mjs`):

| Proibido                                                           | Motivo                                                                                                 |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `frontend/**` importar `backend/**`                                | É a separação inteira. Se o front precisa de algo do back, isso vira endpoint ou desce para `shared/`. |
| `apps/api` ou `apps/worker` usar `PrismaClient` direto             | Fura o caminho único de escrita: some a auditoria e o outbox.                                          |
| `packages/domain` importar `@prisma/client`, `nats` ou `@nestjs/*` | Domínio com I/O deixa de ser testável em milissegundos.                                                |
| `packages/core` importar `@nestjs/*` ou `express`                  | Amarra a regra de negócio ao framework HTTP; o worker também usa esse código.                          |
| `shared/**` importar qualquer coisa do projeto                     | `shared` é folha; ciclo aqui trava o build dos dois lados.                                             |
| `frontend` e `backend` definirem o mesmo tipo duas vezes           | O contrato tem um dono só: `shared/contracts`.                                                         |

### 4.4 Onde colocar cada tipo de código

| Você vai escrever…               | Vai em                                 | Exemplo                                                                      |
| -------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------- |
| Regra de negócio pura, sem banco | `backend/packages/domain`              | `resolveInvoice`, `splitInstallments`, `computeForecast`                     |
| Escrita que toca o banco         | `backend/packages/core/<área>/`        | `createTransaction`, `payInvoice`, `confirmOccurrence`                       |
| Consulta de leitura / relatório  | `backend/packages/core/queries/`       | `getCashflow`, `getInvoiceWithTotals` — sem transação, sem audit, sem outbox |
| Schema de request/response       | `shared/contracts`                     | `createTransactionSchema` + tipo inferido                                    |
| Enum compartilhado               | `shared/contracts/enums.ts`            | `TransactionType`, `PlannedCertainty`                                        |
| Formatação de dinheiro/data      | `shared/utils`                         | `formatCents`, `endOfFinancialMonth`                                         |
| Leitura de arquivo OFX/CSV       | `shared/parsers`                       | `parseOfx`, `parseCsv` — o front usa no preview, o worker na importação      |
| Rota, status HTTP, guard         | `backend/apps/api/src/modules/<área>`  | `TransactionsController`                                                     |
| Reação a evento                  | `backend/apps/worker/src/consumers`    | `BudgetAlertConsumer`                                                        |
| Tarefa agendada                  | `backend/apps/worker/src/jobs`         | `InvoicesCloseJob`                                                           |
| Definição de evento              | `backend/packages/events`              | subject, envelope, Zod do payload                                            |
| Tela, formulário, gráfico        | `frontend/web/src/features/<área>`     | `TransactionSheet`                                                           |
| Hook de dados e invalidação      | `frontend/web/src/features/<área>/api` | `useTransactions`, `useCreateTransaction`                                    |

Regra prática para decidir entre `domain` e `core`: **se a função precisa saber o que está no banco, é `core`; se ela consegue receber tudo por parâmetro, é `domain`.** Na dúvida, escreva em `domain` e deixe o `core` buscar os dados e chamar.

### 4.5 Anatomia de um módulo da API

Todo módulo em `backend/apps/api/src/modules/` tem a mesma forma, e nenhuma regra de negócio dentro:

```
modules/transactions/
├── transactions.module.ts       # DI: registra controller e serviço
├── transactions.controller.ts   # rota, @RequireRole, status HTTP, nada mais
├── transactions.service.ts      # monta o Ctx e chama o caso de uso do core
└── dto/                         # re-export dos schemas de shared/contracts
```

```ts
// backend/apps/api/src/modules/transactions/transactions.controller.ts
@Controller('workspaces/:wsId/transactions')
@UseGuards(JwtAuthGuard, WorkspaceMemberGuard)
export class TransactionsController {
  constructor(private readonly service: TransactionsService) {}

  @Post()
  @RequireRole('EDITOR')
  create(@Ctx() ctx: RequestCtx, @Body() body: CreateTransactionInput) {
    return this.service.create(ctx, body); // sem regra de negócio aqui
  }
}
```

O controller tem três responsabilidades e só elas: **autorizar, validar e traduzir para o caso de uso**. Se aparecer um `if` sobre fatura, parcela ou saldo dentro de um controller, ele está no lugar errado.

### 4.6 Anatomia de um caso de uso

Todo caso de uso de escrita em `backend/packages/core` obedece ao mesmo contrato: recebe um `Ctx` (`{ prisma, workspaceId, actorId, requestId? }`), abre **uma** transação e, dentro dela, grava a entidade, a auditoria e o outbox. Sem exceção — é isso que garante que nenhum evento sai sem o dado ter sido gravado.

```ts
// backend/packages/core/src/transactions/create-transaction.ts
export async function createTransaction(ctx: Ctx, input: CreateTransactionInput) {
  return ctx.prisma.$transaction(async (tx) => {
    const invoiceId = await resolveInvoiceFor(tx, input); // domain + db
    const t = await tx.transaction.create({
      data: { ...input, invoiceId, workspaceId: ctx.workspaceId, createdById: ctx.actorId },
    });
    await audit(tx, ctx, 'Transaction', t.id, 'CREATE', null, t);
    await outbox(tx, TransactionCreated, {
      workspaceId: ctx.workspaceId,
      userId: ctx.actorId,
      data: pick(t),
    });
    return t;
  });
}
```

Consequência prática: a API e o worker chamam exatamente esta função. Uma transação criada à mão na tela e uma criada pelo cron de `autoConfirm` passam pelo mesmo código, geram a mesma auditoria e o mesmo evento.

### 4.7 Anatomia de uma feature no front

```
frontend/web/src/features/transactions/
├── api/          # useTransactions, useCreateTransaction (TanStack Query)
├── components/   # TransactionTable, TransactionSheet, TransactionRow
├── hooks/        # useTransactionFilters (nuqs)
└── model.ts      # tipos derivados dos contratos de shared/
```

Regras do front:

- Nenhum `fetch` solto: tudo passa pelo `api-client`, que trata 401, `Idempotency-Key` e `requestId`.
- Nenhum tipo de resposta escrito à mão: importa de `@fina/contracts`.
- Nenhum cálculo financeiro: o número vem pronto da API. O front formata, não calcula. A única exceção é o **preview** da importação, que usa o mesmo parser de `shared/parsers` que o worker usa.

### 4.8 Como adicionar uma funcionalidade nova

A ordem importa: de dentro para fora, com teste antes do que vem depois.

1. **Contrato** — schema Zod e tipo em `shared/contracts`.
2. **Regra pura** — função em `backend/packages/domain` + teste unitário com os casos de borda.
3. **Caso de uso** — `backend/packages/core`: `$transaction` + `audit` + `outbox`.
4. **Evento** — se há efeito assíncrono, subject e payload em `backend/packages/events`.
5. **Rota** — módulo em `backend/apps/api`, com guard e papel mínimo.
6. **Reação** — consumer ou job em `backend/apps/worker`, se o passo 4 existiu.
7. **Tela** — feature em `frontend/web`, com hook e invalidação por SSE.
8. **Teste de integração** — Testcontainers, cobrindo isolamento por workspace.
9. **Caso de uso escrito** — uma linha nova na tabela da §7. Funcionalidade sem caso de uso documentado não entra.

### 4.9 Convenções

| Item                    | Convenção                                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| Pacotes                 | `@fina/<nome>`: `web`, `api`, `worker`, `core`, `domain`, `db`, `events`, `contracts`, `utils`, `parsers` |
| Arquivos                | `kebab-case.ts`; um caso de uso por arquivo, com o nome do caso de uso                                    |
| Funções de domínio      | verbo no infinitivo em inglês: `resolveInvoice`, `computeForecast`                                        |
| Rotas                   | plural, em inglês, sempre sob `/workspaces/:wsId/` quando for dado financeiro                             |
| Telas e pastas do front | português, como o usuário vê: `transacoes/`, `planejamento/`, `previsao/`                                 |
| Dinheiro                | sempre `...Cents`, `Int`; nunca `amount` sozinho                                                          |
| Datas de negócio        | `date` (sem hora); datas de sistema, `TIMESTAMPTZ`                                                        |
| Eventos                 | `<agregado>.<ação no passado>`: `transaction.created`, `invoice.closed`                                   |

---

## 5. Estrutura do repositório

```
Fina/
├── frontend/
│   └── web/                          # @fina/web — Next.js :3000 (+ proxy /api → api)
│       ├── src/
│       │   ├── app/
│       │   │   ├── (auth)/           # login, register, forgot-password, invite/[token]
│       │   │   └── (app)/
│       │   │       ├── w/[wsId]/     # layout autenticado + seletor de workspace
│       │   │       │   ├── page.tsx          # Início: o livre até o fim do mês
│       │   │       │   ├── lancar/  transacoes/  contas/  cartoes/[id]/faturas/
│       │   │       │   ├── categorias/  orcamentos/  metas/  planejamento/  previsao/
│       │   │       │   ├── relatorios/  fecho/  sugestoes/  importar/
│       │   │       │   └── workspace/        # membros, convites, exportar, config
│       │   │       ├── notificacoes/  workspaces/novo/
│       │   │       ├── configuracoes/        # perfil, senha, sessões
│       │   │       └── admin/                # role=ADMIN
│       │   ├── components/           # UI genérica — sem regra de negócio
│       │   ├── features/             # uma pasta por área (§4.7)
│       │   ├── lib/                  # api-client, format, query-keys, use-modal, page-title
│       │   ├── providers/            # QueryClient, tema, ocultar valores, workspace atual
│       │   └── middleware.ts         # redireciona para /login se não há cookie
│       ├── next.config.ts            # rewrites /api/* → API_INTERNAL_URL
│       └── package.json
│
├── backend/
│   ├── apps/
│   │   ├── api/                      # @fina/api — NestJS HTTP :3001
│   │   │   └── src/
│   │   │       ├── common/           # guards (Jwt, WorkspaceMember, Role),
│   │   │       │                     # interceptors (RequestId, Idempotency), filters, pipes
│   │   │       ├── events/           # OutboxRelay, NATS
│   │   │       ├── modules/          # admin auth finance health imports invitations me
│   │   │       │                     # notifications system workspaces
│   │   │       └── main.ts
│   │   │
│   │   └── worker/                   # @fina/worker — NestJS híbrido, só /health em :3002
│   │       └── src/
│   │           ├── consumers/        # import, notification, budget-alert
│   │           ├── jobs/             # planned-items (autoConfirm + lembretes), forecast-alerts,
│   │           │                     # invoices (close + due-soon), outbox-fallback, cleanup,
│   │           │                     # catch-up (o que venceu com o servidor desligado)
│   │           ├── mail/             # Nodemailer + templates
│   │           └── main.ts
│   │
│   └── packages/
│       ├── core/                     # @fina/core — APLICAÇÃO. Casos de uso e queries.
│       │   └── src/
│       │       ├── finance/          # contas, lançamentos, faturas, previstos, metas, relatórios
│       │       ├── auth/  workspaces/  notifications/  system/
│       │       └── ctx.ts  audit.ts  outbox.ts  transaction.ts  idempotency.ts
│       ├── domain/                   # @fina/domain — DOMÍNIO. Funções puras, sem I/O.
│       │   └── src/                  # resolveInvoice, splitInstallments, computeBalance,
│       │                             # expandOccurrences, estimateVariable, computeForecast,
│       │                             # savingsPlan, computeInvoice, projectGoal, importHash,
│       │                             # computeFreeUntilMonthEnd
│       ├── db/                       # @fina/db — INFRA. schema.prisma, migrations, seed, client
│       └── events/                   # @fina/events — INFRA. subjects, envelope, Zod por evento,
│                                     # publish/subscribe tipados
│
├── shared/
│   ├── contracts/                    # @fina/contracts — Zod de request/response, DTOs, enums
│   ├── utils/                        # @fina/utils — money.ts, dates.ts (puros, sem dependência)
│   └── parsers/                      # @fina/parsers — OFX, CSV, notificação e frase (front e worker)
│
├── tooling/
│   ├── e2e/                          # Playwright: roteiro multiusuário, capturas e teclado
│   ├── eslint-config/                # inclui a regra de fronteira da §4.3
│   └── tsconfig/
│
├── docker/       (api.Dockerfile, worker.Dockerfile, web.Dockerfile)
├── scripts/      (backup.sh, restore.sh, demo.ts)
├── data/         (gitignored: uploads/, backups/)
├── docs/         (ARQUITETURA.md, PLANO-DE-IMPLEMENTACAO.md, PLANO-UX.md)
├── docker-compose.yml  .env.example  turbo.json  pnpm-workspace.yaml  package.json
```

`pnpm-workspace.yaml`:

```yaml
packages:
  - 'frontend/*'
  - 'backend/apps/*'
  - 'backend/packages/*'
  - 'shared/*'
  - 'tooling/*'
```

| Pacote                       | Camada       | Conteúdo                                | Quem usa                       |
| ---------------------------- | ------------ | --------------------------------------- | ------------------------------ |
| `@fina/contracts`            | contrato     | Zod de request/response, DTOs, enums    | web, api, worker, core, events |
| `@fina/utils`                | contrato     | `money.ts`, `dates.ts` — puros          | todos                          |
| `@fina/parsers`              | contrato     | OFX e CSV → linhas normalizadas         | web (preview), domain, worker  |
| `@fina/domain`               | domínio      | funções puras (§9.6)                    | core                           |
| `@fina/core`                 | aplicação    | casos de uso e queries                  | api, worker                    |
| `@fina/db`                   | infra        | Prisma schema, migrations, seed, client | core                           |
| `@fina/events`               | infra        | subjects, envelope, publish/subscribe   | api, worker, core              |
| `@fina/web`                  | apresentação | Next.js                                 | —                              |
| `@fina/api` / `@fina/worker` | interface    | NestJS                                  | —                              |

---

## 6. Funcionalidades

### 6.1 Usuários, workspaces e acesso (MVP)

| Área                    | O que faz                                                                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Registro**            | Aberto por padrão (`ALLOW_REGISTRATION=true`); admin pode fechar em runtime. Primeiro usuário vira `ADMIN`.                                                                            |
| **Login / sessões**     | E-mail + senha, refresh rotativo com detecção de reuso, lista de sessões com "encerrar esta / todas". Rate limit por IP e por e-mail.                                                  |
| **Reset de senha**      | Link por e-mail (se SMTP); senão o admin gera link manual.                                                                                                                             |
| **Workspace**           | Ao se registrar, ganha um pessoal. Pode criar outros e alternar no header. Todo dado financeiro pertence a um workspace. Apagar = soft delete pelo OWNER, purga após 30 dias por cron. |
| **Membros e papéis**    | `OWNER`, `EDITOR`, `VIEWER`. Convite por e-mail com token expirável; sem conta, o link leva ao registro.                                                                               |
| **Isolamento**          | Rotas financeiras sob `/workspaces/:wsId/...`. Guard checa membership e papel mínimo. Nenhuma query sem `workspaceId`.                                                                 |
| **Admin**               | Lista/desativa usuários, força reset, abre/fecha registro, vê NATS/DLQ/jobs. Não vê dados financeiros.                                                                                 |
| **Perfil**              | Nome, e-mail, senha, tema, dia de início do mês financeiro, moeda.                                                                                                                     |
| **Exportar meus dados** | Zip com JSON de tudo do workspace + anexos. Importante em sistema multiusuário.                                                                                                        |

### 6.2 Financeiro (MVP)

| Área                                     | O que faz                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Contas**                               | Corrente, poupança, carteira, investimento, cartão. Cor, ícone, saldo inicial, arquivar. **Conta com transações não pode ser apagada, só arquivada** (apagar sumiria com a perna de transferências de outras contas).                                                                                                                                                                                                                                                                                  |
| **Reconciliação**                        | "Ajustar saldo para R$ X": cria uma transação de ajuste (categoria de sistema _Ajuste de saldo_) com a diferença. Serve para conta de investimento (saldo manual) e para corrigir divergência com o banco.                                                                                                                                                                                                                                                                                             |
| **Categorias**                           | Hierárquicas. Tipo receita/despesa. Despesas têm **natureza** (fixa, variável ou eventual) e marcação de **essencial / não essencial**, para os relatórios mostrarem "quanto do meu gasto é fixo" e "quanto é supérfluo". ~30 padrão por workspace (seed). Apagar categoria com uso exige escolher destino para as transações.                                                                                                                                                                         |
| **Transações**                           | Receita, despesa, **transferência** (1 registro, duas pernas, mesma moeda). Status pendente/efetivada, quem criou. Filtros, paginação, edição inline, duplicar, lote. `Idempotency-Key` no POST evita duplicata em retry de rede.                                                                                                                                                                                                                                                                      |
| **Cartão de crédito**                    | Fechamento/vencimento, fatura automática por data (§9.6), **parcelamento** em N× com edição "só esta / esta e as próximas", **estorno** (receita no cartão abate a fatura), pagamento total ou **parcial** com saldo remanescente carregado para a próxima fatura, limite disponível.                                                                                                                                                                                                                  |
| **Lançamentos previstos** (planejamento) | Cadastro do que **deve** entrar ou sair no futuro: salário, aluguel, assinaturas, freelas, bônus, IPVA, 13º. Cada item tem tipo (receita/despesa), categoria, conta, frequência (única, semanal, mensal, anual, a cada N períodos), início e fim opcional, e **modo de valor**: _fixo_, _variável_ (valor informado mês a mês numa grade, ou estimado pela média dos últimos N meses realizados) ou _faixa_ (mínimo, esperado, máximo). Também tem **certeza**: _confirmado_, _provável_ ou _incerto_. |
| **Ocorrências previstas**                | Cada item gera ocorrências por período, **calculadas na leitura** (não são gravadas). O usuário pode, em cada ocorrência: **confirmar** (vira transação, com o valor real, que pode ser diferente do previsto), **ajustar o valor** só daquele mês, **adiar** para outra data ou marcar **"não vai acontecer"** (ex.: freela que não veio). Itens com `autoConfirm` (ex.: débito automático) são confirmados pelo worker na data. Dia 31 em mês curto vira último dia.                                 |
| **Previsto × realizado**                 | Por mês e por categoria: quanto estava previsto, quanto realizou, diferença e o que ficou pendente ou não ocorreu.                                                                                                                                                                                                                                                                                                                                                                                     |
| **Previsão de fluxo de caixa**           | Para os próximos 1 a 24 meses: saldo inicial projetado, receitas previstas, despesas previstas (itens previstos + parcelas futuras de cartão + faturas abertas + orçamentos de gastos variáveis ainda não consumidos), **sobra prevista** e saldo final. Três cenários: **conservador** (só receitas confirmadas e valores mínimos), **esperado** e **otimista** (inclui incertas e valores máximos). Aponta o primeiro mês em que o saldo fica negativo.                                              |
| **Plano de poupança**                    | O usuário define quanto quer guardar: valor fixo por mês ou % da renda. O sistema mostra, mês a mês, se a sobra prevista cobre esse valor, quanto falta e quanto precisa guardar **por meta** (valor restante ÷ meses até o prazo). Alerta quando a previsão indica que o plano não vai ser cumprido.                                                                                                                                                                                                  |
| **Orçamentos**                           | Limite mensal por categoria (filhas somam na mãe), progresso, alerta em 80%/100% uma vez por mês por limiar. Copiar mês anterior.                                                                                                                                                                                                                                                                                                                                                                      |
| **Metas**                                | Valor alvo, prazo, prioridade, aportes vinculados a transações, projeção de conclusão e **aporte mensal necessário** para chegar no prazo. Conclusão detectada na hora do aporte.                                                                                                                                                                                                                                                                                                                      |
| **Dashboard**                            | Saldo consolidado, **saldo projetado do fim do mês** (com ocorrências previstas, pendentes e faturas), **sobra prevista do mês e dos próximos meses**, receitas × despesas (previsto × realizado), donut por categoria, fixas × variáveis, próximos vencimentos e recebimentos, orçamentos, metas e situação do plano de poupança. Tudo calculado na leitura.                                                                                                                                          |
| **Relatórios**                           | Evolução patrimonial, por categoria/período, mês a mês, top despesas, fixas × variáveis × eventuais, essenciais × não essenciais, previsto × realizado, taxa de poupança (quanto da renda foi guardado). Export CSV.                                                                                                                                                                                                                                                                                   |
| **Importação**                           | Upload OFX/CSV → `202` → worker parseia, deduplica, sugere categoria → progresso por SSE → revisão → commit. Linha já importada e depois apagada aparece como aviso, não bloqueia.                                                                                                                                                                                                                                                                                                                     |
| **Anexos**                               | Comprovante por transação, servido só por endpoint autenticado.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Notificações**                         | In-app (sino) + e-mail opcional, por tipo, para todos os membros do workspace conforme preferência de cada um: fatura fecha/vence, orçamento estourou, importação pronta, convite, meta atingida, lançamento previsto vencendo ou atrasado ("o salário era para ter entrado ontem"), confirmações automáticas, saldo previsto negativo, plano de poupança em risco.                                                                                                                                    |
| **Auditoria**                            | Toda mutação grava antes/depois com `userId`. Operações em lote geram um registro por lote.                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Backup**                               | Dump do Postgres + tar dos uploads. Restore idem.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

### 6.3 Fase 2

Investimentos com posições; dívidas com amortização; categorização aprendida; Web Push; multi-moeda com cotação; PWA; read model separado para relatórios se o volume pedir (§9.5).

---

## 7. Casos de uso

Todo comportamento do sistema está aqui. Cada linha é um caso de uso testável: tem ator, gatilho, regra e resultado observável. A §4.8 exige que nenhuma funcionalidade entre no código sem aparecer nesta seção.

### 7.1 Convenções

- **Atores:** `Visitante` (sem sessão), `Usuário` (autenticado, qualquer papel), `VIEWER`, `EDITOR`, `OWNER` (papéis no workspace), `ADMIN` (papel global), `Sistema` (worker: cron ou consumer).
- **Papel mínimo:** quando a coluna diz `EDITOR`, `OWNER` também pode. A hierarquia é `OWNER > EDITOR > VIEWER`.
- **Pré-condições implícitas em todo caso de uso financeiro:** o ator tem sessão válida, é membro do workspace da rota e o recurso pertence a esse workspace.
- **Pós-condições implícitas em toda escrita:** registro em `AuditLog` com antes/depois e `requestId`; evento no `Outbox` na mesma transação quando a §9.2 previr um; soft delete em vez de remoção física.
- **Exceções que valem para todos e não se repetem nas tabelas:** `401` sem sessão · `403` papel insuficiente ou registro fechado · `404` recurso inexistente **ou de outro workspace** (nunca `403`, para não revelar existência) · `409` conflito de estado · `422` payload que não passa no schema Zod · `429` rate limit.

### 7.2 Identidade e sessão

| ID     | Caso de uso                         | Ator      | Regra, fluxo e exceções                                                                                                                                                                                                                                                                                                               | Endpoint · evento                                              |
| ------ | ----------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| UC-001 | Criar conta                         | Visitante | E-mail único (`citext`), senha com mínimo de 8 caracteres, hash argon2id. Cria o usuário, um **workspace pessoal** com ele como `OWNER` e as ~30 categorias padrão. Já devolve a sessão. Exceção: `ALLOW_REGISTRATION=false` → `403`; e-mail já usado → `409`.                                                                        | `POST /auth/register` · `user.registered`                      |
| UC-002 | Primeiro usuário vira administrador | Sistema   | Se a tabela `User` está vazia no momento do registro, o usuário recebe `role=ADMIN`. Vale uma vez só, na transação do registro.                                                                                                                                                                                                       | —                                                              |
| UC-003 | Entrar                              | Visitante | E-mail + senha. Emite access JWT (15 min) e refresh opaco (30 dias) em cookies `httpOnly`, cria `Session` com `familyId` novo, grava `lastLoginAt`. Exceções: credencial errada → `401` genérico (mesma mensagem para e-mail inexistente e senha errada); `isActive=false` → `403`; 5 tentativas/min por IP **e** por e-mail → `429`. | `POST /auth/login`                                             |
| UC-004 | Renovar a sessão                    | Usuário   | O refresh é trocado a cada uso: o antigo é marcado como revogado e um novo é emitido na mesma `familyId`. Transparente para o usuário — o `api-client` faz isso ao receber o primeiro `401`.                                                                                                                                          | `POST /auth/refresh`                                           |
| UC-005 | Bloquear refresh reutilizado        | Sistema   | Se chega um refresh já revogado, a `familyId` inteira é revogada e todas as sessões daquela linhagem caem. É o sinal de token roubado.                                                                                                                                                                                                | `POST /auth/refresh` → `401`                                   |
| UC-006 | Sair                                | Usuário   | Revoga a `Session` atual e limpa os cookies.                                                                                                                                                                                                                                                                                          | `POST /auth/logout`                                            |
| UC-007 | Ver meus dispositivos conectados    | Usuário   | Lista as sessões ativas com `userAgent`, IP e último uso, marcando qual é a atual.                                                                                                                                                                                                                                                    | `GET /me/sessions`                                             |
| UC-008 | Encerrar sessões                    | Usuário   | Encerra uma sessão específica ou todas as outras. A atual só cai por logout.                                                                                                                                                                                                                                                          | `DELETE /me/sessions/:id` · `DELETE /me/sessions`              |
| UC-009 | Pedir recuperação de senha          | Visitante | Gera token de 32 bytes, guarda só o hash, validade 1 h. **Responde `204` mesmo se o e-mail não existe** (não revela cadastro). Sem SMTP configurado, o link fica disponível ao admin (UC-131).                                                                                                                                        | `POST /auth/forgot-password` · `user.password_reset_requested` |
| UC-010 | Redefinir a senha                   | Visitante | Token válido e não usado → troca a senha, marca `usedAt` e **revoga todas as sessões** do usuário. Token expirado ou já usado → `400`.                                                                                                                                                                                                | `POST /auth/reset-password`                                    |
| UC-011 | Editar meu perfil                   | Usuário   | Nome, tema, moeda padrão e **dia de início do mês financeiro** (`settings.monthStartDay`, default 1), que muda o recorte de todo relatório mensal. Trocar e-mail exige senha atual.                                                                                                                                                   | `PATCH /me`                                                    |
| UC-012 | Trocar minha senha                  | Usuário   | Exige a senha atual. Ao trocar, mantém a sessão corrente e derruba as demais.                                                                                                                                                                                                                                                         | `PATCH /me/password`                                           |
| UC-013 | Escolher o que quero receber        | Usuário   | Por tipo de notificação, liga/desliga `inApp` e `email` de forma independente. Tipo sem preferência gravada usa o default do tipo.                                                                                                                                                                                                    | `GET/PUT /me/notification-preferences`                         |

### 7.3 Workspaces, membros e acesso

| ID     | Caso de uso                     | Ator                 | Regra, fluxo e exceções                                                                                                                                                                                                                                        | Endpoint · evento                                                     |
| ------ | ------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| UC-014 | Criar um espaço novo            | Usuário              | Nome e moeda. O criador vira `OWNER` (linha em `WorkspaceMember` **e** `ownerId` no workspace — os dois sempre juntos, §8.3). Recebe as categorias padrão.                                                                                                     | `POST /workspaces`                                                    |
| UC-015 | Trocar de espaço                | Usuário              | Lista os workspaces onde é membro e troca pelo seletor do header. O `wsId` está na URL; o último usado fica num cookie e define o redirect pós-login.                                                                                                          | `GET /workspaces`                                                     |
| UC-016 | Renomear ou configurar o espaço | OWNER                | Nome, moeda e preferências. Trocar a moeda **não** converte valores já lançados — o aviso é explícito na tela.                                                                                                                                                 | `PATCH /workspaces/:wsId`                                             |
| UC-017 | Convidar alguém                 | OWNER                | E-mail + papel. Token de 32 bytes (só o hash no banco), validade 48 h. Convite pendente para o mesmo e-mail → `409` (unique parcial). Já é membro → `409`.                                                                                                     | `POST /workspaces/:wsId/invitations` · `workspace.invitation_created` |
| UC-018 | Ver convites pendentes          | OWNER                | Lista com e-mail, papel, quem convidou e validade.                                                                                                                                                                                                             | `GET /workspaces/:wsId/invitations`                                   |
| UC-019 | Cancelar convite                | OWNER                | Invalida o token antes do aceite.                                                                                                                                                                                                                              | `DELETE /workspaces/:wsId/invitations/:id`                            |
| UC-020 | Abrir o link do convite         | Visitante ou Usuário | Rota pública: mostra workspace, papel e quem convidou, sem exigir sessão. Token expirado ou já aceito → tela de convite inválido.                                                                                                                              | `GET /invitations/:token`                                             |
| UC-021 | Aceitar convite tendo conta     | Usuário              | Cria o `WorkspaceMember` com o papel do convite, marca `acceptedAt` e redireciona para o workspace. Se o e-mail logado é diferente do convidado, o sistema avisa e pede confirmação antes de vincular.                                                         | `POST /invitations/:token/accept`                                     |
| UC-022 | Aceitar convite sem ter conta   | Visitante            | O link leva ao registro com o e-mail pré-preenchido e bloqueado; ao concluir, o convite é aceito na mesma transação. Funciona mesmo com registro fechado — **convite é a exceção a `ALLOW_REGISTRATION=false`**.                                               | `POST /auth/register?invite=`                                         |
| UC-023 | Mudar o papel de um membro      | OWNER                | Promove ou rebaixa. Não é possível rebaixar o **último** `OWNER` → `409`.                                                                                                                                                                                      | `PATCH /workspaces/:wsId/members/:userId`                             |
| UC-024 | Remover um membro               | OWNER                | O membro perde o acesso; **os lançamentos que ele criou permanecem**, com o `createdById` preservado para a auditoria. Não remove o último `OWNER`.                                                                                                            | `DELETE /workspaces/:wsId/members/:userId`                            |
| UC-025 | Sair de um espaço               | EDITOR · VIEWER      | Membro se remove. `OWNER` só sai depois de promover outro. Ninguém sai do próprio workspace pessoal enquanto for o único membro.                                                                                                                               | `POST /workspaces/:wsId/leave`                                        |
| UC-026 | Apagar um espaço                | OWNER                | Soft delete: some das listas e das rotas na hora; o cron purga definitivamente depois de 30 dias (UC-136). Exige digitar o nome do workspace para confirmar.                                                                                                   | `DELETE /workspaces/:wsId`                                            |
| UC-027 | Levar meus dados embora         | OWNER                | Zip com um JSON por entidade (contas, transações, categorias, previstos, metas, orçamentos, faturas) e a pasta de anexos. Exportar é registrado na auditoria.                                                                                                  | `GET /workspaces/:wsId/export`                                        |
| UC-028 | Não enxergar o que não é meu    | Sistema              | `WorkspaceMemberGuard` valida `:wsId` contra `WorkspaceMember` (cache de 30 s) antes do controller, e **nenhuma query financeira roda sem `workspaceId`**. Acesso a recurso de outro workspace responde `404`. Coberto por teste de integração dedicado (§14). | todas as rotas `/workspaces/:wsId/*`                                  |
| UC-029 | Ver sem poder mexer             | VIEWER               | Toda rota de escrita exige `EDITOR`. Na interface, os botões aparecem desabilitados com tooltip explicando o papel, em vez de sumirem — o usuário entende por que não pode.                                                                                    | `403` em escrita                                                      |

### 7.4 Contas e saldo

| ID     | Caso de uso                    | Ator    | Regra, fluxo e exceções                                                                                                                                                                                                                                                 | Endpoint · evento                                         |
| ------ | ------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| UC-030 | Cadastrar uma conta            | EDITOR  | Nome, tipo (`CHECKING`, `SAVINGS`, `CASH`, `INVESTMENT`, `CREDIT_CARD`), saldo inicial **e a data desse saldo**, cor, ícone e se entra no total consolidado. Transações anteriores à `initialBalanceDate` não somam ao saldo (§8.6).                                    | `POST /workspaces/:wsId/accounts`                         |
| UC-031 | Cadastrar um cartão de crédito | EDITOR  | Conta do tipo `CREDIT_CARD` com dia de fechamento, dia de vencimento, limite e conta padrão de pagamento. Dia > 28 é aceito e ajustado por mês curto na hora de resolver a fatura (§9.6).                                                                               | `POST /workspaces/:wsId/accounts`                         |
| UC-032 | Editar uma conta               | EDITOR  | Alterar `closingDay` **não mexe em faturas já criadas** — as datas ficam congeladas na criação da fatura e só as futuras usam o valor novo.                                                                                                                             | `PATCH .../accounts/:id`                                  |
| UC-033 | Arquivar uma conta             | EDITOR  | Some dos seletores e dos totais, mas o histórico continua nos relatórios. Reversível.                                                                                                                                                                                   | `POST .../accounts/:id/archive`                           |
| UC-034 | Apagar uma conta               | EDITOR  | Só é permitido se a conta nunca teve transação, **inclusive como destino de transferência**. Caso contrário → `409` com a sugestão de arquivar.                                                                                                                         | `DELETE .../accounts/:id`                                 |
| UC-035 | Ver quanto tenho               | Usuário | Saldo por conta e patrimônio consolidado (contas com `includeInTotal`; cartão entra negativo). Calculado na leitura a partir das transações `CLEARED`.                                                                                                                  | `GET .../accounts`                                        |
| UC-036 | Ver a evolução do saldo        | Usuário | Série diária de saldo da conta no período, para o gráfico.                                                                                                                                                                                                              | `GET .../accounts/:id/balance-history`                    |
| UC-037 | Acertar o saldo com o banco    | EDITOR  | O usuário informa o saldo real e a data; o sistema cria **uma transação de ajuste** (categoria de sistema _Ajuste de saldo_, `isAdjustment=true`) com exatamente a diferença. Diferença zero → nenhuma transação é criada. É assim que conta de investimento é mantida. | `POST .../accounts/:id/reconcile` · `transaction.created` |

### 7.5 Categorias, tags e regras

| ID     | Caso de uso                      | Ator    | Regra, fluxo e exceções                                                                                                                                                                                                                                            | Endpoint · evento                         |
| ------ | -------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| UC-038 | Ver minhas categorias            | Usuário | Árvore de dois níveis (mãe e filhas), separada por receita e despesa.                                                                                                                                                                                              | `GET .../categories/tree`                 |
| UC-039 | Criar categoria                  | EDITOR  | Nome, tipo, mãe opcional, cor e ícone. Em despesa, informa **natureza** (`FIXED`, `VARIABLE`, `OCCASIONAL`) e se é **essencial**. Mãe e filha precisam ter o mesmo `type`.                                                                                         | `POST .../categories`                     |
| UC-040 | Editar categoria                 | EDITOR  | Mudar natureza ou essencialidade muda os relatórios retroativamente — é a classificação atual que vale, e a tela avisa. Categoria de sistema não pode ser renomeada nem apagada.                                                                                   | `PATCH .../categories/:id`                |
| UC-041 | Apagar categoria sem uso         | EDITOR  | Soft delete direto.                                                                                                                                                                                                                                                | `DELETE .../categories/:id`               |
| UC-042 | Apagar categoria em uso          | EDITOR  | Exige `?moveTo=` com a categoria destino, que precisa ser do mesmo tipo. As transações, orçamentos e previstos migram na **mesma transação** do delete e a operação entra na auditoria como lote. Sem `moveTo` → `409` informando quantos registros dependem dela. | `DELETE .../categories/:id?moveTo=`       |
| UC-043 | Usar etiquetas                   | EDITOR  | CRUD de tags (nome único por workspace) e associação N–N com transações, para cortes que não cabem na categoria (ex.: "viagem Bahia").                                                                                                                             | `.../tags` · `PATCH .../transactions/:id` |
| UC-044 | Automatizar a categorização      | EDITOR  | Regra = padrão de texto + categoria + prioridade. Aplicada na importação para sugerir (nunca decidir sozinha) a categoria da linha. `hits` conta os acertos.                                                                                                       | `.../rules`                               |
| UC-045 | Testar uma regra antes de salvar | EDITOR  | Roda o padrão contra as últimas descrições do workspace e mostra o que casaria.                                                                                                                                                                                    | `POST .../rules/test`                     |

### 7.6 Transações

| ID     | Caso de uso                    | Ator             | Regra, fluxo e exceções                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Endpoint · evento                                     |
| ------ | ------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| UC-046 | Lançar uma receita             | EDITOR           | Conta, categoria de receita, data, valor (inteiro > 0), descrição, status `PENDING` ou `CLEARED`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `POST .../transactions` · `transaction.created`       |
| UC-047 | Lançar uma despesa             | EDITOR           | Igual à receita, com categoria de despesa. Em conta de cartão, a fatura é resolvida automaticamente (UC-059).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `POST .../transactions` · `transaction.created`       |
| UC-048 | Transferir entre contas        | EDITOR           | **Um registro** com `accountId` (origem) e `toAccountId` (destino), sem categoria. Destino ≠ origem, mesmo workspace e mesma moeda, senão `422`. Sai do saldo de uma e entra no da outra; não conta como receita nem como despesa em nenhum relatório.                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `POST .../transactions` · `transaction.created`       |
| UC-049 | Corrigir um lançamento         | EDITOR           | Qualquer campo. Mudar data ou conta em compra de cartão **re-resolve a fatura**. Bloqueado se a fatura estiver paga (UC-070).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `PATCH .../transactions/:id` · `transaction.updated`  |
| UC-050 | Confirmar que o dinheiro caiu  | EDITOR           | `PENDING` → `CLEARED`. Só a partir daí o valor entra no saldo real; antes disso ele só aparece no saldo projetado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `PATCH .../transactions/:id`                          |
| UC-051 | Apagar um lançamento           | EDITOR           | Soft delete: sai de saldos e relatórios, permanece na auditoria e libera o `importHash` para reimportação.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `DELETE .../transactions/:id` · `transaction.deleted` |
| UC-052 | Desfazer uma exclusão          | EDITOR           | Restaura pelo histórico, desde que conta e categoria ainda existam.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `POST .../transactions/:id/restore`                   |
| UC-053 | Repetir um lançamento parecido | EDITOR           | Duplica com a data de hoje e abre o formulário para ajuste.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `POST .../transactions/:id/duplicate`                 |
| UC-054 | Mexer em vários de uma vez     | EDITOR           | Recategorizar, efetivar, marcar com tag ou apagar em lote. Gera **um** registro de auditoria por lote (`action=BULK`) e um único evento.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `POST .../transactions/bulk`                          |
| UC-055 | Achar um lançamento            | Usuário          | Filtros por período, conta, categoria, tag, tipo, status, texto e faixa de valor; paginação e ordenação. Os filtros ficam na URL.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `GET .../transactions`                                |
| UC-056 | Guardar o comprovante          | EDITOR           | Upload com whitelist de MIME, limite de tamanho, nome em UUID no disco.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `POST .../transactions/:id/attachments`               |
| UC-057 | Abrir ou remover o comprovante | Usuário · EDITOR | Download só por endpoint autenticado, que valida o workspace do anexo. Nunca por URL estática.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `GET /attachments/:id` · `DELETE /attachments/:id`    |
| UC-058 | Ver o que mudou num lançamento | Usuário          | Linha do tempo do `AuditLog`: quem alterou, quando, antes e depois.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `GET .../transactions/:id/history`                    |
| UC-059 | Não duplicar por falha de rede | Sistema          | O front manda `Idempotency-Key` em todo `POST` de criação. Mesma chave + mesmo corpo em 24 h devolve a **resposta original** sem criar nada; mesma chave com corpo diferente → `409`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | header `Idempotency-Key`                              |
| UC-144 | Escrever um gasto numa frase   | EDITOR           | "86,40 no Hortifruti, no cartão" vira valor, descrição, conta, data e parcelas (`parseSentence`, em `shared/parsers`). A tela mostra o que entendeu, com cada trecho trocável, e quanto fica livre, **antes** de salvar. "Guardei 300 na poupança" vira transferência (UC-048) quando a frase cita uma conta da própria pessoa; "transferi 200 pra Maria" continua gasto. Falar em fatura leva a pagá-la (UC-068), para a compra não contar duas vezes. Categoria e conta que a frase não disse vêm da última vez naquele lugar. Parecendo um previsto do mês, pergunta se é ele; se for, confirma (UC-082) em vez de criar outro. Notificação colada também serve. Grava pelo UC-046, UC-047, UC-061 ou UC-082, e dá para desfazer. |

### 7.7 Cartão de crédito

| ID     | Caso de uso                     | Ator    | Regra, fluxo e exceções                                                                                                                                                                                                                                                 | Endpoint · evento                        |
| ------ | ------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| UC-060 | Comprar no cartão               | EDITOR  | Despesa em conta `CREDIT_CARD`. `resolveInvoice` coloca a compra na fatura certa: até o dia de fechamento **inclusive** entra na fatura do mês; depois, na do mês seguinte. A fatura é criada na hora se não existir, com `closingDate` e `dueDate` congeladas.         | `POST .../transactions`                  |
| UC-061 | Parcelar uma compra             | EDITOR  | Valor total e número de parcelas. `splitInstallments` divide em centavos e **joga o resto na primeira parcela** (R$ 100,00 em 3× = 33,34 + 33,33 + 33,33). Cada parcela é uma transação, resolve a própria fatura e carrega `installmentGroupId` + `installmentNumber`. | `POST .../transactions/installments`     |
| UC-062 | Corrigir um parcelamento        | EDITOR  | Editar "só esta" altera uma parcela; "esta e as próximas" (`?from=N`) altera da N em diante, preservando as já pagas.                                                                                                                                                   | `PATCH .../installments/:groupId?from=N` |
| UC-063 | Cancelar um parcelamento        | EDITOR  | Apaga as parcelas ainda não vencidas; as que já entraram em fatura fechada permanecem.                                                                                                                                                                                  | `DELETE .../installments/:groupId`       |
| UC-064 | Lançar um estorno               | EDITOR  | Receita lançada **na conta do cartão**: entra na fatura e abate o total devido, em vez de virar receita do mês.                                                                                                                                                         | `POST .../transactions`                  |
| UC-065 | Ver as faturas do cartão        | Usuário | Lista por mês de referência com compras, saldo anterior, total devido, pagamentos e situação derivada (`OPEN`, `CLOSED`, `PARTIAL`, `PAID`).                                                                                                                            | `GET /credit-cards/:accountId/invoices`  |
| UC-066 | Abrir uma fatura                | Usuário | Detalhe com os lançamentos, as parcelas e os pagamentos.                                                                                                                                                                                                                | `GET /invoices/:id`                      |
| UC-067 | Fechar a fatura                 | Sistema | Cron diário 00:10: fatura `OPEN` com `closingDate < hoje` vira `CLOSED`. Isso é só o ciclo de datas — **"paga" nunca é um status gravado**, é derivado dos pagamentos.                                                                                                  | `invoice.closed`                         |
| UC-068 | Pagar a fatura inteira          | EDITOR  | Transferência da conta de pagamento para a conta do cartão, com `paysInvoiceId`. Quando os pagamentos `CLEARED` atingem o total devido, a situação derivada vira `PAID`.                                                                                                | `POST /invoices/:id/pay`                 |
| UC-069 | Pagar só uma parte              | EDITOR  | Vários pagamentos podem apontar para a mesma fatura. Enquanto a soma for menor que o total, a situação é `PARTIAL` e **o que sobrou é carregado como saldo anterior da fatura seguinte** — nunca desaparece.                                                            | `POST /invoices/:id/pay`                 |
| UC-070 | Desfazer um pagamento           | EDITOR  | Remove a transação de pagamento; a situação da fatura e o saldo carregado se recalculam sozinhos na próxima leitura.                                                                                                                                                    | `DELETE /invoices/:id/payments/:txId`    |
| UC-071 | Impedir edição de fatura paga   | Sistema | Transação em fatura com situação `PAID` não aceita edição nem exclusão → `409` com a instrução: remover o pagamento (UC-070), corrigir e pagar de novo.                                                                                                                 | `409`                                    |
| UC-072 | Saber quanto ainda posso gastar | Usuário | Limite menos o total das faturas em aberto e das compras ainda não faturadas.                                                                                                                                                                                           | `GET /credit-cards/:accountId`           |
| UC-073 | Ser avisado da fatura           | Sistema | `invoice.closed` no fechamento e `invoice.due_soon` 3 dias antes do vencimento, este só se a situação não for `PAID`.                                                                                                                                                   | crons §9.7                               |

### 7.8 Planejamento — lançamentos previstos

| ID     | Caso de uso                                 | Ator    | Regra, fluxo e exceções                                                                                                                                                                                                                                                                                                                                                                                                                                               | Endpoint · evento                                                                                                           |
| ------ | ------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| UC-074 | Cadastrar uma conta fixa                    | EDITOR  | `amountMode=FIXED`: nome, tipo, categoria, conta, valor, frequência (`ONCE`, `WEEKLY`, `MONTHLY`, `YEARLY`) com `interval` (a cada N períodos), início e fim opcional. Ex.: aluguel, assinatura, salário.                                                                                                                                                                                                                                                             | `POST .../planned-items`                                                                                                    |
| UC-075 | Cadastrar algo que varia                    | EDITOR  | `amountMode=VARIABLE`: o valor muda a cada mês. Pode ser digitado na grade (UC-077) ou estimado pela **média das últimas N ocorrências realizadas** (`estimateFromLastN`). Sem histórico, usa o valor padrão. Ex.: conta de luz, supermercado.                                                                                                                                                                                                                        | `POST .../planned-items`                                                                                                    |
| UC-076 | Cadastrar algo entre um mínimo e um máximo  | EDITOR  | `amountMode=RANGE`: mínimo, esperado e máximo. É o que alimenta os três cenários da previsão. Ex.: freela entre R$ 800 e R$ 3.000.                                                                                                                                                                                                                                                                                                                                    | `POST .../planned-items`                                                                                                    |
| UC-077 | Dizer o quanto tenho certeza                | EDITOR  | `certainty`: `CONFIRMED` (contrato assinado), `PROBABLE` ou `UNCERTAIN`. O cenário conservador só conta o confirmado; o otimista conta tudo.                                                                                                                                                                                                                                                                                                                          | `POST/PATCH .../planned-items`                                                                                              |
| UC-078 | Preencher os valores mês a mês              | EDITOR  | Grade com itens nas linhas e meses nas colunas. Cada célula digitada grava um `PlannedOverride` com status `ADJUSTED` — **só as exceções são gravadas**, a ocorrência em si continua sendo calculada.                                                                                                                                                                                                                                                                 | `PUT .../planned-items/:id/overrides`                                                                                       |
| UC-079 | Editar ou pausar um previsto                | EDITOR  | Editar vale para as ocorrências futuras; as já confirmadas viraram transações e não mudam. Pausar (`active=false`) tira o item da previsão sem apagar o histórico.                                                                                                                                                                                                                                                                                                    | `PATCH .../planned-items/:id` · `POST .../planned-items/:id/pause`                                                          |
| UC-080 | Apagar um previsto                          | EDITOR  | Soft delete. As transações que ele já gerou permanecem, sem vínculo ativo.                                                                                                                                                                                                                                                                                                                                                                                            | `DELETE .../planned-items/:id`                                                                                              |
| UC-081 | Ver o que está por vir                      | Usuário | `expandOccurrences` gera as ocorrências do período **na leitura**, aplicando os overrides e ocultando as já realizadas. Mensal com `dayOfMonth=31` em mês curto cai no último dia e **não pula o mês**. `ONCE` ignora `interval` e `dayOfMonth`.                                                                                                                                                                                                                      | `GET .../planned-occurrences?from&to`                                                                                       |
| UC-082 | Confirmar que aconteceu                     | EDITOR  | Vira transação **com o valor real**, que pode ser diferente do previsto, gravando `plannedItemId` + `plannedDate`. O unique parcial nesses dois campos impede confirmar a mesma ocorrência duas vezes. Se o item tem `goalId`, o aporte na meta é criado na mesma transação.                                                                                                                                                                                          | `POST .../planned-occurrences/confirm` · `planned.occurrence_confirmed`                                                     |
| UC-083 | Ajustar o valor de um mês só                | EDITOR  | Override `ADJUSTED` com o valor daquela ocorrência. O item original não muda.                                                                                                                                                                                                                                                                                                                                                                                         | `PUT .../planned-items/:id/overrides`                                                                                       |
| UC-084 | Adiar                                       | EDITOR  | Override `POSTPONED` com `newDate`. A ocorrência aparece na data nova, mas **`plannedDate` continua sendo a data original** — é ela que garante a idempotência da confirmação.                                                                                                                                                                                                                                                                                        | `PUT .../planned-items/:id/overrides`                                                                                       |
| UC-085 | Marcar que não vai acontecer                | EDITOR  | Override `SKIPPED`: some da previsão e entra no relatório de previsto × realizado como "não ocorreu". Ex.: o freela que não veio.                                                                                                                                                                                                                                                                                                                                     | `PUT .../planned-items/:id/overrides`                                                                                       |
| UC-086 | Confirmar sozinho o que é automático        | Sistema | Cron diário 00:05: itens com `autoConfirm` e ocorrência com data ≤ hoje viram transação pelo mesmo caso de uso do UC-082. Idempotente por reexecução graças ao unique `(plannedItemId, plannedDate)`. Para débito automático e salário.                                                                                                                                                                                                                               | `planned.occurrence_confirmed`                                                                                              |
| UC-087 | Ser lembrado do que vence                   | Sistema | Cron diário 08:00: `planned.occurrence_due` no dia e `planned.occurrence_overdue` quando a data passou e a ocorrência não foi confirmada nem marcada como `SKIPPED` — "o salário era para ter entrado ontem".                                                                                                                                                                                                                                                         | crons §9.7                                                                                                                  |
| UC-088 | Comparar o que planejei com o que aconteceu | Usuário | Por mês e por categoria: previsto, realizado, diferença, pendente e não ocorrido.                                                                                                                                                                                                                                                                                                                                                                                     | `GET .../forecast/planned-vs-actual?month`                                                                                  |
| UC-142 | Dizer que já lancei                         | EDITOR  | Para quem pagou e lançou à mão sem confirmar. Grava `plannedItemId` e `plannedDate` (a data original) no lançamento que **já existe**; nenhum outro é criado, e valor, data, conta e categoria não mudam. Exige mesmo espaço, mesmo tipo e lançamento sem vínculo. Recusa ocorrência já realizada, marcada como "não vai acontecer" ou de item pausado. Se o item tem `goalId`, o aporte nasce junto. Desfazer mantém o lançamento e devolve a ocorrência a pendente. | `POST .../planned-occurrences/link` · `DELETE .../planned-occurrences/link/:transactionId` · `planned.occurrence_confirmed` |
| UC-143 | Ver se o atrasado já foi pago               | Usuário | As saídas previstas vencidas e não confirmadas, sem limite de idade, cada uma com os lançamentos que **parecem** ser ela: mesma conta, valor próximo e data na janela, pela mesma regra da importação (UC-112). Só sugere, nunca vincula sozinho. Sem estimativa não há sugestão.                                                                                                                                                                                     | `GET .../planned-occurrences/overdue`                                                                                       |

### 7.9 Previsão de fluxo de caixa e poupança

| ID     | Caso de uso                            | Ator    | Regra, fluxo e exceções                                                                                                                                                                                                                                | Endpoint · evento                     |
| ------ | -------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| UC-089 | Ver os próximos meses                  | Usuário | De 1 a 24 meses: saldo inicial, receitas previstas, despesas previstas (previstos + parcelas futuras de cartão + faturas em aberto + orçamento de categoria variável ainda não consumido), **sobra** e saldo final. Tudo em cima de `computeForecast`. | `GET .../forecast?months=`            |
| UC-090 | Ver o melhor e o pior caso             | Usuário | `scenario=conservative` (só `CONFIRMED`, valores mínimos), `expected` (padrão) e `optimistic` (inclui `UNCERTAIN`, valores máximos). O gráfico mostra os três juntos.                                                                                  | `GET .../forecast?scenario=`          |
| UC-091 | Saber quando o dinheiro acaba          | Usuário | A resposta aponta o **primeiro mês com saldo final negativo** em cada cenário, destacado na tabela e no gráfico.                                                                                                                                       | `GET .../forecast`                    |
| UC-092 | Definir quanto quero guardar           | EDITOR  | Valor fixo por mês ou percentual da renda prevista, com mês de início. Um plano ativo por workspace.                                                                                                                                                   | `PUT .../savings-plan`                |
| UC-093 | Saber se o plano fecha                 | Usuário | Mês a mês: quanto deveria guardar, quanto a sobra prevista cobre, quanto falta, e o **aporte mensal necessário por meta** = (alvo − acumulado) ÷ meses até o prazo. Quando a sobra não cobre todas as metas, a distribuição segue a prioridade.        | `GET .../savings-plan/status?months=` |
| UC-094 | Ser avisado antes de ficar no vermelho | Sistema | Cron diário 08:10: calcula 3 meses de previsão por workspace e publica `forecast.negative_balance` se algum mês fica negativo. No máximo um aviso por mês, por workspace.                                                                              | cron §9.7                             |
| UC-095 | Ser avisado que a meta não vai fechar  | Sistema | Mesmo cron: `forecast.savings_at_risk` quando a sobra prevista não cobre o plano de poupança nos próximos 3 meses.                                                                                                                                     | cron §9.7                             |

### 7.10 Orçamentos

| ID     | Caso de uso                   | Ator    | Regra, fluxo e exceções                                                                                                                                                                                                                                                     | Endpoint · evento          |
| ------ | ----------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| UC-096 | Definir limites do mês        | EDITOR  | Um limite por categoria por mês, gravados em lote numa chamada só. Unique `(workspaceId, categoryId, month)`.                                                                                                                                                               | `PUT .../budgets`          |
| UC-097 | Repetir o mês passado         | EDITOR  | Copia todos os limites do mês anterior; os que já existem no mês destino são preservados.                                                                                                                                                                                   | `POST .../budgets/copy`    |
| UC-098 | Acompanhar o quanto já gastei | Usuário | Cada orçamento devolve `spentCents` e o percentual, calculados na leitura. **Gasto de categoria filha soma na mãe**, então um orçamento na mãe cobre a árvore inteira.                                                                                                      | `GET .../budgets?month`    |
| UC-099 | Ser avisado quando estourar   | Sistema | O consumer de orçamento reage a `transaction.created/updated/deleted`, recalcula a categoria no mês e, se cruzou 80% ou 100% e ainda não existe `BudgetAlert` daquele limiar, publica `budget.threshold_reached`. **Um alerta por limiar por mês**, nunca um por transação. | `budget.threshold_reached` |

### 7.11 Metas

| ID     | Caso de uso                  | Ator    | Regra, fluxo e exceções                                                                                                                                 | Endpoint · evento                  |
| ------ | ---------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| UC-100 | Criar uma meta               | EDITOR  | Nome, valor alvo, prazo opcional, prioridade, conta vinculada opcional, cor e ícone.                                                                    | `POST .../goals`                   |
| UC-101 | Guardar dinheiro para a meta | EDITOR  | Aporte com valor e data, opcionalmente vinculado a uma transação real (transferência para a conta da meta) — assim o dinheiro não é contado duas vezes. | `POST .../goals/:id/contributions` |
| UC-102 | Saber se vou conseguir       | Usuário | Projeção com o acumulado, o ritmo dos últimos meses, a data estimada de conclusão e o **aporte mensal necessário** para fechar no prazo.                | `GET .../goals/:id/projection`     |
| UC-103 | Comemorar quando bater       | Sistema | A conclusão é detectada **no momento do aporte** que atinge o alvo: grava `completedAt` e publica `goal.completed`.                                     | `goal.completed`                   |
| UC-104 | Automatizar o aporte         | EDITOR  | Um lançamento previsto com `goalId` cria o aporte junto com a transação ao ser confirmado (UC-082) — inclusive pelo cron, se `autoConfirm`.             | UC-082                             |
| UC-105 | Decidir o que vem primeiro   | Sistema | Quando a sobra prevista não cobre todas as metas, `savingsPlan` distribui por `priority` e mostra explicitamente quais metas ficam descobertas.         | UC-093                             |

### 7.12 Importação de extrato

| ID     | Caso de uso                         | Ator    | Regra, fluxo e exceções                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Endpoint · evento                                  |
| ------ | ----------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| UC-106 | Enviar o extrato                    | EDITOR  | Upload OFX ou CSV com a conta destino. A API grava o arquivo, cria o `ImportBatch` em `QUEUED`, responde `202 { importId }` e publica o evento. **Nada é parseado no request.**                                                                                                                                                                                                                                                                                                                                                                                       | `POST .../imports` · `import.requested`            |
| UC-107 | Dizer o que é cada coluna           | EDITOR  | Para CSV, o browser faz o preview com `@fina/parsers` — o mesmo parser que o worker usa — e o usuário mapeia data, valor, descrição e identificador. O mapeamento vai no `columnMapping`.                                                                                                                                                                                                                                                                                                                                                                             | `POST .../imports`                                 |
| UC-108 | Acompanhar o processamento          | Usuário | O worker publica `import.progress` a cada bloco de linhas e o SSE atualiza a barra sem recarregar a página.                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `import.progress`                                  |
| UC-109 | Revisar antes de gravar             | EDITOR  | A tela lista as linhas com tipo, valor, descrição, categoria sugerida pelas regras (UC-044) e marcação de possível duplicata. Nada foi gravado como transação ainda: o batch está em `REVIEW`.                                                                                                                                                                                                                                                                                                                                                                        | `GET .../imports/:id`                              |
| UC-110 | Não importar o que já está lá       | Sistema | O `importHash` (conta + data + valor + descrição normalizada + identificador do banco) marca a linha como possível duplicata e **desmarca por padrão**, mas a decisão é do usuário: duas compras iguais no mesmo dia são legítimas e continuam importáveis. Só o identificador do próprio banco (`externalId`) é tratado como unicidade forte. O que foi lançado à mão não tem hash: ali vale o mesmo valor, na mesma conta e na mesma direção, a até 3 dias (`matchLaunched`). Cada lançamento responde por uma linha só, e ao confirmar ele recebe o hash da linha. | `ImportRow.duplicateOf`                            |
| UC-111 | Entender "isso eu já apaguei"       | Sistema | Linha cujo hash bate com uma transação apagada aparece com o aviso `wasDeletedBefore`, e **não bloqueia** a importação.                                                                                                                                                                                                                                                                                                                                                                                                                                               | `ImportRow.wasDeletedBefore`                       |
| UC-112 | Casar o extrato com o que eu previa | Sistema | Linha compatível com uma ocorrência prevista (conta, valor próximo, data na janela) é sugerida como confirmação daquela ocorrência em vez de uma transação solta. O usuário aceita ou recusa.                                                                                                                                                                                                                                                                                                                                                                         | UC-082                                             |
| UC-113 | Ajustar antes de confirmar          | EDITOR  | Marcar/desmarcar linhas, trocar categoria e corrigir descrição em lote.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `PATCH .../imports/:id/rows`                       |
| UC-114 | Confirmar a importação              | EDITOR  | A API cria as transações das linhas selecionadas **numa transação só**, pelo caso de uso padrão (auditoria + outbox), e muda o batch para `COMMITTED`.                                                                                                                                                                                                                                                                                                                                                                                                                | `POST .../imports/:id/commit` · `import.committed` |
| UC-115 | Desistir da importação              | EDITOR  | Descarta o batch e as linhas; o arquivo é removido pelo cron de limpeza.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `DELETE .../imports/:id`                           |
| UC-116 | Lidar com arquivo inválido          | Sistema | Erro de parse leva o batch a `FAILED` com a mensagem, publica `import.failed` e avisa quem enviou. Nenhuma transação é criada.                                                                                                                                                                                                                                                                                                                                                                                                                                        | `import.failed`                                    |

### 7.13 Dashboard e relatórios

| ID     | Caso de uso                           | Ator    | Regra, fluxo e exceções                                                                                                                                                                                                                                                                                                                  | Endpoint · evento                                |
| ------ | ------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| UC-117 | Abrir o painel                        | Usuário | Saldo consolidado, saldo projetado do fim do mês, sobra prevista do mês e dos próximos, receitas × despesas (previsto × realizado), donut por categoria, fixas × variáveis, próximos vencimentos e recebimentos, orçamentos, metas e situação do plano de poupança. Tudo calculado na leitura, respeitando o `monthStartDay` do usuário. | `GET .../reports/summary?month`                  |
| UC-118 | Ver para onde o dinheiro foi          | Usuário | Gasto por categoria e por período, com drill-down da mãe para as filhas e top despesas.                                                                                                                                                                                                                                                  | `GET .../reports/by-category`                    |
| UC-119 | Ver o patrimônio crescer              | Usuário | Evolução mês a mês do patrimônio consolidado.                                                                                                                                                                                                                                                                                            | `GET .../reports/net-worth`                      |
| UC-120 | Separar o que é fixo do que é escolha | Usuário | Fixas × variáveis × eventuais e essenciais × não essenciais, a partir da classificação atual das categorias.                                                                                                                                                                                                                             | `GET .../reports/by-nature`                      |
| UC-121 | Saber quanto consegui guardar         | Usuário | Taxa de poupança do período = (renda − despesas) ÷ renda, com a série mês a mês.                                                                                                                                                                                                                                                         | `GET .../reports/savings-rate`                   |
| UC-122 | Levar para a planilha                 | Usuário | Export CSV de qualquer relatório com os filtros aplicados.                                                                                                                                                                                                                                                                               | `GET .../reports/export.csv`                     |
| UC-141 | Saber quanto posso gastar             | Usuário | "Livre até o fim do mês": saldo de conta corrente e carteira menos saídas pendentes e previstas (inclusive atrasadas), dívida atual do cartão e o que falta guardar pelo plano. Entrada esperada não soma e volta à parte. Pode ser negativo. Sempre sobre hoje, mesmo com outro `month` pedido. Regra completa na §24.                  | `freeUntilMonthEnd` em `GET .../reports/summary` |

### 7.14 Notificações e tempo real

| ID     | Caso de uso                     | Ator    | Regra, fluxo e exceções                                                                                                                                                                         | Endpoint · evento                                               |
| ------ | ------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| UC-123 | Receber aviso no sino           | Usuário | O consumer cria uma `Notification` por membro do workspace que tenha `inApp` ligado para aquele tipo e publica `notification.created`; o sino atualiza pelo SSE.                                | `notification.created`                                          |
| UC-124 | Marcar como lida                | Usuário | Uma a uma ou todas.                                                                                                                                                                             | `POST /notifications/:id/read` · `POST /notifications/read-all` |
| UC-125 | Receber por e-mail              | Usuário | Só para os tipos com `email` ligado e se houver SMTP. Sem SMTP, o sistema funciona igual, só sem e-mail.                                                                                        | worker/mail                                                     |
| UC-126 | Ver a tela se atualizar sozinha | Usuário | O SSE assina `fina.user.{userId}.>` e os `fina.ws.{wsId}.>` dos workspaces do usuário; cada evento mapeia para as chaves de query que devem ser invalidadas. Lançou numa aba, a outra atualiza. | `GET /events/stream`                                            |
| UC-127 | Voltar do offline               | Usuário | O SSE reconecta com backoff e o front **refaz as queries** ao reconectar. Evento perdido durante a desconexão não é reenviado, e isso é intencional (§9.4).                                     | `GET /events/stream`                                            |

### 7.15 Administração e operação

| ID     | Caso de uso                         | Ator     | Regra, fluxo e exceções                                                                                                                                                                            | Endpoint · evento                  |
| ------ | ----------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| UC-128 | Ver quem usa o sistema              | ADMIN    | Lista de usuários com e-mail, papel, status e último login. **Sem nenhum dado financeiro.**                                                                                                        | `GET /admin/users`                 |
| UC-129 | Desativar um usuário                | ADMIN    | `isActive=false`: o login passa a falhar e as sessões ativas são revogadas no próximo request. Os dados permanecem.                                                                                | `PATCH /admin/users/:id`           |
| UC-130 | Abrir ou fechar o cadastro          | ADMIN    | Alterna `ALLOW_REGISTRATION` em runtime, sem redeploy. Convite continua funcionando com o cadastro fechado (UC-022).                                                                               | `PATCH /admin/settings`            |
| UC-131 | Ajudar quem perdeu a senha sem SMTP | ADMIN    | Gera um link de reset de uso único para entregar por fora. A geração fica na auditoria.                                                                                                            | `POST /admin/users/:id/reset-link` |
| UC-132 | Ver se está tudo de pé              | ADMIN    | `/health` de API e worker, conexão com NATS, tamanho do stream, outbox pendente e última execução de cada cron.                                                                                    | `GET /admin/system`                |
| UC-133 | Reprocessar o que falhou            | ADMIN    | Lista a DLQ (`fina.dlq.*`, mensagens que esgotaram as 5 tentativas) e republica uma mensagem. Como os consumers são idempotentes, reprocessar é seguro.                                            | `POST /admin/dlq/:id/replay`       |
| UC-134 | Fazer backup                        | Operador | `pnpm backup`: dump do Postgres + tar dos uploads em `./data/backups/<timestamp>/`.                                                                                                                | script                             |
| UC-135 | Restaurar                           | Operador | `pnpm restore <pasta>`. O NATS não é restaurado — é transporte; o relay republica o que ficou pendente no `Outbox`.                                                                                | script                             |
| UC-136 | Limpar o que venceu                 | Sistema  | Cron diário 03:00: sessões expiradas, `IdempotencyKey` com mais de 24 h, arquivos de importação com mais de 30 dias e **purga definitiva de workspaces soft-deleted há mais de 30 dias** (UC-026). | cron §9.7                          |

### 7.16 Fluxos detalhados dos casos críticos

Os seis casos onde errar custa dinheiro. Os demais seguem o padrão CRUD descrito nas tabelas.

**UC-082 — Confirmar uma ocorrência prevista**

1. O usuário abre o planejamento e vê a ocorrência "Salário — 05/10 — R$ 5.000 (previsto)".
2. Informa o valor real (R$ 5.120, veio com hora extra) e confirma.
3. A API chama `confirmOccurrence` no `core`, que numa transação só: cria a `Transaction` com `plannedItemId` e `plannedDate` = **data original da ocorrência**; cria o `GoalContribution` se o item tiver `goalId`; grava auditoria e outbox.
4. `expandOccurrences` para de gerar aquela ocorrência, porque agora existe transação com o mesmo par `(plannedItemId, plannedDate)`.
5. O SSE invalida previsão, dashboard e extrato.

_Exceções:_ já confirmada → `409` pelo unique parcial (é também o que torna o cron do UC-086 seguro em reexecução). Ocorrência adiada → `plannedDate` continua sendo a data original, não a nova. Ocorrência `SKIPPED` → confirmar exige remover o override antes.

**UC-069 — Pagar uma fatura parcialmente**

1. Fatura de outubro: compras R$ 2.000, sem saldo anterior → total devido R$ 2.000.
2. O usuário paga R$ 1.200 da conta corrente. É criada uma transferência corrente → cartão com `paysInvoiceId` da fatura.
3. Na leitura: `pagamentos = 1.200`, `0 < 1.200 < 2.000` e a fatura está `CLOSED` → situação **`PARTIAL`**.
4. Na fatura de novembro, `saldoAnterior = max(0, 2.000 − 1.200) = 800`, somado às compras do mês novo.
5. Se depois entrar mais um pagamento de R$ 800 na fatura de outubro, ela vira `PAID` e o saldo anterior de novembro cai para zero sozinho — **nada precisa ser recalculado e gravado**.

_Exceções:_ pagamento maior que o devido é aceito (crédito a favor) e o `max(0, …)` impede saldo anterior negativo. Só pagamentos `CLEARED` contam para a situação.

**UC-061 — Comprar parcelado**

1. Compra de R$ 100,00 em 3× no cartão que fecha dia 10, feita em 08/03.
2. `splitInstallments(10000, 3)` → `[3334, 3333, 3333]`: o resto sempre vai para a primeira parcela, então a soma das parcelas é sempre igual ao total.
3. São criadas 3 transações com o mesmo `installmentGroupId` e `installmentNumber` 1, 2 e 3, nas datas 08/03, 08/04 e 08/05.
4. Cada parcela chama `resolveInvoice` sozinha: a de 08/03 entra na fatura de março (dia 8 ≤ 10), as outras nas de abril e maio.
5. As parcelas futuras aparecem automaticamente como despesa prevista na previsão de fluxo de caixa (UC-089).

**UC-037 — Reconciliar o saldo**

1. Conta de investimento marcada com saldo R$ 10.000 no sistema; o extrato da corretora mostra R$ 10.450.
2. O usuário informa o saldo real e a data.
3. O `core` calcula a diferença (R$ 450) e cria **uma** transação de ajuste, receita, categoria de sistema _Ajuste de saldo_, `isAdjustment=true`.
4. O saldo calculado passa a bater com o real, e o relatório consegue separar rendimento de aporte porque o ajuste está identificado.

_Exceção:_ diferença zero não cria transação nenhuma.

**UC-106 a UC-114 — Importar um extrato, de ponta a ponta**

1. `POST /imports` com o arquivo → a API grava em `./data/uploads`, cria o `ImportBatch` (`QUEUED`), responde `202` e publica `import.requested`.
2. O worker pega o evento, muda para `PARSING`, lê com `@fina/parsers`, normaliza e cria as `ImportRow`s, calculando `importHash` e procurando duplicatas e ocorrências previstas compatíveis.
3. A cada bloco publica `import.progress`; a barra anda pelo SSE.
4. Terminado, muda para `REVIEW` e publica `import.ready_for_review`.
5. O usuário revisa, ajusta e confirma. A API cria as transações selecionadas numa transação só e marca `COMMITTED`.
6. Falha em qualquer ponto → `FAILED` com a mensagem e nenhuma transação criada.

_Por que o commit é da API e não do worker:_ é uma escrita que o usuário está esperando a resposta, com o papel dele validado no request (§9.5).

**UC-021 / UC-022 — Aceitar um convite**

1. O `OWNER` convida `maria@exemplo.com` como `EDITOR`. Token de 32 bytes, só o hash no banco, validade 48 h.
2. Maria abre o link. A rota é pública e mostra o workspace, o papel e quem convidou.
3. **Se já tem conta:** faz login e aceita — `WorkspaceMember` criado e `acceptedAt` gravado na mesma transação.
4. **Se não tem:** o registro abre com o e-mail travado; ao concluir, conta e membership nascem juntas, mesmo com `ALLOW_REGISTRATION=false`.
5. Em qualquer caminho o convite só é aceito uma vez; o segundo clique mostra "convite já utilizado".

### 7.17 Matriz de permissão

| Área                                                                             | VIEWER | EDITOR | OWNER | ADMIN (global)              |
| -------------------------------------------------------------------------------- | ------ | ------ | ----- | --------------------------- |
| Ver contas, transações, relatórios e previsão                                    | ✅     | ✅     | ✅    | ❌ (não vê dado financeiro) |
| Criar/editar/apagar transações, contas, categorias, previstos, metas, orçamentos | ❌     | ✅     | ✅    | ❌                          |
| Importar extrato, anexar comprovante                                             | ❌     | ✅     | ✅    | ❌                          |
| Convidar, remover membro, mudar papel                                            | ❌     | ❌     | ✅    | ❌                          |
| Renomear, exportar e apagar o workspace                                          | ❌     | ❌     | ✅    | ❌                          |
| Gerenciar usuários, registro, DLQ e saúde do sistema                             | ❌     | ❌     | ❌    | ✅                          |

O `ADMIN` é um papel **de operação, não de superusuário financeiro**: ele administra contas de acesso e a infraestrutura, e não tem rota que devolva dado de workspace do qual não seja membro.

---

## 8. Modelo de dados

### 8.1 Decisões transversais

- **Dinheiro:** `Int` em centavos. Limite ~R$ 21 mi por valor (`int4` = 2.147.483.647 centavos); somas em `BIGINT`.
- **Sinal:** sempre positivo; `type` dá a direção. Sem exceção.
- **Datas de transação:** `DATE`. Timestamps de sistema: `TIMESTAMPTZ`. O deploy tem um único `TZ` (Brasil); crons rodam nele.
- **IDs:** UUID v7 gerado na aplicação (Postgres 16 não tem nativo).
- **Soft delete:** `deletedAt`. Uniques que envolvem dados do usuário são **parciais** (`WHERE deletedAt IS NULL`), e **toda leitura e todo derivado filtram `deletedAt IS NULL`** — isso é implícito em todas as fórmulas deste documento.
- **Escopo:** financeiro tem `workspaceId` obrigatório e indexado; identidade tem `userId`; mutações guardam `createdById`/`updatedById`.
- **Eventos:** `Outbox` na mesma transação da escrita (§9.3).

### 8.2 Diagrama

```
User ─┬──< Session
      ├──< PasswordResetToken
      ├──< Notification
      ├──< NotificationPreference
      └──< WorkspaceMember >──┐
                              │
                         Workspace ─┬──< Invitation
                                    ├──< Account ─┬── CreditCardInfo   (1–1, só CREDIT_CARD)
                                    │             └──< Invoice
                                    ├──< Category  (parentId → Category)
                                    ├──< Tag
                                    ├──< Transaction ─┬──< TransactionTag >── Tag
                                    │                 ├──< Attachment
                                    │                 ├─── Account         (accountId / toAccountId)
                                    │                 ├─── Category
                                    │                 ├─── Invoice         (invoiceId / paysInvoiceId)
                                    │                 ├─── InstallmentGroup
                                    │                 ├─── PlannedItem     (plannedItemId + plannedDate)
                                    │                 └─── ImportBatch
                                    ├──< PlannedItem ──< PlannedOverride
                                    ├─── SavingsPlan  (1–1 com o workspace)
                                    ├──< Budget ──< BudgetAlert
                                    ├──< Goal ──< GoalContribution >── Transaction
                                    ├──< CategoryRule
                                    ├──< ImportBatch ──< ImportRow
                                    ├──< AuditLog
                                    └──< Outbox

Tabelas de sistema, sem workspace:  ProcessedEvent · IdempotencyKey
```

### 8.3 Identidade e acesso

**User** — `id, email citext unique, passwordHash, name, role enum ADMIN · USER, isActive, settings jsonb, lastLoginAt, createdAt, updatedAt`

**Session** — `id, userId, tokenHash, familyId, userAgent, ip, expiresAt, revokedAt, createdAt` — `familyId` permite revogar a família toda ao detectar reuso (UC-005).

**PasswordResetToken** — `id, userId, tokenHash, expiresAt, usedAt`

**Workspace** — `id, name, currency, ownerId, settings jsonb, createdAt, deletedAt` — a URL usa o `id`; sem slug (evita colisão entre usuários). **Invariante:** `ownerId` sempre tem uma linha correspondente em `WorkspaceMember` com `role=OWNER`; as duas escritas acontecem na mesma transação, na criação (UC-014) e na troca de dono (UC-023).

**WorkspaceMember** — `workspaceId, userId, role enum OWNER · EDITOR · VIEWER, joinedAt` — pk composta

**Invitation** — `id, workspaceId, email, role, tokenHash, invitedById, expiresAt, acceptedAt, createdAt` — unique parcial `(workspaceId, email)` enquanto `acceptedAt IS NULL`

**Notification** — `id, userId, workspaceId?, type, title, body, data jsonb, readAt, createdAt` — índice `(userId, readAt, createdAt desc)`

**NotificationPreference** — `userId, type, inApp, email` — pk composta

### 8.4 Financeiro (todas com `workspaceId`)

**Account** — `id, workspaceId, name, type enum CHECKING · SAVINGS · CASH · INVESTMENT · CREDIT_CARD, initialBalanceCents, initialBalanceDate, currency, color, icon, includeInTotal, archivedAt, deletedAt, createdById`

**CreditCardInfo** — `accountId pk/fk, closingDay, dueDay, limitCents, paymentAccountId?`

**Invoice**

| campo                              | obs                                                                          |
| ---------------------------------- | ---------------------------------------------------------------------------- |
| id, workspaceId, accountId         |                                                                              |
| referenceMonth `date`              | dia 1                                                                        |
| closingDate, dueDate `date`        | congeladas na criação; mudar `closingDay` no cartão só afeta faturas futuras |
| status enum `OPEN · CLOSED`        | **só o ciclo de datas**. "Paga" é derivado (abaixo).                         |
| unique (accountId, referenceMonth) |                                                                              |

Derivados de fatura (calculados na leitura, testados em `domain`; em todos, `deletedAt IS NULL`):

```
compras(f)       = SUM(EXPENSE com invoiceId=f) - SUM(INCOME com invoiceId=f)   # estorno abate
saldoAnterior(f) = max(0, totalDevido(f-1) - pagamentos(f-1))                     # remanescente carregado
totalDevido(f)   = compras(f) + saldoAnterior(f)
pagamentos(f)    = SUM(TRANSFER com paysInvoiceId=f AND status=CLEARED)
situação(f)      = OPEN | CLOSED | PAID (CLOSED e pagamentos ≥ totalDevido)
                              | PARTIAL (CLOSED e 0 < pagamentos < totalDevido)
```

`compras(f)` **não** filtra `status`: uma compra ainda `PENDING` já pertence à fatura, mesmo sem ter saído da conta. `pagamentos(f)` filtra `CLEARED`: pagamento agendado não quita fatura.

**Category** — `id, workspaceId, parentId?, name, type enum INCOME · EXPENSE, nature enum FIXED · VARIABLE · OCCASIONAL (só despesa), essential bool, color, icon, isSystem, sortOrder, deletedAt` — categorias de sistema: _Ajuste de saldo_, _Sem categoria_.

**Tag** — `id, workspaceId, name, color, deletedAt` — unique parcial `(workspaceId, name)`

**Transaction**

| campo                                                     | obs                                                                                                                                                                                                                                                        |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id, workspaceId                                           |                                                                                                                                                                                                                                                            |
| type enum `INCOME · EXPENSE · TRANSFER`                   |                                                                                                                                                                                                                                                            |
| status enum `PENDING · CLEARED`                           |                                                                                                                                                                                                                                                            |
| date `date`, amountCents `int > 0`, description, notes    |                                                                                                                                                                                                                                                            |
| accountId                                                 | origem                                                                                                                                                                                                                                                     |
| toAccountId?                                              | só TRANSFER, mesma moeda, ≠ accountId                                                                                                                                                                                                                      |
| categoryId?                                               | null em TRANSFER                                                                                                                                                                                                                                           |
| invoiceId?                                                | INCOME/EXPENSE em conta cartão                                                                                                                                                                                                                             |
| paysInvoiceId?                                            | TRANSFER cuja `toAccountId` é cartão: qual fatura está pagando                                                                                                                                                                                             |
| installmentGroupId?, installmentNumber?                   |                                                                                                                                                                                                                                                            |
| plannedItemId?, plannedDate?                              | ocorrência prevista que esta transação realizou. `plannedDate` é sempre a **data original** da ocorrência, mesmo se ela foi adiada. Unique parcial `(plannedItemId, plannedDate) WHERE deletedAt IS NULL`: idempotência da confirmação, manual ou por cron |
| importBatchId?, importHash?, externalId?                  | `importHash` tem **índice, não unique** (§7.12, UC-110). `externalId` tem unique parcial `(workspaceId, accountId, externalId) WHERE deletedAt IS NULL AND externalId IS NOT NULL`                                                                         |
| isAdjustment `bool`                                       | criada pela reconciliação (UC-037)                                                                                                                                                                                                                         |
| createdById, updatedById, createdAt, updatedAt, deletedAt |                                                                                                                                                                                                                                                            |

Índices: `(workspaceId, date desc)`, `(accountId, date)`, `(toAccountId, date)`, `(categoryId, date)`, `(invoiceId)`, `(paysInvoiceId)`, `(installmentGroupId)`, `(workspaceId, importHash)`.

Regras (em `core`, com constraints onde o Postgres consegue):

- `TRANSFER`: `toAccountId ≠ accountId`, `categoryId IS NULL`, contas do mesmo workspace e moeda.
- `INCOME`/`EXPENSE`: `toAccountId IS NULL`; em conta cartão recebem `invoiceId` por `resolveInvoice`.
- Transação em fatura com situação `PAID` só pode ser editada reabrindo (remover o pagamento, corrigir, pagar de novo).
- Conta com qualquer transação (inclusive como `toAccountId`) não aceita `DELETE`, só `archive`.

**InstallmentGroup** — `id, workspaceId, totalCents, installmentCount, firstDate, description`

**TransactionTag** — `transactionId, tagId` — pk composta

**Attachment** — `id, workspaceId, transactionId, fileName, mimeType, sizeBytes, storagePath, uploadedById, createdAt`

**PlannedItem** (lançamento previsto)

| campo                                                                                                     | obs                                                                                                                          |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| id, workspaceId, name                                                                                     | ex.: "Salário", "Freela", "Aluguel"                                                                                          |
| type enum `INCOME · EXPENSE`                                                                              | transferência prevista (ex.: aporte mensal) usa `EXPENSE` na conta de origem com `goalId`                                    |
| accountId, categoryId, goalId?                                                                            | `goalId`: ao confirmar, cria o aporte na meta                                                                                |
| frequency enum `ONCE · WEEKLY · MONTHLY · YEARLY`, interval, dayOfMonth?, dayOfWeek?, startDate, endDate? | `interval` = a cada N períodos. Em `ONCE`, `interval`, `dayOfMonth` e `dayOfWeek` são ignorados e a ocorrência é `startDate` |
| amountMode enum `FIXED · VARIABLE · RANGE`                                                                |                                                                                                                              |
| amountCents?                                                                                              | FIXED; valor padrão em VARIABLE; esperado em RANGE                                                                           |
| minCents?, maxCents?                                                                                      | RANGE                                                                                                                        |
| estimateFromLastN?                                                                                        | VARIABLE sem valor no mês: média das últimas N ocorrências realizadas                                                        |
| certainty enum `CONFIRMED · PROBABLE · UNCERTAIN`                                                         | entra nos cenários da previsão                                                                                               |
| autoConfirm, active, createdById, createdAt, deletedAt                                                    |                                                                                                                              |

**PlannedOverride** — `id, plannedItemId, occurrenceDate, amountCents?, status enum ADJUSTED · POSTPONED · SKIPPED, newDate?, note, createdById` — unique `(plannedItemId, occurrenceDate)`. Guarda só as exceções: valor diferente num mês, adiamento ou "não vai acontecer". A grade de valores variáveis mês a mês também é gravada aqui (`ADJUSTED`). `occurrenceDate` é sempre a data original — é a chave que liga override, ocorrência e transação confirmada.

**SavingsPlan** — `workspaceId pk, mode enum FIXED · PERCENT_OF_INCOME, amountCents?, percent?, startMonth, active` — quanto o workspace quer guardar por mês.

**Budget** — `id, workspaceId, categoryId, month, limitCents` — unique `(workspaceId, categoryId, month)`

**BudgetAlert** — `budgetId, threshold (80|100), sentAt` — pk composta; evita alertar duas vezes no mesmo mês

**Goal** — `id, workspaceId, name, targetCents, deadline?, priority, accountId?, color, icon, completedAt, deletedAt`

**GoalContribution** — `id, goalId, transactionId?, amountCents, date, note`

**CategoryRule** — `id, workspaceId, pattern, categoryId, priority, hits`

**ImportBatch** — `id, workspaceId, accountId, source enum OFX · CSV, fileName, storagePath, status enum QUEUED · PARSING · REVIEW · COMMITTED · FAILED, columnMapping jsonb?, rowsTotal, rowsNew, rowsDuplicated, error?, requestedById, createdAt, finishedAt`

**ImportRow** — `id, importBatchId, date, amountCents, type, description, externalId?, importHash, suggestedCategoryId?, suggestedPlannedItemId?, suggestedPlannedDate?, duplicateOf?, wasDeletedBefore bool, selected bool, transactionId?`

**AuditLog** — `id, workspaceId?, userId, entity, entityId, action enum CREATE · UPDATE · DELETE · RESTORE · BULK, before jsonb?, after jsonb?, requestId, at` — índice `(entity, entityId, at desc)`

### 8.5 Sistema

**Outbox** — `id (= eventId), subject, payload jsonb, createdAt, publishedAt?, attempts` — índice parcial `WHERE publishedAt IS NULL`

**ProcessedEvent** — `consumer, eventId, processedAt` — pk composta; idempotência de consumers

**IdempotencyKey** — `userId, key, requestHash, responseStatus, responseBody, createdAt` — pk `(userId, key)`; TTL 24 h via cron

### 8.6 Derivados

Todos calculados na leitura, em SQL com índice, e todos filtrando `deletedAt IS NULL`. Testados em `domain` com casos de borda.

```sql
-- saldo da conta X (só efetivadas, só a partir da data do saldo inicial)
initialBalanceCents
  + SUM(amount) WHERE type=INCOME   AND accountId=X   AND status=CLEARED AND date >= initialBalanceDate
  - SUM(amount) WHERE type=EXPENSE  AND accountId=X   AND status=CLEARED AND date >= initialBalanceDate
  - SUM(amount) WHERE type=TRANSFER AND accountId=X   AND status=CLEARED AND date >= initialBalanceDate
  + SUM(amount) WHERE type=TRANSFER AND toAccountId=X AND status=CLEARED AND date >= initialBalanceDate
-- saldo projetado: a mesma soma incluindo PENDING + as ocorrências previstas
--                  (expandOccurrences) até a data alvo
-- histórico de saldo: SUM(...) OVER (ORDER BY date) por dia
-- patrimônio: soma dos saldos das contas com includeInTotal (cartão entra negativo)
```

Transação anterior à `initialBalanceDate` é histórico importado: aparece nos relatórios do período, mas não soma ao saldo, porque o saldo inicial já a contém.

Quando um workspace passar de algumas centenas de milhares de transações, o corte documentado em §9.5 (read model de relatórios) entra. Até lá, medir antes de otimizar.

---

## 9. Eventos e worker

### 9.1 Subjects e stream

```
fina.ws.{workspaceId}.{aggregate}.{action}   domínio financeiro
fina.user.{userId}.{aggregate}.{action}      identidade
fina.sys.{action}                            sistema
fina.dlq.{consumer}                          mensagens esgotadas
```

Stream JetStream `FINA` em `fina.>`, política **Limits** (vários consumers leem a mesma mensagem), retenção 7 dias / 1 GB. Consumers **duráveis** por handler do worker (`worker-imports`, `worker-notifications`, `worker-budget-alerts`), com _queue group_ para réplicas. O SSE da API **não** usa consumer durável: cada réplica assina via NATS core (§9.4).

### 9.2 Catálogo (MVP)

A coluna "Subject" usa a forma curta `{aggregate}.{action}`; o subject real recebe o prefixo `fina.ws.{workspaceId}.` para eventos de workspace e `fina.user.{userId}.` para eventos de identidade, conforme a §9.1. O prefixo sai do envelope, não é escrito à mão em lugar nenhum.

| Subject                                       | Publica                              | Consome            | Efeito                                                                                                                           |
| --------------------------------------------- | ------------------------------------ | ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `user.registered`                             | api                                  | notifications      | boas-vindas                                                                                                                      |
| `user.password_reset_requested`               | api                                  | notifications      | e-mail com link                                                                                                                  |
| `workspace.invitation_created`                | api                                  | notifications      | e-mail de convite                                                                                                                |
| `transaction.created / updated / deleted`     | api, worker (confirmação automática) | budget-alerts, sse | recalcula gasto da categoria no mês; se cruzou 80/100% e não há `BudgetAlert` → `budget.threshold_reached`; sse invalida queries |
| `budget.threshold_reached`                    | worker                               | notifications      | notifica membros                                                                                                                 |
| `invoice.closed`                              | worker (cron)                        | notifications      | "fatura fechou, vence dia X"                                                                                                     |
| `invoice.due_soon`                            | worker (cron)                        | notifications      | 3 dias antes, se situação ≠ PAID                                                                                                 |
| `import.requested`                            | api                                  | imports            | parseia, cria `ImportRow`s                                                                                                       |
| `import.progress`                             | worker                               | sse                | barra de progresso                                                                                                               |
| `import.ready_for_review / failed`            | worker                               | sse, notifications |                                                                                                                                  |
| `import.committed`                            | api                                  | sse                |                                                                                                                                  |
| `planned.occurrence_confirmed`                | api, worker (cron `autoConfirm`)     | sse, notifications | sse sempre; **notificação só quando `data.automatic = true`**, para não avisar o usuário de algo que ele acabou de fazer na tela |
| `planned.occurrence_due / overdue`            | worker (cron)                        | notifications      | lembrete no dia; aviso se passou da data e não foi confirmada nem marcada como "não vai acontecer"                               |
| `forecast.negative_balance / savings_at_risk` | worker (cron)                        | notifications      | previsão com saldo negativo ou plano de poupança não coberto nos próximos 3 meses; um aviso por mês                              |
| `goal.completed`                              | api                                  | notifications      | detectado no aporte                                                                                                              |
| `notification.created`                        | worker                               | sse                | sino atualiza                                                                                                                    |

Envelope (`@fina/events`): `{ id (uuid v7), subject, occurredAt, workspaceId?, userId?, requestId?, version: 1, data: T }`, `data` validado por Zod por subject.

### 9.3 Garantias

- **Outbox transacional.** O caso de uso em `core` grava entidade + `AuditLog` + `Outbox` na mesma `prisma.$transaction`. O `OutboxRelay` (na API, a cada 500 ms, `SELECT ... FOR UPDATE SKIP LOCKED LIMIT 100`) publica e marca `publishedAt`. Réplicas não colidem. Fallback no worker a cada 30 s cobre API fora do ar.
- **At-least-once + idempotência.** Consumer insere em `ProcessedEvent` na mesma transação do efeito; conflito = já processado, `ack` e segue.
- **Retry** pelo JetStream (`max_deliver: 5`, backoff). Depois, `fina.dlq.{consumer}`, visível no admin com botão de reprocessar (UC-133).
- **Ordem** por subject dentro do stream. Consumer de alerta de orçamento serializa por `workspaceId` (queue group + subject).

### 9.4 SSE

`GET /api/v1/events/stream` autentica pelo cookie na conexão, assina `fina.user.{userId}.>` e `fina.ws.{wsId}.>` para os workspaces onde é membro, via **NATS core** (sem JetStream). Se o browser estiver desconectado o evento se perde, e isso é correto: na reconexão o front refaz as queries. Ping a cada 25 s mantém o proxy do Next vivo.

### 9.5 Fronteira entre API e worker

Um banco, dois serviços, **um código de escrita** (`@fina/core`). Isso é um monólito modular com dois runtimes, deliberadamente: consistência forte onde há dinheiro, assíncrono onde não precisa.

| Escrita                                                                                             | Quem chama o `core`        |
| --------------------------------------------------------------------------------------------------- | -------------------------- |
| Identidade, contas, transações manuais, categorias, orçamentos, metas, regras, commit de importação | API                        |
| Confirmação automática de lançamentos previstos, fechamento de fatura                               | worker (cron)              |
| `ImportBatch.status`, `ImportRow`                                                                   | worker                     |
| `Notification`, `BudgetAlert`, `ProcessedEvent`                                                     | worker                     |
| `Outbox`                                                                                            | quem escreveu; relay marca |

Cortes futuros já desenhados, sem mudar o front:

1. **notifications** vira serviço próprio com banco próprio; mesmo subject, `GET /notifications` roteado pelo proxy.
2. **reports** vira serviço com read model (CQRS) alimentado por `transaction.*`. Só quando medição mostrar necessidade.
3. **imports** sai do worker se parsing pesar.
4. **Caddy/Traefik** substitui o proxy do Next quando houver mais de um serviço HTTP.

Em todos os casos, o que muda é o destino no proxy e o dono do consumer; `@fina/core` e `@fina/domain` seguem iguais.

### 9.6 Regras críticas (em `domain`, puras, testadas)

- `resolveInvoice(closingDay, date)`: compra **até** `closingDay` inclusive entra na fatura do mês; depois, na do mês seguinte. `closingDay` maior que o mês (31 em fevereiro) vira último dia. Cria a `Invoice` se não existir, com datas congeladas.
- `splitInstallments(totalCents, n)`: resto vai para a primeira parcela (`100,00 / 3` → 33,34 + 33,33 + 33,33). Cada parcela resolve a própria fatura.
- `expandOccurrences(item, overrides, from, to)`: gera as ocorrências previstas do período. Mensal com `dayOfMonth=31` em mês curto = último dia; não pula meses. Aplica overrides (valor ajustado, adiada, não vai acontecer) e ignora as já realizadas (há transação com o mesmo `plannedItemId` + `plannedDate`). A identidade da ocorrência é sempre a **data original**, mesmo quando adiada.
- `estimateVariable(item, realized)`: valor esperado de item `VARIABLE` sem valor no mês = média das últimas N realizações; sem histórico, `amountCents`.
- `computeForecast(balances, occurrences, installments, openInvoices, budgets, scenario)`: fluxo mês a mês (entradas, saídas, sobra, saldo final) nos cenários conservador / esperado / otimista. Orçamento de categoria variável entra como despesa prevista pelo valor ainda não consumido no mês.
- `savingsPlan(forecast, plan, goals)`: valor a guardar por mês, cobertura pela sobra prevista, falta, e aporte mensal necessário por meta = (alvo − acumulado) ÷ meses até o prazo, distribuindo por prioridade quando a sobra não cobre tudo.
- `computeInvoice(...)`: fórmulas da §8.4.
- `computeFreeUntilMonthEnd(...)` e `cardDebt(...)`: quanto está livre até o fim do mês (§24).
- `matchPlannedOccurrence(...)` e `likelyTransactions(...)`: a mesma regra de "isto parece ser aquilo" nos dois sentidos, da linha do extrato para a ocorrência (UC-112) e da ocorrência atrasada para o lançamento (UC-143). Mesma conta, mesmo tipo, até 5 dias e até 5% de diferença (mínimo R$ 1,00).
- `importHash(accountId, date, amountCents, normalize(description), externalId)`: `normalize` = trim, lowercase, colapsa espaços, remove acentos. Serve para **detectar** duplicata, não para impedi-la (§7.12).
- `computeBalance`, `projectGoal(contribs, target, deadline)`.

### 9.7 Crons (worker, `pg_advisory_lock` por job)

| Job                     | Quando       | Faz                                                                                                                                  |
| ----------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `planned.auto_confirm`  | diário 00:05 | ocorrências de itens `autoConfirm` com data ≤ hoje → transações via `core` (idempotente pelo unique de `plannedItemId, plannedDate`) |
| `planned.reminders`     | diário 08:00 | publica `occurrence_due` (vence hoje) e `occurrence_overdue` (vencida, não confirmada)                                               |
| `forecast.alerts`       | diário 08:10 | calcula a previsão de 3 meses por workspace; publica `negative_balance` / `savings_at_risk` uma vez por mês                          |
| `invoices.close`        | diário 00:10 | `OPEN` com `closingDate < hoje` → `CLOSED`, publica `invoice.closed`                                                                 |
| `invoices.due_soon`     | diário 09:00 | publica para faturas que vencem em 3 dias e não estão `PAID`                                                                         |
| `outbox.relay_fallback` | 30 s         | publica `Outbox` pendente há > 10 s                                                                                                  |
| `cleanup`               | diário 03:00 | sessões expiradas, `IdempotencyKey` > 24 h, arquivos de import > 30 dias, workspaces soft-deleted > 30 dias                          |

**Ao ligar**, o worker roda `planned.auto_confirm` e `invoices.close`, nessa ordem
(`catch-up.job.ts`): o computador de casa costuma estar desligado de madrugada, e o
relógio não cobra atraso. Os avisos e a limpeza ficam só no horário deles. Fatura
fechada com atraso, já vencida e já paga, não gera aviso.

---

## 10. API (REST)

Base pública: `http://localhost:3000/api/v1` (proxy do Next → `api:3001`). Cookies `httpOnly`. `X-Request-Id` ecoado.

Erros: `{ statusCode, error, message, details?: [{ path, message }], requestId }`. Listagens: `?page&pageSize&sort` → `{ data, meta }`.

`POST`s de criação aceitam `Idempotency-Key` (uuid): mesma chave + mesmo corpo em 24 h devolve a resposta original; mesma chave com corpo diferente responde `409`.

**Convenção de rota:** todo recurso financeiro vive sob `/workspaces/:wsId/` — é isso que dá ao `WorkspaceMemberGuard` o que checar. Na tabela abaixo esse prefixo aparece como `…/`. As únicas rotas fora dele são as de identidade (`/auth`, `/me`), as de convite por token (que são anteriores ao vínculo), `/notifications`, `/events/stream`, `/admin` e as que carregam o workspace no próprio recurso (`/invoices/:id`, `/attachments/:id`, `/installments/:groupId`), onde o guard resolve o `workspaceId` a partir do registro antes de liberar.

| Recurso           | Endpoints                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth              | `POST /auth/register` · `/login` · `/refresh` · `/logout` · `/forgot-password` · `/reset-password` · `GET /auth/me`                                                                                                                                                                                                                                                                                                                                                         |
| Me                | `PATCH /me` · `/me/password` · `GET /me/sessions` · `DELETE /me/sessions/:id` · `DELETE /me/sessions` · `GET /me/notification-preferences` · `PUT`                                                                                                                                                                                                                                                                                                                          |
| Workspaces        | `GET /workspaces` · `POST` · `GET /:wsId` · `PATCH` · `DELETE` (OWNER) · `GET /:wsId/members` · `PATCH /:wsId/members/:userId` · `DELETE` · `POST /:wsId/leave` · `GET /:wsId/export` (zip)                                                                                                                                                                                                                                                                                 |
| Invitations       | `POST …/invitations` · `GET` · `DELETE /:id` · `GET /invitations/:token` · `POST /invitations/:token/accept`                                                                                                                                                                                                                                                                                                                                                                |
| Accounts          | `…/accounts` CRUD (DELETE → 409 se tem transações) · `POST …/accounts/:id/archive` · `POST …/accounts/:id/reconcile { targetBalanceCents, date }` · `GET …/accounts/:id/balance-history`                                                                                                                                                                                                                                                                                    |
| Categories / Tags | `…/categories` CRUD + `…/categories/tree` · `DELETE …/categories/:id?moveTo=` · `…/tags` CRUD                                                                                                                                                                                                                                                                                                                                                                               |
| Transactions      | `…/transactions` CRUD com filtros · `POST …/transactions/:id/restore` · `/duplicate` · `POST …/transactions/bulk` · `GET …/transactions/:id/history`                                                                                                                                                                                                                                                                                                                        |
| Installments      | `POST …/transactions/installments` · `PATCH /installments/:groupId?from=N` (esta e próximas) · `DELETE /installments/:groupId`                                                                                                                                                                                                                                                                                                                                              |
| Credit cards      | `GET /credit-cards/:accountId/invoices` (com derivados) · `GET /invoices/:id` · `POST /invoices/:id/pay { fromAccountId, amountCents, date }` · `DELETE /invoices/:id/payments/:txId`                                                                                                                                                                                                                                                                                       |
| Planned items     | `…/planned-items` CRUD · `POST …/planned-items/:id/pause` · `GET …/planned-occurrences?from&to` (expandidas, com status) · `POST …/planned-occurrences/confirm { plannedItemId, date, amountCents, accountId? }` · `POST …/planned-occurrences/link { plannedItemId, date, transactionId }` · `DELETE …/planned-occurrences/link/:transactionId` · `GET …/planned-occurrences/overdue` · `PUT …/planned-items/:id/overrides` (grade de valores / adiar / não vai acontecer) |
| Forecast          | `GET …/forecast?months=12&scenario=` · `GET …/forecast/planned-vs-actual?month`                                                                                                                                                                                                                                                                                                                                                                                             |
| Savings plan      | `GET …/savings-plan` · `PUT` · `GET …/savings-plan/status?months=12`                                                                                                                                                                                                                                                                                                                                                                                                        |
| Budgets           | `GET …/budgets?month` (com `spentCents`) · `PUT` (lote) · `POST …/budgets/copy`                                                                                                                                                                                                                                                                                                                                                                                             |
| Goals             | `…/goals` CRUD · `…/goals/:id/contributions` · `GET …/goals/:id/projection` (inclui aporte mensal necessário)                                                                                                                                                                                                                                                                                                                                                               |
| Imports           | `POST …/imports` (multipart → `202 { importId }`) · `GET …/imports/:id` · `PATCH …/imports/:id/rows` · `POST …/imports/:id/commit` · `DELETE …/imports/:id`                                                                                                                                                                                                                                                                                                                 |
| Attachments       | `POST …/transactions/:id/attachments` · `GET /attachments/:id` · `DELETE /attachments/:id`                                                                                                                                                                                                                                                                                                                                                                                  |
| Reports           | `…/reports/summary?month` · `/cashflow` · `/by-category` · `/by-nature` · `/net-worth` · `/savings-rate` · `/projection` · `/export.csv`                                                                                                                                                                                                                                                                                                                                    |
| Rules             | `…/rules` CRUD · `POST …/rules/test`                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Notifications     | `GET /notifications?unread` · `POST /notifications/:id/read` · `POST /notifications/read-all`                                                                                                                                                                                                                                                                                                                                                                               |
| Events            | `GET /events/stream` (SSE, multi-workspace)                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Admin             | `GET /admin/users` · `PATCH /admin/users/:id` · `POST /admin/users/:id/reset-link` · `GET/PATCH /admin/settings` · `GET /admin/system` · `POST /admin/dlq/:id/replay`                                                                                                                                                                                                                                                                                                       |
| Health            | `GET /health` (api), `:3002/health` (worker)                                                                                                                                                                                                                                                                                                                                                                                                                                |

Swagger em `/api/docs`.

### 10.1 Pipeline

```
HTTP → RequestId → helmet → cookie-parser
    → Throttler (IP; login também por e-mail; 600/min por usuário autenticado)
    → JwtAuthGuard (cookie → req.user; rejeita isActive=false)
    → WorkspaceMemberGuard (:wsId + @RequireRole; cache 30 s)
    → IdempotencyInterceptor (POSTs com header)
    → ZodValidationPipe (schema de @fina/contracts)
    → Controller → caso de uso do `core` (transação + audit + outbox)
    → HttpExceptionFilter
```

### 10.2 Auth

- argon2id. Access JWT 15 min, cookie `httpOnly; SameSite=Lax; Path=/`. Refresh opaco 30 dias, hash em `Session`, cookie com `Path=/api/v1/auth`, rotação a cada uso; reuso de token antigo revoga a `familyId` inteira.
- **Por que o access fica em `Path=/` e não em `/api`:** preso em `/api`, ele deixa de ser enviado nas requisições de página, e o `middleware.ts` do Next (§11) — que decide entre mostrar a tela e mandar para o login — nunca enxerga sessão nenhuma. O resultado é uma aplicação que responde certo por `curl` e é inutilizável no browser. A restrição de caminho paga no **refresh**, que é a credencial de 30 dias e assim não trafega em nenhuma outra chamada; o access dura 15 minutos.
- Papéis de workspace **não** vão no token: são lidos do banco a cada request (com cache curto), para que remover um membro tenha efeito imediato.

---

## 11. Front-end

- **Proxy:** o `next.config.ts` reescreve tudo que chega em `/api/*` para a API interna. O browser nunca sabe a porta da API. Mesma origem = cookies e SSE sem fricção.

  ```ts
  // frontend/web/next.config.ts
  rewrites: async () => [
    { source: '/api/:path*', destination: process.env.API_INTERNAL_URL + '/api/:path*' },
  ];
  ```

- **Dados só em Client Components** via TanStack Query; Server Components para shell. `middleware.ts` redireciona para `/login` se não há cookie (checagem leve; a API é a autoridade).
- **Workspace atual** na URL (`/w/[wsId]/...`); `useWorkspace()` injeta em todos os hooks. Último usado vai em cookie para o redirect pós-login.
- **Papéis na UI:** `VIEWER` vê ações desabilitadas com tooltip, não escondidas.
- **SSE:** `useEventStream()` uma vez por sessão; mapa evento → chaves de query a invalidar. Reconexão com backoff e refetch geral ao reconectar.
- **`api-client.ts`:** 401 → refresh uma vez → `/login`. Gera `Idempotency-Key` em mutations de criação e propaga `X-Request-Id`.
- **Dinheiro:** `@fina/utils` + `Intl.NumberFormat('pt-BR')`, input mascarado. O front **formata, não calcula**.
- **Lançar** é escrever uma frase (UC-144), atalho `N`. O formulário completo, em Sheet, fica no Extrato e abre já preenchido a partir da frase.
- **Planejamento:** lista de lançamentos previstos e uma **grade mês a mês** (linhas = itens, colunas = meses) para digitar valores variáveis, com ações por célula: confirmar, ajustar, adiar, não vai acontecer.
- **Previsão:** gráfico de saldo projetado com os três cenários, tabela mês a mês (entradas, saídas, sobra, quanto guardar) e destaque do primeiro mês negativo.
- **Tabela paginada**, de 50 em 50, com edição e lote. **Preview de CSV** no browser usa `@fina/parsers`, o mesmo código do worker.
- Tema claro/escuro; três destinos no topo e "Tudo"; filtros na URL com `nuqs`.

### 11.1 Sistema visual

O desenho (tese, cor, letra, estados, peças e proibições) mora em
[DESIGN.md](../DESIGN.md). Aqui fica só como o código o sustenta.

- **Tokens** em `globals.css`, em hexadecimal, com o claro e o escuro declarados um
  depois do outro. Nenhum componente escreve cor.
- **O chão** (`ground` com `ground-free`, `ground-credit`…) redefine os tokens de
  texto, botão, linha, foco e tarja dentro de um bloco de cor. O componente que está
  em cima não precisa saber disso.
- **Utilitários** são declarados com `@utility`: no Tailwind v4 só eles aceitam
  prefixo (`md:`, `hover:`). Uma classe comum com prefixo não gera CSS, sem aviso.
- **O rio** é separado em três: `river.ts` faz a conta e a geometria, sem React e com
  teste; `river-map.tsx` desenha o do computador, e `river-bank.tsx`, o do celular.
  O caminho até hoje vem de `GET /accounts/:id/balance-history`, somado conta a conta.
- **Duas formas, uma montada:** `useWide` escolhe entre o desenho do computador e o do
  celular no ponto `desk` (1100px). Os dois na página duplicariam os formulários.
- **Tema:** claro, escuro ou o do sistema, em "Tudo" ou em Configurações. A escolha e
  o modo de valores ocultos são aplicados no `<html>` por um script em linha ANTES da
  primeira pintura, para a tela não piscar no tema errado.
- **Valores ocultos:** todo dinheiro passa por `<Money>`, que marca o elemento com
  `data-money`; "Ocultar valores" liga `data-privacy` no `<html>` e uma regra de CSS
  esconde o valor. `formatCents` solto na tela vaza, e forma proporcional ao valor
  também: por isso existe `blindRiver`.
- **Escala:** o texto diz o que é (`type-section`, `type-verse`), e o tamanho mora em
  `globals.css`, junto com as larguras de tela (`<Page width>`), o alvo de toque
  (`min-h-target`) e o raio. Nome novo de medida entra também na lista de
  `lib/utils.ts`, senão o `cn` não resolve conflito com ele.
- **Painéis:** `Dialog`, `Sheet` e "Tudo" usam `useModal`: o foco entra no primeiro
  campo, dá a volta lá dentro e volta para quem abriu, e o fundo não rola. Com um
  painel aberto os atalhos de uma tecla não valem.
- **Título da aba:** cada rota tem um `layout.tsx` com `titled('…')`, porque as
  páginas são de cliente e não podem exportar `metadata`. O primeiro Tab de toda tela
  é "Pular para o conteúdo".
- **Falha não é vazio.** Tela que não carregou mostra `LoadError` com "Tentar de
  novo". "Nada lançado ainda" só aparece quando a API respondeu que não há nada.
- **Capturas e medidas:** `pnpm visual` (ver `COMANDOS.md`).

---

## 12. Como roda na sua máquina

### Desenvolvimento

```bash
cp .env.example .env
docker compose up -d db nats mailpit
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm dev            # web :3000 (proxy → api), api :3001, worker :3002
```

Atalhos por bloco, úteis quando você está mexendo só de um lado:

```bash
pnpm --filter @fina/web dev        # só o front
pnpm --filter "./backend/**" dev   # só o back (api + worker)
pnpm test --filter @fina/domain    # os testes que rodam em milissegundos
```

### "Só ligar"

```bash
docker compose --profile full up -d
# app     → http://localhost:3000        (API em /api/v1, docs em /api/docs)
# mailpit → http://localhost:8025
# nats    → http://localhost:8222
```

`docker-compose.yml`:

```yaml
services:
  db:
    image: postgres:16-alpine
    environment: { POSTGRES_USER: fina, POSTGRES_PASSWORD: fina, POSTGRES_DB: fina }
    ports: ['5432:5432']
    volumes: ['fina_pgdata:/var/lib/postgresql/data']
    healthcheck: { test: ['CMD-SHELL', 'pg_isready -U fina'], interval: 5s }

  nats:
    image: nats:2.10-alpine
    command: ['-js', '-sd', '/data', '-m', '8222']
    ports: ['4222:4222', '8222:8222']
    volumes: ['fina_nats:/data']
    healthcheck: { test: ['CMD', 'wget', '-qO-', 'http://localhost:8222/healthz'], interval: 5s }

  mailpit:
    image: axllent/mailpit
    ports: ['8025:8025', '1025:1025']

  api:
    profiles: ['full']
    build: { context: ., dockerfile: docker/api.Dockerfile }
    env_file: .env
    environment:
      {
        DATABASE_URL: postgresql://fina:fina@db:5432/fina,
        NATS_URL: nats://nats:4222,
        SMTP_HOST: mailpit,
      }
    volumes: ['./data/uploads:/app/data/uploads']
    depends_on: { db: { condition: service_healthy }, nats: { condition: service_healthy } }
    command: sh -c "pnpm --filter @fina/db migrate:deploy && node backend/apps/api/dist/main.js"
    healthcheck:
      {
        test: ['CMD', 'wget', '-qO-', 'http://localhost:3001/api/v1/health'],
        interval: 5s,
        retries: 20,
      }
    # sem "ports": só o web fala com a api

  worker:
    profiles: ['full']
    build: { context: ., dockerfile: docker/worker.Dockerfile }
    env_file: .env
    environment:
      {
        DATABASE_URL: postgresql://fina:fina@db:5432/fina,
        NATS_URL: nats://nats:4222,
        SMTP_HOST: mailpit,
      }
    volumes: ['./data/uploads:/app/data/uploads']
    # espera a api porque é ela que roda a migration
    depends_on:
      {
        db: { condition: service_healthy },
        nats: { condition: service_healthy },
        api: { condition: service_healthy },
      }

  web:
    profiles: ['full']
    build: { context: ., dockerfile: docker/web.Dockerfile }
    environment: { API_INTERNAL_URL: http://api:3001 }
    ports: ['3000:3000']
    depends_on: { api: { condition: service_healthy } }

volumes:
  fina_pgdata:
  fina_nats:
```

As três imagens usam o mesmo contexto (a raiz do repositório), porque o pnpm workspace precisa enxergar `shared/` para instalar as dependências. Cada Dockerfile faz build só do que interessa (`--filter`) e copia apenas o `dist` do seu app.

`.env.example`:

```
DATABASE_URL=postgresql://fina:fina@localhost:5432/fina
NATS_URL=nats://localhost:4222
JWT_SECRET=troque-isto
JWT_ACCESS_TTL=15m
REFRESH_TTL_DAYS=30
API_PORT=3001
WORKER_PORT=3002
WEB_PORT=3000
API_INTERNAL_URL=http://localhost:3001
UPLOAD_DIR=./data/uploads
MAX_UPLOAD_MB=10
ALLOW_REGISTRATION=true
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_FROM=fina@localhost
TZ=America/Sao_Paulo
```

### Backup

```bash
pnpm backup     # ./data/backups/<timestamp>/db.sql.gz + uploads.tar.gz
pnpm restore ./data/backups/<timestamp>
```

NATS não precisa de backup: é transporte. Após restore, o relay republica a `Outbox` pendente.

---

## 13. Segurança

- Cookies `httpOnly` com `Path` restrito; sem CORS (mesma origem); Helmet.
- Isolamento por workspace em guard + `workspaceId` em toda query. Testes de integração com "A tenta ler recurso de B → 404" (UC-028).
- Upload: whitelist MIME, tamanho máximo, nome UUID, servido só por endpoint autenticado que valida o workspace do anexo.
- Rate limit: login 5/min por IP e por e-mail; 600/min por usuário autenticado.
- Tokens de convite/reset: 32 bytes aleatórios, só hash no banco, expiram em 48 h / 1 h, uso único.
- Respostas que não revelam cadastro: `forgot-password` responde igual para e-mail existente e inexistente; login não diferencia e-mail errado de senha errada.
- Admin não lê dados financeiros de outros (§7.17).
- API e worker sem porta pública no modo `full`; NATS com `NATS_TOKEN` se exposto.
- Para internet: HTTPS via Caddy na frente do `web`, cookie `Secure`.

---

## 14. Testes

| Nível       | Onde                                          | Cobre                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unit        | `domain`, `shared/*`, `events`                | `resolveInvoice` (dia 31, fevereiro, dia de fechamento), `splitInstallments` (resto na primeira), `computeInvoice` (parcial, estorno, remanescente, pagamento `PENDING` não conta), `expandOccurrences` (dia 31, overrides, adiada, já realizada, `ONCE`), `estimateVariable`, `computeForecast` (cenários, parcelas, faturas), `savingsPlan` (prioridade, prazo vencido), parsers, `importHash` |
| Unit        | `worker`, `db`, `frontend/web`                | mensagens de aviso, tarefas agendadas e recuperação ao ligar; client do Prisma; o efeito de um lançamento no livre, antes de salvar                                                                                                                                                                                                                                                              |
| Integração  | `core`, contra Postgres real (`fina_test`)    | isolamento entre workspaces; import ponta a ponta; outbox só publica após commit; cron com lock em 2 réplicas; pagamento parcial carrega saldo; confirmação de ocorrência duas vezes → `409`; saldo ignora transação anterior à `initialBalanceDate`                                                                                                                                             |
| Arquitetura | ESLint (`boundaries`) no CI                   | nenhum import de `backend/**` dentro de `frontend/**`; nenhum `PrismaClient` fora de `core`; `domain` sem I/O                                                                                                                                                                                                                                                                                    |
| E2E         | Playwright (`pnpm e2e`)                       | registro → convite → segundo usuário → transação compartilhada                                                                                                                                                                                                                                                                                                                                   |
| Visual      | Playwright (`pnpm visual`), sem API nem banco | captura de cada tela em 390 e 1440 px, claro e escuro; foco, painéis e atalhos no teclado                                                                                                                                                                                                                                                                                                        |

Cada caso de uso da §7 marcado como crítico (§7.16) tem pelo menos um teste de integração nomeado com o ID (`UC-069 pagamento parcial carrega saldo`), para que a rastreabilidade entre documento e suíte seja direta.

---

## 15. Roadmap

A ordem prioriza o objetivo principal (controlar e **prever**). São **10 etapas**, cada uma utilizável sozinha e entregue por inteiro antes da seguinte. Cartão, importação e anexos, que são as partes mais trabalhosas, ficam depois do núcleo de planejamento. O detalhamento de cada etapa — entregáveis, critério de aceite e o que fica de fora — está em [PLANO-DE-IMPLEMENTACAO.md](./PLANO-DE-IMPLEMENTACAO.md).

| #   | Entrega                                 | Inclui                                                                                                                                                                                                                              | Casos de uso                                     |
| --- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 1   | **Fundação**                            | Monorepo com `frontend/`, `backend/` e `shared/`, regra de fronteira no ESLint, compose (db+nats+mailpit), Prisma schema + migration, seed, api/worker com health e evento de ping ponta a ponta, web com proxy, layout e tema, CI. | —                                                |
| 2   | **Identidade + Workspaces**             | Registro, login, refresh, sessões, reset, workspace pessoal, guards, criar/alternar workspace, membros, papéis, convites.                                                                                                           | UC-001 a UC-029                                  |
| 3   | **Contas + Transações**                 | CRUD, transferências, reconciliação, categorias (com natureza e essencial), tags, filtros, tabela, form, auditoria, outbox, idempotência.                                                                                           | UC-030 a UC-043, UC-046 a UC-055, UC-058, UC-059 |
| 4   | **Planejamento**                        | Lançamentos previstos (fixo, variável, faixa; certeza), ocorrências na leitura, grade mês a mês, confirmar / ajustar / adiar / não vai acontecer, `autoConfirm` no worker, previsto × realizado.                                    | UC-074 a UC-088                                  |
| 5   | **Previsão + Poupança + Metas**         | Fluxo de caixa de até 24 meses com três cenários, plano de poupança, metas com aporte mensal necessário.                                                                                                                            | UC-089 a UC-095, UC-100 a UC-105                 |
| 6   | **Notificações + SSE**                  | Consumers, sino, preferências, e-mail, lembretes de previstos, alertas de previsão, stream. Entra antes dos orçamentos porque é o canal por onde os alertas chegam.                                                                 | UC-123 a UC-127                                  |
| 7   | **Orçamentos + Dashboard + Relatórios** | Orçamentos com alertas via evento, dashboard, relatórios (fixas × variáveis, essenciais, taxa de poupança), export CSV.                                                                                                             | UC-096 a UC-099, UC-117 a UC-122                 |
| 8   | **Cartão**                              | Faturas com derivados, parcelamento, estorno, pagamento parcial, cron de fechamento; parcelas e faturas entram na previsão.                                                                                                         | UC-060 a UC-073                                  |
| 9   | **Importação**                          | Upload → worker → revisão ao vivo → commit. Regras de categorização. Sugestão de casar linha importada com ocorrência prevista.                                                                                                     | UC-106 a UC-116, UC-044, UC-045                  |
| 10  | **Anexos, operação e fechamento**       | Upload de comprovantes, scripts de backup/restore, Dockerfiles e `--profile full`, admin com DLQ, atalhos, mobile, E2E multiusuário.                                                                                                | UC-056, UC-057, UC-128 a UC-136                  |

**MVP utilizável:** etapas 1 a 7. Com elas já é possível cadastrar o que entra e sai, prever os próximos meses, ser avisado e saber quanto guardar. As etapas 8 a 10 completam a aplicação.

---

## 16. Decisões tomadas

| Decisão                 | Escolha                                                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Separação front/back    | Pastas `frontend/` e `backend/` no mesmo repositório, com `shared/` no meio e regra de lint que impede o front de importar o back (§4.3).                            |
| Registro                | Aberto, admin pode fechar. Primeiro usuário é `ADMIN`. Convite fura o bloqueio.                                                                                      |
| Escopo dos dados        | Por workspace. Pessoal ao registrar; compartilhamento por membros com papéis.                                                                                        |
| Mês financeiro          | `settings.monthStartDay` por usuário, default 1.                                                                                                                     |
| Idioma                  | pt-BR na interface e nas pastas de tela; inglês no código e nas rotas.                                                                                               |
| Investimentos           | Tipo de conta com reconciliação de saldo no MVP; posições na fase 2.                                                                                                 |
| Serviços                | API + worker sobre um banco e um `core` compartilhado, conversando por NATS JetStream com outbox. Cortes futuros em §9.5.                                            |
| Relatórios              | Calculados na leitura. Read model só com medição.                                                                                                                    |
| Previsão                | Ocorrências previstas calculadas na leitura a partir de `PlannedItem` + `PlannedOverride`; só as exceções são gravadas. Viram transação apenas ao serem confirmadas. |
| Duplicata na importação | Detectada e sugerida, nunca imposta: duas transações idênticas no mesmo dia são legítimas.                                                                           |
| Origem                  | Browser fala só com o Next; Next proxia a API.                                                                                                                       |

---

## 17. O que a revisão crítica (v1) mudou

| Problema encontrado                                                                                               | Correção                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pagamento parcial marcava fatura como paga e o restante não entrava em nenhuma fatura                             | `Invoice.status` passou a ser só ciclo de datas; pago/parcial e saldo remanescente são derivados (§8.4). Pagamento aponta para a fatura via `paysInvoiceId`; vários pagamentos por fatura. |
| Estorno no cartão não tinha como ser lançado                                                                      | `INCOME` em conta cartão entra na fatura e abate o total.                                                                                                                                  |
| View materializada atualizada pelo worker deixava o dashboard desatualizado logo após um lançamento               | Relatórios calculados na leitura. Consumer `worker.reports` removido. Read model virou corte futuro condicionado a medição.                                                                |
| SSE com consumer durável compartilhado entre réplicas da API entregaria cada evento a uma réplica só              | SSE assina NATS core por réplica; perda em desconexão é aceitável porque o front refaz as queries ao reconectar.                                                                           |
| Web e API em origens diferentes quebram cookies `SameSite` e exigem CORS fora do localhost                        | Next proxia `/api/*`. Uma origem, sem CORS, API sem porta pública no modo `full`.                                                                                                          |
| Worker criava transações de lançamentos previstos, mas a regra dizia "só a API escreve"                           | Pacote `core` com os casos de uso (transação + audit + outbox); API e worker chamam o mesmo código.                                                                                        |
| Apagar conta escondia a perna de transferências de outras contas                                                  | Conta com transações só arquiva.                                                                                                                                                           |
| Relay da outbox em várias réplicas publicaria duplicado                                                           | `SELECT ... FOR UPDATE SKIP LOCKED`.                                                                                                                                                       |
| Stream com política errada silenciaria consumers                                                                  | Política **Limits**, explicitada.                                                                                                                                                          |
| Alerta de orçamento repetiria a cada transação após cruzar 80%                                                    | Tabela `BudgetAlert` por limiar por mês.                                                                                                                                                   |
| Retry de rede num `POST` criaria transação duplicada                                                              | Header `Idempotency-Key` + tabela com TTL.                                                                                                                                                 |
| Dia 31 de fechamento/recorrência em mês curto                                                                     | Clamp para último dia, com teste.                                                                                                                                                          |
| Unique de `importHash` incluía apagadas e impedia reimportar                                                      | Uniques parciais `WHERE deletedAt IS NULL`; reimportação avisa. (Revisto de novo na v3 — ver §19.)                                                                                         |
| Conta de investimento "saldo manual" não tinha mecanismo                                                          | Reconciliação de saldo com transação de ajuste.                                                                                                                                            |
| Sem exportação completa dos dados num sistema multiusuário                                                        | `GET /workspaces/:id/export`.                                                                                                                                                              |
| Slug de workspace colidiria entre usuários                                                                        | URL usa o `id`.                                                                                                                                                                            |
| Faltavam `ProcessedEvent`, `IdempotencyKey`, `familyId` de sessão, `plannedDate` para idempotência da confirmação | Adicionados.                                                                                                                                                                               |

---

## 18. O que a revisão de escopo (v2) acrescentou

| Lacuna em relação ao objetivo                                                                                   | Mudança                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Não havia como dizer quanto **vai** entrar ou sair nos próximos meses; `RecurringRule` só repetia um valor fixo | `PlannedItem` + `PlannedOverride` (§8.4): valores fixos, variáveis mês a mês ou em faixa, com grau de certeza. Ocorrências calculadas na leitura. |
| Não havia como registrar "esse recebimento não vai acontecer" ou "veio menos que o previsto"                    | Ações por ocorrência: confirmar com o valor real, ajustar, adiar, não vai acontecer. Relatório previsto × realizado.                              |
| O saldo projetado ia só até o fim do mês                                                                        | Previsão de fluxo de caixa de até 24 meses, com cenários conservador / esperado / otimista (`computeForecast`).                                   |
| Não havia resposta para "quanto preciso guardar por mês"                                                        | `SavingsPlan` + aporte mensal necessário por meta (`savingsPlan`), com alerta quando a previsão não cobre o plano.                                |
| Categorias não diziam o tipo de gasto                                                                           | `nature` (fixa / variável / eventual) e `essential` nas categorias de despesa, com relatórios correspondentes.                                    |
| Roadmap deixava a previsão para depois de cartão, relatórios e notificações                                     | Roadmap reordenado: planejamento e previsão entram logo depois de contas e transações.                                                            |

---

## 19. O que a consolidação (v3) mudou

### 19.1 Reorganização pedida

| Mudança                                       | Detalhe                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Front-end e back-end em pastas separadas**  | `apps/web` → `frontend/web`; `apps/api` e `apps/worker` → `backend/apps/`; `packages/{core,domain,db,events}` → `backend/packages/`.                                                                                                                                                                                                                                         |
| **`shared/` como fronteira explícita**        | O que os dois lados usam saiu de `packages/` e virou `shared/contracts`, `shared/utils` e `shared/parsers`. O antigo `packages/domain`, que o front importava para o preview de CSV, foi dividido: os **parsers de arquivo** (sem regra financeira) desceram para `shared/parsers`; as **regras de negócio** ficaram em `backend/packages/domain`, fora do alcance do front. |
| **Arquitetura descrita camada a camada (§4)** | Camadas, regra de dependência, tabela de "onde colocar cada tipo de código", anatomia de módulo/caso de uso/feature, receita para adicionar funcionalidade e convenções de nome.                                                                                                                                                                                             |
| **A regra de dependência virou lint**         | `no-restricted-imports` por bloco, no CI: front importar back, `PrismaClient` fora do `core` ou I/O no `domain` quebram o build, não dependem de disciplina.                                                                                                                                                                                                                 |
| **Leituras ganharam lugar definido**          | `backend/packages/core/queries/` — a v2 dizia que relatórios são calculados na leitura, mas não dizia onde esse código mora.                                                                                                                                                                                                                                                 |
| **Catálogo de casos de uso (§7)**             | 136 casos de uso com ator, regra, exceções e endpoint; fluxos detalhados dos seis críticos; matriz de permissão por papel; rastreabilidade com o roadmap e com os testes.                                                                                                                                                                                                    |

### 19.2 Erros e inconsistências encontrados na v2 e corrigidos aqui

| Problema na v2                                                                                                                                                                                                                    | Correção na v3                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`importHash` com unique impedia importar duas transações legitimamente idênticas** (duas compras iguais no mesmo dia, mesmo valor, mesma descrição ficavam impossíveis de registrar)                                            | `importHash` passou a ter **índice, não unique**: serve para _detectar_ e sugerir duplicata na revisão (UC-110). A unicidade forte ficou só no `externalId`, que é o identificador do próprio banco. |
| **Rotas financeiras listadas sem o prefixo `/workspaces/:wsId`** na tabela da API, embora a regra de isolamento (§6.1) e o `WorkspaceMemberGuard` exigissem o prefixo — do jeito escrito, o guard não teria workspace para checar | Convenção declarada no topo da §10, tabela corrigida e exceções nomeadas uma a uma (`/invoices/:id`, `/attachments/:id`, `/installments/:groupId` resolvem o workspace pelo próprio registro).       |
| **`Account.initialBalanceDate` existia mas era ignorado na fórmula de saldo** — transação anterior à data do saldo inicial era contada duas vezes                                                                                 | Fórmula da §8.6 passou a filtrar `date >= initialBalanceDate`, com teste de integração dedicado.                                                                                                     |
| **`pagamentos(f)` não filtrava `status`** — um pagamento agendado (`PENDING`) marcaria a fatura como paga                                                                                                                         | `pagamentos(f)` só soma `CLEARED`. E ficou explícito que `compras(f)` **não** filtra status, porque compra pendente já pertence à fatura.                                                            |
| **As fórmulas derivadas não diziam que ignoram registros apagados**                                                                                                                                                               | `deletedAt IS NULL` declarado como implícito em toda leitura e derivado (§8.1).                                                                                                                      |
| **`planned.occurrence_confirmed` notificava sempre**, embora a §6.2 prometesse notificar só as confirmações automáticas — o usuário receberia um aviso do que acabou de fazer na tela                                             | O evento carrega `data.automatic`; o consumer de notificação só reage quando é `true`.                                                                                                               |
| **Ocorrência adiada não dizia qual data vai em `Transaction.plannedDate`** — com a data nova, a unique parcial deixaria confirmar a mesma ocorrência duas vezes                                                                   | `plannedDate` e `PlannedOverride.occurrenceDate` são sempre a **data original**; a data nova é só de exibição.                                                                                       |
| **`Workspace.ownerId` e `WorkspaceMember.role=OWNER` podiam divergir**                                                                                                                                                            | Invariante declarada em §8.3: as duas escritas acontecem na mesma transação, e não se rebaixa o último `OWNER`.                                                                                      |
| **`outbox-fallback` aparecia em `worker/src/consumers/`**, mas a §9.7 o definia como cron de 30 s                                                                                                                                 | Movido para `jobs/` na árvore do repositório.                                                                                                                                                        |
| **Roadmap com dependência invertida:** alertas de orçamento na entrega 5 dependiam das notificações, que só chegavam na 6                                                                                                         | Notificações + SSE viraram a entrega 5 e orçamentos/dashboard a 6. MVP passou de "0 a 5" para "0 a 6".                                                                                               |
| **Relatórios prometidos na §6.2 sem endpoint** (fixas × variáveis, essenciais, taxa de poupança)                                                                                                                                  | Adicionados `…/reports/by-nature` e `…/reports/savings-rate`.                                                                                                                                        |
| **`Idempotency-Key` não definia o que acontece com a mesma chave e corpo diferente**                                                                                                                                              | `409`, declarado na §10.                                                                                                                                                                             |
| **`PlannedItem.frequency=ONCE` com `interval` e `dayOfMonth` sem regra**                                                                                                                                                          | Em `ONCE` esses campos são ignorados e a ocorrência é `startDate` (§8.4 e UC-081).                                                                                                                   |
| **Catálogo de eventos usava nomes curtos** (`transaction.created`) sem dizer como eles viram os subjects hierárquicos da §9.1                                                                                                     | Nota no topo da §9.2 explicando o prefixo e de onde ele sai.                                                                                                                                         |
| **Diagrama do modelo de dados sem `SavingsPlan`**, que existia na lista de tabelas, e com relações desalinhadas                                                                                                                   | Diagrama redesenhado (§8.2), com `SavingsPlan` e as chaves de `Transaction` explícitas.                                                                                                              |
| **Árvore do `app/` do Next malformada** (três `└──` irmãos no mesmo nível)                                                                                                                                                        | Árvore corrigida na §5.                                                                                                                                                                              |
| **`worker` subia sem esperar a migration**, que quem roda é a `api`                                                                                                                                                               | `healthcheck` na `api` e `depends_on: service_healthy` no `worker` e no `web`.                                                                                                                       |

---

## 20. O que a construção mudou (revisão contra o código, etapa 10)

Este documento foi escrito antes do código. A tabela abaixo é a revisão dele
**contra o que de fato existe**, feita ao fim da etapa 10. Cada linha é um
ponto em que o construído difere do projetado — nenhuma é um item pendente. O
relato completo de cada etapa, com o raciocínio, está no
[PLANO-DE-IMPLEMENTACAO.md](./PLANO-DE-IMPLEMENTACAO.md).

| O documento dizia                                                                                                                                             | O que foi construído, e por quê                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **§6.2:** cenário conservador = "só receitas confirmadas e valores mínimos"                                                                                   | Conservador é o **pior caso**: receita só `CONFIRMED` e no mínimo, despesa **toda** e no máximo. Ao pé da letra, o conservador jogaria fora as despesas incertas e mostraria mais dinheiro sobrando que o esperado — o conserto de carro de R$ 3.000 sumiria justo no cenário que existe para mostrá-lo.                                                                                        |
| **§8.4:** `situação(f) = PAID` quando `CLOSED` e `pagamentos ≥ totalDevido`                                                                                   | `PAID` exige também que tenha havido o que pagar. `0 ≥ 0` marcaria como paga uma fatura fechada **vazia** — e o UC-071 tranca tudo que está em fatura `PAID`, deixando uma fatura zerada por estorno impossível de corrigir justamente por estar zerada.                                                                                                                                        |
| **§8.4:** `saldoAnterior(f) = max(0, totalDevido(f−1) − pagamentos(f−1))`, sem condição                                                                       | Só fatura **fechada** carrega as próprias compras. Sem essa condição, uma compra de hoje aparecia como "saldo anterior" da fatura do mês que vem — que já existe por causa das parcelas — e a mesma compra era somada em todos os meses seguintes. O que uma fatura aberta continua carregando é o que ela **herdou** e não foi pago.                                                           |
| **§6.2 e §9.6:** a previsão soma "parcelas futuras de cartão **+** faturas em aberto"                                                                         | São a mesma coisa: cada parcela resolve a própria fatura ao nascer, então já está dentro das compras de alguma fatura futura. Alimentar as duas listas contaria o carnê duas vezes. `computeForecast` mantém o parâmetro `installments` — é um contrato legítimo para quem modele parcela sem fatura — e o `core` passa vazio.                                                                  |
| **§6.2:** "saldo inicial projetado" na previsão                                                                                                               | **Sem os cartões.** O saldo de um cartão é a dívida dele, e a partir da etapa 8 ela contém todas as compras já lançadas, inclusive as parcelas de dois anos à frente. Somá-la descontaria hoje um dinheiro que só sai depois, e a fatura entraria de novo no mês do vencimento. A previsão é de **caixa**; a dívida do cartão vira caixa no dia em que a fatura vence, e é assim que ela entra. |
| **§10:** `/invoices/:id`, `/attachments/:id` e `/installments/:groupId` são rotas de nível superior, com o guard resolvendo o workspace pelo próprio registro | Todas vivem sob `/workspaces/:wsId/`. O `WorkspaceMemberGuard` só sabe checar o `:wsId` da rota; uma rota de fatura sem ele passaria sem **nenhuma** verificação de vínculo, e conhecer o id de uma fatura bastaria para ler a dívida de outra pessoa. Um mecanismo de isolamento, não dois.                                                                                                    |
| **§7.11 (UC-117):** donut por categoria no painel                                                                                                             | Barras horizontais ordenadas. O catálogo padrão tem doze categorias de despesa na raiz, e um donut só se lê à primeira vista com até seis fatias — pior ainda com valores próximos, que é o caso de um mês comum. Comprimento o olho compara com precisão, e barras escalam.                                                                                                                    |
| **§14:** "Importação de ponta a ponta com **Testcontainers**"                                                                                                 | Contra o Postgres real do compose (`fina_test`), que é o que as demais provas de integração já usam. Um segundo caminho para obter banco só daria o que divergir. O que o critério pede — a importação provada contra um banco de verdade — está feito.                                                                                                                                         |
| **§12:** `output: standalone` no Next                                                                                                                         | Ligado por `NEXT_STANDALONE=true`, que só o Dockerfile define. A cópia do modo standalone cria symlinks, e no Windows criar symlink exige privilégio: deixá-lo ligado sempre quebraria `pnpm build` na máquina de quem desenvolve e nunca vai gerar a imagem.                                                                                                                                   |
| **§5:** `UPLOAD_DIR=./data/uploads`, "volume compartilhado API/worker"                                                                                        | O caminho relativo é resolvido contra o diretório de trabalho de **cada processo**: em desenvolvimento a API roda em `backend/apps/api` e o worker em `backend/apps/worker`, e o arquivo era gravado num lugar e procurado noutro. `resolveStorageRoot` ancora na raiz do monorepo e cai de volta no CWD dentro do contêiner, onde o comportamento original é o correto.                        |
| **§7.14:** `ALLOW_REGISTRATION` era só variável de ambiente                                                                                                   | Virou a tabela `AppSetting`. Em memória, fechar o cadastro não sobrevivia ao restart e duas réplicas da API podiam discordar sobre se ele está aberto. O `.env` continua sendo o valor **inicial**.                                                                                                                                                                                             |
| **§9.7:** os crons não registravam execução                                                                                                                   | Tabela `JobRun`, com contagem de falhas seguidas, para o painel do UC-132. Um cron que parou de rodar é a falha mais silenciosa do sistema: nada quebra, e o problema só aparece quando falta o dado.                                                                                                                                                                                           |
| **§4.6:** `withTransaction` abria uma transação por chamada                                                                                                   | Ele **entra** na transação já aberta, quando há uma. Sem isso, o commit de uma importação de cinquenta linhas abriria cinquenta transações, e uma falha na trigésima deixaria 29 lançamentos gravados sem forma de saber quais. A alternativa seria duplicar cada caso de uso numa versão "…InTx", e a cópia é onde as regras se perdem.                                                        |
| **§9.2:** o catálogo não previa destinatário explícito na notificação                                                                                         | `NotificationPlan.userId`. Quem publica `import.ready_for_review` é o worker, então o `userId` do envelope é o do sistema — sem um destinatário explícito, o aviso de "extrato pronto" iria para ninguém.                                                                                                                                                                                       |

### Três coisas que o documento não previa e o código precisou resolver

**Um erro dentro da transação aborta a transação inteira.** No Postgres, depois
de qualquer erro todo comando até o fim do bloco falha com `25P02`. O `catch` da
violação de unique no commit da importação parecia resolver e não resolvia: a
linha seguinte estourava de qualquer jeito, com uma mensagem sem relação com a
causa. A correção é um `SAVEPOINT` por linha.

**Com o SSE aberto, a rede nunca fica ociosa.** Todo roteiro de verificação que
esperava `networkidle` passou a estourar o timeout a partir da etapa 6. Não é
defeito — é o preço correto de uma conexão que fica de pé de propósito —, mas
mudou como a aplicação é verificada no browser.

**`subscribeCore` vazava.** Cada assinatura era empurrada num array e nunca
removida: cada aba aberta somava uma entrada que só `close()` limparia, o que
nunca acontece num processo que fica de pé.

---

## 21. O que o redesenho da interface mudou

Esta seção é histórica: o visual que ela descreve saiu na seção 25, e o que vale
hoje está na §11.1. Ela registra o
que ele **consertou**, porque em quase todos os casos o problema não era de
gosto: era a tela dizendo algo diferente do que o dado dizia, ou impedindo uma
ação que ela mesma oferecia.

### Defeitos encontrados olhando as telas renderizadas

| Onde                 | O que estava errado                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Painel               | A faixa de entradas × saídas repartia a largura pela **soma** das duas (26% de vermelho) enquanto a frase abaixo dela dizia "você gastou 36% do que entrou". As duas contas estavam certas para perguntas diferentes. Agora o trilho é a receita e o preenchimento é a despesa.                                                                                                                          |
| Orçamentos           | A tela afirmava "R$ 0,00 gastos" para toda categoria **sem limite**. `listBudgets` percorre a tabela `Budget`, então categoria sem orçamento não vem na resposta — Lazer aparecia zerado num mês com R$ 99,90 nele. Onde não há dado, a tela agora não afirma número.                                                                                                                                    |
| Relatórios           | "Maiores despesas do período" imprimia a data de negócio crua: `2026-09-10` no meio de uma lista em português.                                                                                                                                                                                                                                                                                           |
| Painel lateral       | O foco ao abrir ia para o **×** do cabeçalho, não para o primeiro campo: quem abria o formulário com `N` e apertava Enter fechava o painel.                                                                                                                                                                                                                                                              |
| Atalho `N` / lateral | `?novo=1` não era lido por ninguém. O atalho vindo de outra tela levava para a lista e parava; o botão da barra lateral herdaria o mesmo silêncio.                                                                                                                                                                                                                                                       |
| Celular (390px)      | A busca dos lançamentos era espremida a trinta pixels pelo `flex-1` e o rótulo "Buscar" saía por cima do "De". Na tabela, sobravam 68px para a descrição e todo lançamento virava "Stre…". A tabela dos próximos meses pedia 544px e os valores ficavam fora da vista.                                                                                                                                   |
| Cabeçalho de tabela  | A classe utilitária `.overline` do Tailwind (`text-decoration-line`) venceu a classe de mesmo nome da camada base, e cada cabeçalho saiu com um risco em cima. Renomeada para `.eyebrow`.                                                                                                                                                                                                                |
| Tela do espaço       | **Órfã.** Nenhum link em lugar nenhum apontava para `/w/{id}/workspace`, e com ela ficavam inalcançáveis renomear o espaço, ver e mudar membros, convidar e apagar — só digitando o endereço na barra. Não foi regressão do redesenho: já nascera assim. Resolvida com "Configurações do espaço" no menu do seletor, que é o único ponto presente no desktop (topo da lateral) e no celular (cabeçalho). |
| Membros do espaço    | O cartão dizia "0 pessoas com acesso." **enquanto a lista carregava**, num espaço que tem gente. Mesma falha dos orçamentos, noutra tela: `members.data?.length ?? 0` trata "ainda não chegou" como "não existe". Agora o estado de carregamento tem frase própria e esqueleto.                                                                                                                          |

### Duas correções no back que apareceram no caminho

**A API caía ao gravar a resposta de um `204`.** `IdempotencyKey.responseBody` é
uma coluna `Json` obrigatória, e um POST sem corpo (marcar notificações como
lidas) chegava em `saveIdempotentResponse` com `undefined` — que para o Prisma
significa "campo não informado", não "nulo". A validação falhava, e como a
gravação era uma **promessa solta** (`void saveIdempotentResponse(...)`), a
rejeição não tratada derrubava o processo inteiro da API. Uma requisição que já
tinha dado certo e já tinha sido respondida ao cliente matava o servidor.
Corrigido nos dois pontos: `Prisma.JsonNull` no lugar de `undefined`, e um
`.catch` que registra e segue — perder a escrituração custa, no pior caso, um
retry executado de novo.

**A porta da API não era publicada pelo compose.** O `web` a alcança pela rede
interna, então a aplicação funcionava; mas `http://localhost:3001/api/docs` não
abria, e nenhuma chamada direta do host funcionava.

### Decisões de desenho que valem registro

- **Sem donut, sem gráfico novo.** O painel ganhou hierarquia, não decoração: os
  quatro números do mês num bloco de abertura, com o patrimônio maior que os
  outros três. Nenhum dado saiu da tela; mudou a ordem de leitura.
- **Os onze destinos viraram três grupos.** Uma lista de onze linhas iguais
  obriga a ler todos os rótulos para achar um; três grupos de três ou quatro
  reduzem a busca a escolher um grupo.
- **Filtros recolhidos, recorte em etiquetas.** Nove controles sempre abertos
  empurravam a lista para 520px abaixo do topo, e um filtro aplicado era
  invisível — um `<select>` mostrando "Alimentação" não se distingue de um
  mostrando "Todas" sem lê-lo. Cada filtro ativo virou uma etiqueta com o seu
  próprio ×.
- **Orçamentos deixou de ser doze cartões.** Eram 1.400px de rolagem para
  comparar limites que a tela existe para comparar lado a lado.

---

## 22. Etapa 11 — do extrato do futuro à ferramenta de decisão

As dez etapas do plano entregaram o que ele prometia: registrar, planejar,
prever, avisar. Esta etapa não estava no plano. Ela nasceu de uma pergunta —
"o que poderia melhorar?" — e do exercício de responder olhando o código em
vez de olhar a lista de funcionalidades.

O diagnóstico, em uma frase: **a previsão responde "o que acontece se nada
mudar", e nenhuma decisão financeira tem essa forma.** As decisões têm a forma
"e se eu fizer isto?", e para essa pergunta não havia tela. O resto das
entregas sai do mesmo raciocínio — a aplicação sabia muita coisa que nunca
dizia.

### O que entrou

| #   | Entrega                 | A pergunta que passa a ter resposta                                      |
| --- | ----------------------- | ------------------------------------------------------------------------ |
| 1   | Detecção de recorrência | "O que se repete nos meus lançamentos e ainda não está no planejamento?" |
| 2   | Regras aprendidas       | "Que regra de categorização o meu próprio histórico já contém?"          |
| 3   | Simulador "e se"        | "Se eu parcelar isto em 12×, como ficam os próximos meses?"              |
| 4   | O que mudou             | "Por que este mês foi pior que o anterior?"                              |
| 5   | Fecho do mês            | "O que falta conferir antes de fechar o mês?"                            |
| 6   | Instalável (PWA)        | — (não é pergunta: é o app deixar de ser uma aba de navegador)           |
| 7   | Mediana na estimativa   | "Quanto esperar de um gasto variável, sem o mês atípico contaminar?"     |

Casos de uso novos: **UC-137** (simulação), **UC-138** (variação),
**UC-139** (fecho do mês) e **UC-140** (sugestões).

### As decisões que organizam a etapa

**A sugestão propõe; quem cria é o caminho de sempre.** Não existe
`POST /suggestions/:id/accept`. Aprovar uma recorrência é um `POST
/planned-items` com o formulário preenchido, e aprovar uma regra é um `POST
/rules`. Um atalho que criasse o objeto por dentro teria validação, auditoria
e modo de falhar próprios, paralelos aos do caminho normal — e o caminho de
baixo uso é sempre o que fica para trás.

**A hipótese da simulação não é gravada.** O endpoint é `POST` e não escreve
nada, o que contraria o hábito e é deliberado: o que justifica o verbo é o
tamanho do corpo, não a escrita. A alternativa — gravar um `PlannedItem` "de
teste" — deixaria resíduo que passaria a contar na previsão de verdade, nos
alertas e no plano de poupança, aparecendo como um aviso de saldo negativo que
ninguém saberia explicar.

**O "não" é gravado.** `SuggestionDismissal` existe porque sugestão calculada
na leitura, sem memória da recusa, reaparece a cada visita — e a terceira vez
que o sistema propõe o que já foi recusado ensina a pessoa a ignorar a tela
inteira. A chave é o **assunto** (a descrição normalizada, o padrão), não um
id de sugestão: a sugestão é recalculada amanhã a partir de transações novas e
precisa continuar recusada.

**Os números mostrados são fatos medidos, nunca confiança.** O detector tem um
`score`, e ele serve só para ordenar a lista — não aparece na tela. "6
cobranças, todo dia 12, R$ 39,90" é verificável num olhar; "92% de chance de
ser assinatura" é um número que ninguém pode conferir e que convida a aprovar
sem ler.

**A mediana virou o padrão da estimativa, inclusive para os itens que já
existiam.** `estimateVariable` usava a média, e a média é contaminada pelo mês
atípico: seis meses de mercado a R$ 800 mais um mês de R$ 3.000 dão R$ 1.114, e
a previsão passa a reservar meio ano de um dinheiro que não vai ser gasto — a
estimativa fica _menos_ confiável quanto mais incomum foi o mês, que é o oposto
do que se espera. A média continua disponível por item (`estimateMode`), porque
para o gasto que oscila de verdade — luz no verão e no inverno — o mês alto não
é acidente, é metade do ano. A migration aplica `MEDIAN` às linhas existentes:
a média nunca foi uma escolha de ninguém, era um detalhe de implementação.

**O service worker nunca serve dado financeiro do cache.** `/api/*` é
network-only, sem exceção e sem fallback. Um saldo velho exibido como atual é
pior que um erro de rede: o erro a pessoa vê e entende; o número velho ela usa
para decidir. O cache guarda só o que não envelhece — os estáticos do Next, que
têm hash no nome — e uma casca offline que não mostra número nenhum.

### Defeitos encontrados olhando as telas renderizadas

Pela terceira etapa seguida, olhar a tela achou o que os testes não pegam.

| Onde                  | O que estava errado                                                                                                                                                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fecho do mês          | O valor de cada passo saía **sem o `R$`** ("2.529,00 previstos e não confirmados"), porque a frase era montada no `core`, que não conhece a moeda do espaço. O contrato passou a mandar centavos (`amountCents`) e quem formata é o front. Junto disso, as frases repetiam as mesmas palavras duas vezes na linha. |
| Sugestões             | "13 cobranças **em mensal** — todo mês, por volta do dia 12": redundante e fora da gramática. E "**toda** domingo", porque a frase montava um artigo fixo que acerta os dias úteis e erra sábado e domingo — justo o fim de semana, quando há mais compra recorrente.                                              |
| Sugestões (regras)    | "**Casa** 52 lançamentos do seu histórico" era o verbo _casar_, e no começo da frase foi lido como o substantivo _casa_.                                                                                                                                                                                           |
| Sugestões (previstos) | A seção "Previstos que **pararam** de acontecer" listava itens que **nunca** aconteceram. Nunca ter começado não é ter parado: um previsto cadastrado na semana passada aparecia acusado. `findStalePlanned` passou a exigir ao menos uma realização anterior.                                                     |

### Limitações conhecidas, e por que elas ficam

**O previsto parado depende de a ocorrência ter sido confirmada.** Quem paga o
aluguel mas registra como lançamento solto, em vez de confirmar a ocorrência
prevista, não "realiza" o previsto aos olhos do sistema. A exigência de uma
realização anterior (acima) remove o caso mais ruidoso, mas quem nunca usa a
confirmação continua sem essa sugestão. Desde o UC-142 dá para vincular o
lançamento solto à ocorrência, e o vínculo vale como realização. É consistente com o modelo do
planejamento (§7.9) e mudar isso seria mudar o significado de "realizado" em
toda a etapa 4.

**A chave da recorrência quebra quando o nome ganha uma palavra.** "SPOTIFY BR"
virando "SPOTIFY DUO BR" começa um grupo novo, e a sugestão espera três
cobranças com o nome novo. Afrouxar a chave para cobrir isso juntaria "mercado
livre" com "mercado pão de açúcar" — e sugestão falsa cria previsto que reserva
dinheiro para despesa que não vem, um erro pior que o atraso.

### Testes

| Nível      | O que entrou                                                                                                                                                                                                                                                     |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit       | `detectRecurring` (cadência, valor estável × variável, mudança de preço, e o que ele deve **recusar**), `findStalePlanned`, `suggestRules`, `computeVariations`, `averageSlices`, `simulate`, `projectGoalReach`, `estimateVariable` nos dois modos              |
| Integração | A **ligação** com o banco: recorrência que já virou previsto não é sugerida de novo (senão aprovar duas vezes dobra a despesa na previsão), o "não" sobrevive à releitura, transferência não vira sugestão, a recusa de um espaço não vaza para outro, auditoria |

A suíte do domínio fechou a etapa com 314 asserções passando, e a de
integração ganhou 10 casos nomeados por UC, como manda a §14.

---

## 23. Etapa 12 — repaginação, importação e caixa × patrimônio

O plano, a auditoria e as decisões desta etapa estão em
[`PLANO-UX.md`](./PLANO-UX.md). O que mudou na arquitetura, em resumo:

- **Caixa × patrimônio:** os totais de contas passaram a separar o dinheiro em
  conta (`cashCents`, `projectedCashCents`, sem cartões) do patrimônio, que
  desconta a dívida inteira do cartão. A previsão é de caixa; o Início mostra
  os dois com nome, em vez de dois números que pareciam se contradizer.
- **Pagamento antecipado libera limite:** o que foi pago numa fatura aberta
  abate o uso do cartão.
- **`shared/parsers`** ganhou o leitor de notificação de banco
  (`parseNotification`) e os modelos de extrato por banco
  (`detectBankFormat`, `guessMapping`), além de achar a linha de cabeçalho do
  CSV e de aceitar sinal invertido e linhas a pular.
- **Rede de casa:** o cookie só é `Secure` quando a requisição chegou por
  HTTPS (`COOKIE_SECURE=auto`), a API confia em um salto de proxy para o IP do
  limite de tentativas, as portas do Compose ficam em `127.0.0.1` e a subida
  recusa o `JWT_SECRET` de exemplo em produção.

---

## 24. Livre até o fim do mês (UC-141)

Responde "quanto posso gastar até o fim do mês". O valor e cada parcela dele
vêm prontos em `freeUntilMonthEnd`, dentro de `GET .../reports/summary`. É a
primeira frase do Início, e cada parcela abre no lugar.

A única conta que o front faz com ele é a prévia do UC-144: quanto fica livre se
este gasto for salvo (`free-effect.ts`). Ela some ao salvar, quando o número volta
a vir da API.

O que explica o atraso vem à parte, em `GET .../planned-occurrences/overdue`
(UC-143), porque só interessa quando `overdueOutflowCents` é maior que zero. As
três saídas da pergunta "já pagou?" são confirmar (UC-082), vincular o que já foi
lançado (UC-142) e "não vai acontecer" (UC-085).

```
livre = saldo efetivado de CHECKING e CASH
      − saídas PENDING até o fim do mês
      − previstos não confirmados até o fim do mês
      − dívida atual do cartão
      − o que falta guardar no mês
```

### O que entra em cada parcela

| Campo                   | Regra                                                                                                                                                                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `balanceCents`          | Só `CLEARED`. Poupança e investimento ficam fora.                                                                                                                                                                                  |
| `pendingOutflowCents`   | Despesas e transferências pendentes que saem dessas contas, inclusive atrasadas.                                                                                                                                                   |
| `plannedOutflowCents`   | Ocorrências pendentes na conta corrente, na carteira ou no cartão. O atraso não tem limite de idade.                                                                                                                               |
| `cardDebtCents`         | Tudo até a fatura em que uma compra de hoje cairia, menos os pagamentos, mesmo vencendo no mês que vem. Das faturas seguintes entram só compras com data até hoje e compras avulsas até o fim do mês. Parcelas futuras ficam fora. |
| `savingsRemainingCents` | O valor do plano menos o que saiu no mês para poupança, investimento ou meta. O que voltou da poupança volta a faltar.                                                                                                             |

Fora da soma, para a tela poder explicar o número:

- `overdueOutflowCents`: quanto das saídas pendentes e previstas já venceu.
- `expectedIncomeCents`: entradas pendentes e previstas até o fim do mês.
- `unestimatedOutflowCount` e `unestimatedIncomeCount`: previstos variáveis sem
  histórico nem valor padrão. Eles ficam fora da conta, porque valer zero seria
  afirmar um valor que ninguém estimou.
- `details`: de que é feita cada parcela. As contas com o saldo de cada uma, as
  saídas e as entradas com nome, data e valor, a dívida por cartão e o que o
  plano pede no mês. A soma de cada lista é a parcela correspondente, e os testes
  conferem isso em toda leitura. Previsto sem estimativa aparece com `amountCents`
  nulo, e nunca zero.

### Por que nada conta duas vezes

| Situação                               | Onde conta                                                                                           |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Previsto confirmado                    | No lançamento que ele gerou. A ocorrência vira `REALIZED` e sai dos previstos.                       |
| Previsto no cartão                     | Nos previstos até ser confirmado; depois, na fatura.                                                 |
| Compra pendente no cartão              | Só na fatura, que não filtra status (§8.4).                                                          |
| Pagamento de fatura                    | Efetivado, saiu do saldo e abateu a dívida. Agendado, é ignorado, porque a dívida já foi descontada. |
| Transferência comum para o cartão      | É pagamento, mesmo sem `paysInvoiceId`.                                                              |
| Corrente ↔ carteira                    | Não conta.                                                                                           |
| Aporte previsto em meta                | Nos previstos, e abate o que falta guardar. É o mesmo dinheiro.                                      |
| Transferência pendente para a poupança | Nas pendentes, e abate o que falta guardar no mês da data dela. Efetivar não muda o livre.           |
| Conta paga e lançada sem confirmar     | Duas vezes, até ser vinculada (UC-142). Depois, só no lançamento.                                    |

### Decisões

- **O mês é o financeiro que contém hoje** (`monthStartDay`), e não o `month`
  pedido ao painel. A pergunta é sobre agora.
- **"Já guardado" é dinheiro que saiu da conta.** O plano não registra isso. Um
  aporte anotado na meta sem lançamento não conta: o valor continua na conta e
  apareceria como livre.
- **Plano em porcentagem incide sobre o que já entrou.** Com a renda prevista,
  cadastrar um salário futuro diminuiria o que está livre hoje.
- **`includeInTotal` desmarcado fica fora dos dois lados:** nem o saldo nem as
  contas a pagar daquela conta entram.
- **Previsto em faixa usa o valor esperado**, o mesmo da grade, e a certeza não
  filtra: despesa incerta também desconta.

### Limitações conhecidas

- **Conta paga com lançamento solto conta duas vezes até alguém dizer que são a
  mesma coisa.** O sistema não decide sozinho: ele lista o atraso com os
  lançamentos parecidos (UC-143) e a pessoa vincula (UC-142), no Início ou na
  grade do planejamento.
- **Aporte previsto cumprido por transferência não se vincula.** O previsto é
  despesa e a transferência não é, então o vínculo é recusado. Quem guarda por
  transferência deve marcar o previsto como "não vai acontecer".
- **Transferência agendada de um mês passado desconta e não cumpre o plano
  deste.** São dois dinheiros: o que faltou guardar lá e o que o plano pede
  agora. Mudar a data dela para este mês faz contar uma vez.
- **Saldo inicial negativo de um cartão não entra na dívida**, como na tela de
  Cartões: ele não pertence a fatura nenhuma.

---

## 25. Calma: o visual recomeçado

A interface da etapa 12 parecia banco digital, e o Fina não guarda dinheiro. O
visual recomeçou em cima de uma pergunta só, "quanto posso gastar até o fim do
mês", escolhido entre três protótipos. O visual desta etapa foi trocado pelo da §26;
aqui fica o que mudou de comportamento, e continua valendo.

- **O Início deixou de ser painel.** Ele responde à pergunta, abre a conta, trata o
  que atrasou ("Já pagou?") e lista o que vem e o que já foi. Saldo por conta,
  patrimônio e maiores gastos continuam em Contas e Relatórios.
- **Atraso se resolve no Início,** com três saídas: confirmar, "já lancei" e "não
  vai acontecer". Cada uma pode ser desfeita ali mesmo.
- **Mês negativo** diz quanto falta, o que vence antes do próximo dinheiro e onde
  adiar. Não fica vermelho.
- **A grade de previstos** abre o painel da célula na própria linha. No celular
  ela é uma lista de um mês, e não uma grade espremida.
- **Cartões** diz "Limite livre", e que limite é crédito: o livre do Início é outra
  coisa.
- **Fora de um espaço** (avisos, configurações) o menu aponta para o último
  aberto. Antes essas telas eram um beco.

### Limitações conhecidas

- A prévia do UC-144 usa os números já carregados: outra pessoa lançando no mesmo
  instante só aparece depois de salvar.
- `parseSentence` lê um lançamento por frase. Resgate da poupança com plano ativo
  não mostra quanto fica livre: depende do que já foi guardado além do plano, que o
  resumo não traz. A tela diz isso em vez de chutar.
- Se neste mês voltou da poupança mais do que foi guardado, a prévia de "guardei"
  pode mostrar mais livre do que a API devolve ao salvar.

---

## 26. Grafite: o rio do mês

A Calma acertou a pergunta e errou a forma: virou uma página de texto, e as telas
secundárias ficaram quase iguais. O desenho novo saiu da junção de dois protótipos e
está em [DESIGN.md](../DESIGN.md). Nenhum cálculo, rota da API ou permissão mudou.

- **O Início mostra a conta como um rio.** O que sai se desprende no dia em que sai, e
  o que chega ao fim é o livre.
- **A navegação ficou sempre à vista,** e inclui Lançar. Ele tomou o lugar da
  linha "Escreva o que gastou ou recebeu", que ficava no pé de toda tela.
- **Uma pergunta de atraso por vez.** As outras esperam em fila, e continuam com
  confirmar, "já lancei", "não vai acontecer" e desfazer.
- **O saldo de cada conta saiu do Início.** Ficou a soma, que leva a Contas.
- **O Início pede mais dados à API:** o histórico de saldo de cada conta do cálculo e a
  maior entrada do mês. Se o histórico falha, o livre aparece mesmo assim.
- **O Planejamento tem uma lista só.** A grade separa o que entra do que sai, e tocar no
  nome abre o cadastro: editar, pausar e apagar. No celular, o que não vence no mês
  aparece em "Fora deste mês"; os pausados ficam embaixo, nos dois.
- **O Extrato soma cada dia**, menos o que a página corta ao meio, que seria uma soma
  pela metade. Ele deixou de ser virtualizado: são no máximo 50 linhas por página, e a
  busca do navegador não achava as que estavam fora da tela.
- **Defeito antigo corrigido:** com "movimento reduzido" no sistema, a regra que
  encurtava as transições acabava criando uma em cada elemento, e toda mudança de
  largura mostrava um quadro com a medida antiga.
