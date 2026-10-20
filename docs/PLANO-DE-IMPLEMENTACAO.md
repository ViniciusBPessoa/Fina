# Fina — Plano de implementação

> As **10 etapas** que levam o projeto de pasta vazia até a aplicação concluída. Cada etapa é pedida separadamente e entregue por inteiro antes da seguinte. A aplicação só está completa ao fim da etapa 10.
>
> Referência de escopo: [ARQUITETURA.md](./ARQUITETURA.md) — §7 tem os casos de uso, §15 tem esta mesma sequência em resumo.

## Regras do jogo

1. **Uma etapa por vez.** Nenhuma etapa começa antes da anterior estar fechada.
2. **Toda etapa termina com o sistema de pé.** `pnpm dev` sobe os três processos, `pnpm lint`, `pnpm typecheck`, `pnpm test` e `pnpm build` passam. Se algo quebrar, é bug da etapa corrente, não dívida para a seguinte.
3. **Nada de código morto antecipado.** Só se escreve o que a etapa entrega. Onde uma etapa depende de algo que ainda não existe, isso está declarado em _Pendências assumidas_ — e a etapa dona daquilo é nomeada.
4. **A regra de fronteira (§4.3) vale desde a etapa 1.** Front não importa back, `PrismaClient` só dentro de `core`, `domain` sem I/O. O lint quebra o build.
5. **Todo caso de uso crítico entregue ganha um teste nomeado com o ID** (`UC-069 pagamento parcial carrega saldo`).
6. **Documento e código andam juntos.** Divergiu, corrige o doc na mesma etapa.

### Decisão tomada sobre o banco

O `schema.prisma` entra **completo na etapa 1**, com todas as tabelas da §8 e uma migration inicial única. O modelo já está fechado no documento; fatiá-lo em 10 migrations criaria conflito e retrabalho sem ganho. As etapas seguintes só criam migration se descobrirem um ajuste real. **Aplicado na etapa 1:** migration `init` única, com as 31 tabelas mais o SQL que o Prisma não declara (4 uniques parciais e 17 CHECKs).

## Mapa das 10 etapas

| #   | Etapa                               | O que a aplicação passa a fazer                                                     | Casos de uso                                     |
| --- | ----------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------ |
| 1   | Fundação                            | Nada de negócio: sobe, responde `/health` e um evento atravessa api → NATS → worker | —                                                |
| 2   | Identidade + Workspaces             | Criar conta, entrar, convidar alguém, trocar de espaço                              | UC-001 a UC-029                                  |
| 3   | Contas + Transações                 | Registrar o que entrou e saiu, ver saldo                                            | UC-030 a UC-043, UC-046 a UC-055, UC-058, UC-059 |
| 4   | Planejamento                        | Dizer o que **vai** entrar e sair, e confirmar mês a mês                            | UC-074 a UC-088                                  |
| 5   | Previsão + Poupança + Metas         | Ver os próximos 24 meses e quanto precisa guardar                                   | UC-089 a UC-095, UC-100 a UC-105                 |
| 6   | Notificações + SSE                  | Ser avisado, e a tela se atualizar sozinha                                          | UC-123 a UC-127                                  |
| 7   | Orçamentos + Dashboard + Relatórios | Limites por categoria e a visão consolidada                                         | UC-096 a UC-099, UC-117 a UC-122                 |
| 8   | Cartão                              | Faturas, parcelamento, estorno e pagamento parcial                                  | UC-060 a UC-073                                  |
| 9   | Importação                          | Trazer o extrato do banco em vez de digitar                                         | UC-106 a UC-116, UC-044, UC-045                  |
| 10  | Anexos, operação e fechamento       | Comprovantes, backup, admin, `--profile full`, polimento                            | UC-056, UC-057, UC-128 a UC-136                  |

**Etapas 1 a 7 = MVP utilizável.** 8, 9 e 10 completam a aplicação.

### Acompanhamento

- [x] 1 · Fundação — **concluída**
- [x] 2 · Identidade + Workspaces — **concluída**
- [x] 3 · Contas + Transações — **concluída**
- [x] 4 · Planejamento — **concluída**
- [x] 5 · Previsão + Poupança + Metas — **concluída**
- [x] 6 · Notificações + SSE — **concluída**
- [x] 7 · Orçamentos + Dashboard + Relatórios — **concluída**
- [x] 8 · Cartão — **concluída**
- [x] 9 · Importação — **concluída**
- [x] 10 · Anexos, operação e fechamento — **concluída**

---

## Etapa 1 · Fundação

**Objetivo:** o esqueleto das três camadas de pé, com um evento atravessando o sistema de ponta a ponta. Nenhuma funcionalidade de negócio.

**Depende de:** nada. Pré-requisitos na máquina: Node 24, pnpm, Docker.

### Entregáveis

**Raiz e tooling**

- `pnpm-workspace.yaml` com `frontend/*`, `backend/apps/*`, `backend/packages/*`, `shared/*`, `tooling/*`
- `turbo.json`, `package.json` raiz com os scripts (`dev`, `build`, `lint`, `typecheck`, `test`, `db:migrate`, `db:seed`)
- `tooling/tsconfig` e `tooling/eslint-config` — este último já com a regra de fronteira da §4.3 (`no-restricted-imports` por bloco)
- Prettier + Husky + lint-staged
- `.env.example` e `.gitignore` (`data/`, `.env`)

**shared/**

- `@fina/contracts`: enums do domínio (`TransactionType`, `AccountType`, `PlannedCertainty`, …), envelope de erro, schema de paginação
- `@fina/utils`: `money.ts` (centavos, formatação pt-BR), `dates.ts` (mês financeiro, clamp de dia 31)
- `@fina/parsers`: pacote criado com a assinatura das funções e teste marcando o comportamento esperado (implementação real na etapa 9)

**backend/**

- `@fina/db`: **`schema.prisma` completo** (todas as tabelas da §8), migration inicial, `seed.ts` com as ~30 categorias padrão, client exportado
- `@fina/events`: envelope, tabela de subjects, `publish`/`subscribe` tipados, subject `fina.sys.ping`
- `@fina/domain`: pacote criado, com `money`/`dates` já usados e um teste de exemplo rodando
- `@fina/core`: `Ctx`, `audit()`, `outbox()` e o helper de `$transaction` que todo caso de uso vai usar
- `@fina/api`: bootstrap Nest, prefixo `/api/v1`, `GET /health`, `RequestIdInterceptor`, pino, `HttpExceptionFilter`, `ZodValidationPipe`, `OutboxRelay` (500 ms, `FOR UPDATE SKIP LOCKED`), Swagger em `/api/docs`, rota de ping que grava no `Outbox`
- `@fina/worker`: Nest híbrido, `GET /health` em `:3002`, consumer durável do ping com `ProcessedEvent`, helper de `pg_advisory_lock`

**frontend/**

- `@fina/web`: Next 15 App Router, Tailwind, shadcn/ui inicializado, tema claro/escuro, `next.config.ts` com o rewrite `/api/*`, `lib/api-client.ts`, `providers/` (QueryClient, tema), layout base com sidebar e bottom-nav vazios, `middleware.ts`

**Infra**

- `docker-compose.yml` com `db`, `nats`, `mailpit` (os três serviços de aplicação entram na etapa 10)
- GitHub Actions: install → lint → typecheck → test → build

### Critério de aceite

- [x] `docker compose up -d db nats mailpit` + `pnpm install` + `pnpm db:migrate && pnpm db:seed` + `pnpm dev` sobem sem erro
- [x] `GET http://localhost:3000/api/v1/health` responde **pelo proxy** (porta 3001 não é acessada pelo browser)
- [x] `GET http://localhost:3002/health` responde no worker
- [x] Chamar a rota de ping grava uma linha em `Outbox`, o relay publica, o worker consome e loga o **mesmo `eventId`**; chamar de novo com o mesmo evento não reprocessa (`ProcessedEvent`)
- [x] Um `import` de `backend/**` dentro de `frontend/**` faz `pnpm lint` **falhar** — verificado na prática e revertido
- [x] `pnpm build` gera os três `dist`

### Fora do escopo

Login, telas de negócio, qualquer entidade financeira em uso. Dockerfiles dos serviços (etapa 10).

### Resultado (concluída)

Tudo verde: `pnpm lint` (17 tarefas), `pnpm typecheck` (17), `pnpm test` (96 testes passando + 11 `todo` que são a especificação dos parsers da etapa 9), `pnpm build` (10 pacotes). Banco com 32 tabelas, 17 CHECKs e 4 uniques parciais. Caminho ponta a ponta verificado: `POST /api/v1/system/ping` pelo proxy → `Outbox` → relay → JetStream → consumer durável → `ProcessedEvent`, com o **mesmo `eventId` e `requestId`** aparecendo no log do worker. As três fronteiras da §4.3 foram testadas quebrando o lint de propósito e revertendo.

**Quatro decisões que a implementação forçou, e que valem para as próximas etapas:**

| O que apareceu                                                                                                                                                       | Decisão                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O `tsx` compila com esbuild, que **não emite `emitDecoratorMetadata`** — sem ela o Nest não resolve injeção por construtor e todo serviço injetado chega `undefined` | A API e o worker rodam com `nest start --watch` (tsc). Não é preferência de ferramenta, é requisito do Nest.                                                                                  |
| O Nest executa os `onModuleInit` de um módulo **em paralelo**, então um consumer podia assinar antes de o NATS conectar                                              | `EventBus.connect()` virou idempotente e reentrante, e quem usa o barramento espera por ele; consumers assinam em `onApplicationBootstrap`. Ordem de registro de provider deixou de importar. |
| `include`, `rootDir` e `outDir` num `tsconfig` estendido resolvem relativo ao arquivo **base**, não a quem estende                                                   | Os configs de `tooling/tsconfig` não carregam caminho; cada pacote declara os seus.                                                                                                           |
| Coluna `Json?` no Prisma exige `Prisma.DbNull`, não `null`                                                                                                           | `jsonOrDbNull()` em `core/audit.ts`. A distinção é real: criação não tem `before`; campo apagado tem `after: null`.                                                                           |

**Auditoria antes de fechar.** A primeira declaração de "concluída" foi cedo demais: uma conferência item a item contra a lista de entregáveis encontrou quatro coisas dadas como prontas que não estavam, todas corrigidas antes de fechar de verdade.

| Furo                           | O que estava errado                                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **pino não estava ligado**     | Estava no `package.json` mas não era importado em lugar nenhum; os dois serviços usavam o logger padrão do Nest, sem JSON e sem `requestId`.                                         |
| **husky sem hook**             | Instalado e com `lint-staged` configurado, mas nenhum arquivo em `.husky/` — nada disparava. Agora há `pre-commit` e `pre-push`.                                                     |
| **shadcn/ui não inicializado** | Os componentes tinham sido escritos à mão, sem `components.json`; `npx shadcn add` não funcionaria.                                                                                  |
| **sem a casca de navegação**   | O layout tinha só um cabeçalho. `AppShell` com sidebar (desktop) e bottom-nav (celular) entrou nesta etapa, vazia, porque é a decisão de layout que define onde cada tela vai caber. |

Lição para as etapas seguintes: **declarar pronto é conferir a lista, não lembrar dela.** O critério de aceite existe para ser percorrido um a um.

O documento de arquitetura foi corrigido em três pontos que a implementação contradizia: o healthcheck do compose apontava para `/health` em vez de `/api/v1/health`, e a regra de fronteira foi implementada com `no-restricted-imports` por bloco em vez do `eslint-plugin-boundaries` — a checagem é pelo especificador do import, que é exata porque todo cruzamento entre pacotes acontece por nome.

---

## Etapa 2 · Identidade + Workspaces

**Objetivo:** o sistema passa a ter gente dentro. Criar conta, entrar, sair, convidar, trocar de espaço — com o isolamento por workspace funcionando de verdade.

**Depende de:** etapa 1. **Casos de uso:** UC-001 a UC-029.

### Entregáveis

**shared/** — schemas de registro, login, reset, perfil, workspace, convite e membro.

**backend/**

- `core`: `registerUser` (cria usuário + workspace pessoal + categorias na mesma transação), `login`, `rotateRefresh`, `revokeSessionFamily`, `requestPasswordReset`, `resetPassword`, `updateProfile`, `changePassword`, `createWorkspace`, `updateWorkspace`, `softDeleteWorkspace`, `inviteMember`, `acceptInvitation`, `changeMemberRole`, `removeMember`, `leaveWorkspace`, `exportWorkspace`
- `api`: módulos `auth`, `users`, `workspaces`, `invitations`, `export`; `JwtAuthGuard`, `WorkspaceMemberGuard` com `@RequireRole` e cache de 30 s; `IdempotencyInterceptor`; Throttler (5/min no login por IP **e** por e-mail, 600/min autenticado); argon2id; cookies com os `Path` da §10.2
- `events`: `user.registered`, `user.password_reset_requested`, `workspace.invitation_created` publicados (consumo na etapa 6)
- `worker`: cron `cleanup` na parte de sessões expiradas e purga de workspace soft-deleted > 30 dias

**frontend/**

- `(auth)`: login, registro, esqueci a senha, redefinir senha, `invite/[token]`
- `(app)/w/[wsId]` com layout autenticado e seletor de workspace no header
- `(app)/configuracoes`: perfil, senha, sessões
- `(app)/w/[wsId]/workspace`: membros, convites, exportar
- `api-client` com o fluxo 401 → refresh → `/login`; `middleware.ts` ativo

### Critério de aceite

- [x] Primeiro usuário registrado vira `ADMIN`; o segundo, `USER` (UC-002)
- [x] `ALLOW_REGISTRATION=false` bloqueia registro **mas não bloqueia aceite de convite** (UC-022)
- [x] Refresh reutilizado derruba a `familyId` inteira (UC-005) — teste de integração
- [x] Usuário A recebe **404** ao acessar `/workspaces/<id-do-B>/...` (UC-028) — teste de integração
- [x] `VIEWER` recebe 403 em escrita e vê o botão desabilitado com tooltip (UC-029)
- [x] Não é possível rebaixar nem remover o último `OWNER` (UC-023, UC-024)
- [x] `forgot-password` responde igual para e-mail existente e inexistente
- [x] `GET /workspaces/:id/export` devolve um zip abrível com o JSON das entidades

### Pendências assumidas

E-mail de convite e de reset só são **publicados** como evento; a entrega por e-mail/sino chega na **etapa 6**. Até lá, o link de convite é copiado da tela e o de reset sai pelo Mailpit ou pelo admin.

### Fora do escopo

Telas de admin (etapa 10) — nesta etapa só o campo `role=ADMIN` existe.

---

## Etapa 3 · Contas + Transações

**Objetivo:** o núcleo financeiro. Registrar o que entrou e saiu e ver o saldo correto.

**Depende de:** etapa 2. **Casos de uso:** UC-030 a UC-043, UC-046 a UC-055, UC-058, UC-059.

### Entregáveis

**backend/domain** — `computeBalance` (com o corte da `initialBalanceDate`), regras de validação de transferência, normalização de descrição.

**backend/core** — `createTransaction`, `updateTransaction`, `createTransfer`, `deleteTransaction`, `restoreTransaction`, `duplicateTransaction`, `bulkTransactions` (um `AuditLog` `BULK` por lote), `createAccount`, `updateAccount`, `archiveAccount`, `deleteAccount` (409 se houver transação, inclusive como `toAccountId`), `reconcileAccount`, `createCategory`, `updateCategory`, `deleteCategory` (com `moveTo` na mesma transação), CRUD de tags; `queries/`: saldo por conta, patrimônio, histórico de saldo, listagem com filtros.

**backend/api** — módulos `accounts`, `categories`, `tags`, `transactions`, `audit`; todos sob `/workspaces/:wsId/`.

**frontend/** — `contas/`, `categorias/`, `transacoes/` com tabela virtualizada, filtros na URL (`nuqs`), Sheet de lançamento com atalho `N`, edição inline, seleção em lote, histórico de auditoria da transação.

### Critério de aceite

- [x] Transferência é **um** registro com duas pernas; não aparece como receita nem despesa em nenhum relatório (UC-048)
- [x] Saldo ignora transação anterior à `initialBalanceDate` (UC-030) — teste de integração
- [x] Saldo só conta `CLEARED`; `PENDING` aparece apenas no projetado (UC-050)
- [x] Conta com transação não pode ser apagada, só arquivada (UC-034)
- [x] Reconciliar cria **uma** transação de ajuste com a diferença exata; diferença zero não cria nada (UC-037)
- [x] Apagar categoria em uso sem `moveTo` → 409 informando quantos registros dependem (UC-042)
- [x] Repetir o `POST` com o mesmo `Idempotency-Key` e mesmo corpo devolve a resposta original; corpo diferente → 409 (UC-059)
- [x] Toda escrita gera `AuditLog` e `Outbox` **na mesma transação** — teste de integração

### Pendências assumidas

Conta do tipo `CREDIT_CARD` pode ser criada, mas **lançar nela fica bloqueado com mensagem clara até a etapa 8**, porque a resolução de fatura mora lá. Isso evita transação de cartão sem `invoiceId`. Verificado: a conta é criada com fechamento e vencimento, e o lançamento responde 409 citando a etapa 8.

### Resultado (concluída)

Tudo verde: `pnpm lint`, `pnpm typecheck` (17 tarefas), `pnpm test` (17 tarefas — **32 testes de integração novos** contra Postgres de verdade, além dos 26 unitários de `computeBalance` e das regras de forma) e `pnpm build` (10 pacotes). O fluxo inteiro foi percorrido duas vezes: uma pela API, pelo proxy do Next, e outra **no Chrome**, com sessão, 61 lançamentos e nenhum erro de console.

**Duas decisões de modelagem que valem para as próximas etapas:**

| O que apareceu                                                                                                                                            | Decisão                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O saldo precisa do corte por conta (`date >= initialBalanceDate`), que o `groupBy` do Prisma não expressa — ele não compara colunas de tabelas diferentes | Uma consulta crua com `FILTER (WHERE …)` agrega os oito totais de todas as contas de uma vez, e o **sinal** é aplicado por `balanceFromBuckets` no `domain`. O SQL agrupa; o domínio decide o sinal. É o que impede a fórmula de existir em dois lugares.                                                                                                  |
| Os três eventos de transação precisavam servir tanto ao registro único quanto ao lote, que gera **um** evento (UC-054)                                    | Um payload só, sempre com `transactionIds: []`, mais `accountIds`, `categoryIds` e `months`. Se o evento de um registro tivesse `transactionId` e o do lote `transactionIds`, todo consumer trataria dois formatos do mesmo assunto para sempre. Os campos derivados são o que o alerta de orçamento da etapa 7 precisa para recalcular sem reler o banco. |

**Três defeitos encontrados ao usar a aplicação, que os testes não pegariam:**

| Defeito                                                                                                                                              | Por que passou pelos testes                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **O filtro de faixa de valor respondia 422.** `minCents` e `maxCents` chegam da URL como texto, e o schema era `z.number()` sem coerção.             | Os testes de integração chamam `listTransactions` com números já tipados — eles não passam pelo HTTP. A correção criou `centsQuerySchema` em `@fina/contracts`, ao lado do `z.coerce` que `page` e `pageSize` já usavam. |
| **Dois cabeçalhos empilhados em toda tela autenticada.** O `AppShell` estava no layout raiz (herança da etapa 1) e também em `(app)/layout.tsx`.     | Nenhuma asserção olha para a página inteira; o `curl` só via 200. Apareceu na primeira captura de tela. A casca desceu para `(app)/`, e a tela de login parou de ganhar um cabeçalho que não leva a lugar nenhum.        |
| **O seletor de espaço dizia "Escolher espaço" com um espaço aberto.** Ele lia o `WorkspaceProvider`, que só existe ABAIXO dele na árvore de layouts. | Mesma razão. Agora o espaço atual sai da URL, que é onde ele de fato está (§11).                                                                                                                                         |

**Sobre verificar com o browser.** `curl` não alcança estas telas: os dados só chegam no cliente, então o HTML do servidor é só "Carregando…". A verificação desta etapa usou um Chrome headless dirigido por script, conferindo conteúdo renderizado, console limpo, ausência de resposta >= 400 e as interações — atalho `N`, criação pelo formulário, filtro indo para a URL e sobrevivendo ao reload, seleção em lote, gráfico de evolução. **Isto reforça a proposta de antecipar o Playwright**, hoje na etapa 10: a partir daqui, toda etapa tem tela com estado, e conferir na mão não escala.

**Mais dois achados, ao reexecutar o pipeline ignorando o cache do Turbo:**

| Achado                                                                                                                                                                                                                                      | O que ficou                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Um teste que só falha à noite.** O teste de duplicar comparava a data com `new Date().toISOString()`, ou seja UTC, enquanto `duplicateTransaction` usa `today()`, que é local (§8.1). Depois das 21h em UTC-3 os dois divergem em um dia. | Passou a comparar com `today()` e a exigir que a data mudasse em relação ao original. **Nenhum outro teste depende da hora do dia** — a suíte inteira foi varrida por `new Date()`, `toISOString` e `today`. Fica a regra: data de negócio em teste nunca sai de `toISOString`. |
| **30 arquivos fora do padrão do Prettier.** O hook de pre-commit roda `lint-staged`, que só vê o que está no stage: arquivo de etapa anterior que ninguém mais tocou nunca passou pelo formatador, e a CI não checava.                      | Repositório normalizado e **`pnpm format:check` entrou na CI antes do `lint`**. Formatar sem fechar a causa só reiniciaria a contagem.                                                                                                                                          |

O `pnpm typecheck` reexecutado sem cache também expôs um `EPERM` do Prisma no Windows: a árvore órfã do `pnpm dev` (27 processos do turbo, `tsc --watch`, `next dev` e dois `nest start --watch`) sobrevive ao fechamento do editor e mantém o `query_engine-windows.dll.node` travado. Não é defeito da aplicação, mas é a explicação de `api:000` com os contêineres de pé — encerrar a árvore resolve.

### Fora do escopo

Lançar em conta de cartão (etapa 8), parcelamento (etapa 8), anexos (etapa 10), regras de categorização automática (UC-044 e UC-045, que só têm uso na importação da etapa 9) e um módulo de auditoria próprio — o histórico é servido por `GET …/transactions/:id/history`, que é o que a §10 especifica.

---

## Etapa 4 · Planejamento

**Objetivo:** dizer o que **vai** acontecer e acertar as contas com a realidade mês a mês. É o coração do produto.

**Depende de:** etapa 3. **Casos de uso:** UC-074 a UC-088.

### Entregáveis

**backend/domain** — `expandOccurrences` (clamp de dia 31, `ONCE` ignorando `interval`, overrides aplicados, realizadas ocultas, identidade sempre na data original) e `estimateVariable`. É a parte com mais casos de borda do projeto: os testes unitários vêm antes da implementação.

**backend/core** — `createPlannedItem`, `updatePlannedItem`, `pausePlannedItem`, `deletePlannedItem`, `upsertOverrides`, `confirmOccurrence` (cria a transação com `plannedDate` = data original e o `GoalContribution` quando houver `goalId`); `queries/`: ocorrências do período, previsto × realizado.

**backend/api** — módulo `planned-items` com as rotas da §10, incluindo `PUT …/overrides` e `POST …/planned-occurrences/confirm`.

**backend/worker** — jobs `planned.auto_confirm` (00:05) e `planned.reminders` (08:00), com `pg_advisory_lock`.

**frontend/** — `planejamento/`: lista de itens e a **grade mês a mês** (linhas = itens, colunas = meses), com ações por célula — confirmar, ajustar, adiar, não vai acontecer.

### Critério de aceite

- [x] Item mensal com `dayOfMonth=31` gera 28/29 de fevereiro e **não pula o mês** (UC-081)
- [x] Confirmar a mesma ocorrência duas vezes → 409 pelo unique parcial (UC-082) — teste de integração
- [x] Ocorrência adiada mantém `plannedDate` na data original e continua idempotente (UC-084)
- [x] `SKIPPED` some da previsão e aparece como "não ocorreu" no previsto × realizado (UC-085)
- [x] Rodar o cron `auto_confirm` duas vezes no mesmo dia não duplica transação (UC-086) — teste com duas réplicas
- [x] Item `VARIABLE` sem valor no mês usa a média das últimas N realizações; sem histórico, o valor padrão (UC-075)
- [x] Confirmar com valor diferente do previsto grava o valor **real** e a diferença aparece no relatório (UC-088)

### Pendências assumidas

Os eventos `planned.occurrence_due/overdue` são publicados, mas ninguém consome — o aviso chega na **etapa 6**. Itens com `goalId` só aparecem quando metas existirem (**etapa 5**); até lá o campo fica oculto na tela.

### Resultado (concluída)

Tudo verde: `format:check`, `lint`, `typecheck` (17 tarefas), `test` (17 tarefas — **277 testes**, contra 179 ao fim da etapa 3: 51 unitários novos em `expandOccurrences` e 47 de integração contra Postgres de verdade) e `build` (10 pacotes). A tela foi percorrida num Chrome de verdade, com 33 verificações e nenhum erro de console.

**Os testes do domínio vieram antes da implementação, e foi a decisão certa.** `expandOccurrences` é a função com mais combinações do projeto e todas as respostas erradas dela são plausíveis. Os 41 primeiros testes passaram na primeira execução justamente porque as regras estavam escritas antes do código — o contrário teria produzido código que passa nos casos que eu lembrasse de testar depois.

**Quatro decisões de modelagem que valem para as próximas etapas:**

| O que apareceu                                                                                         | Decisão                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A ocorrência adiada precisa aparecer na data nova, mas a janela `[from, to]` é filtrada por qual data? | Pela data em que ela **aparece**. Para achar as que entram na janela vindas de fora, a geração é alargada até a data original das adiadas para dentro dela. Filtrar pela data original faria adiar de 31/01 para 02/02 sumir de fevereiro e continuar em janeiro.                                                        |
| `POSTPONED` é um status de ocorrência ou outra coisa?                                                  | Outra coisa. Adiar é um **deslocamento**, não um destino: a ocorrência adiada continua `PENDING` e diz `postponed: true`. Misturar as duas coisas obrigaria toda contagem de "o que ainda vai acontecer" a listar dois status em vez de um.                                                                              |
| A leitura precisa saber o que já virou transação, mas a janela de datas só existe depois de expandir   | **Duas passadas pela mesma função pura.** A primeira descobre as datas, o banco responde quais já existem, a segunda deixa o `domain` decidir a situação — inclusive a regra de que existir transação vence o "não vai acontecer". Uma função pura chamada duas vezes custa nada; a regra em dois lugares custaria caro. |
| Confirmar cria transação, e quem escuta transação não é quem escuta confirmação                        | **Dois eventos na mesma escrita.** `transaction.created` para orçamento e dashboard (etapa 7), que veem uma transação como outra qualquer; `planned.occurrence_confirmed` para notificação e previsão, carregando o que só a confirmação sabe — quanto estava previsto e se foi o cron que agiu.                         |

**A idempotência do cron tem duas camadas, e só uma é garantia.** A de cima é a leitura: a expansão enxerga o que já virou transação e o cron nem tenta. A de baixo é o unique parcial `(plannedItemId, plannedDate)`. Descobri a diferença ao escrever o teste: a segunda execução no mesmo dia devolve `confirmed: 0, alreadyDone: 0` — não bate no banco. O contador `alreadyDone` só sobe na corrida de verdade, e por isso existe um teste com as duas execuções **em paralelo**, que é o que o critério de aceite pede por "duas réplicas".

**Uma decisão de produto que precisa ficar registrada:** o cron de confirmação automática só volta **60 dias** no tempo. Sem o limite, cadastrar hoje um item com `autoConfirm` e início há dois anos criaria 24 transações na primeira execução. Com ele, o cron confirma o recente e o resto espera confirmação manual.

**Três defeitos encontrados, e como:**

| Defeito                                                                                                                                                            | Como apareceu                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`Transaction` não expunha `plannedDate`.** A etapa 3 expôs só `plannedItemId`, e sem a data não há como voltar do lançamento para a ocorrência que ele realizou. | Um teste de integração da confirmação. O campo entrou no DTO — é a outra metade da chave de identidade.                                                                                                                   |
| **"1 confirmadas".** O contador de ocorrências e o cartão do item não concordavam no singular.                                                                     | Lendo a captura de tela. Nenhuma asserção olhava para isso; agora o roteiro do browser verifica a concordância, além de existir um `plural()` em `lib/format.ts`.                                                         |
| **A cor da diferença entre previsto e realizado era ilegível no código.** O acerto dependia de precedência de operadores numa expressão aninhada.                  | Revisão da própria captura: as cores estavam **certas**, mas a expressão era do tipo que erra na próxima edição. Virou `differenceTone()`, com o porquê escrito: gastar menos que o previsto é bom, receber menos é ruim. |

**Sobre a verificação no browser.** A proposta de antecipar o Playwright continua de pé e ficou mais forte: a grade tem célula digitável, painel com quatro ações e duas abas com estado na URL. O roteiro de Chrome headless dirigido por script achou o defeito de concordância e confirmou as 33 asserções, mas ele vive na pasta temporária — não é versionado, não roda na CI e some quando a sessão acaba.

---

## Etapa 5 · Previsão + Poupança + Metas

**Objetivo:** responder "quanto vai sobrar" e "quanto preciso guardar".

**Depende de:** etapa 4. **Casos de uso:** UC-089 a UC-095, UC-100 a UC-105.

### Entregáveis

**backend/domain** — `computeForecast` (mês a mês, três cenários), `savingsPlan` (cobertura, falta, aporte necessário por meta, distribuição por prioridade) e `projectGoal`.

**backend/core** — `upsertSavingsPlan`, `createGoal`, `updateGoal`, `deleteGoal`, `addGoalContribution` (detecta a conclusão no próprio aporte); `queries/`: previsão, status do plano, projeção da meta.

**backend/api** — módulos `forecast`, `savings-plan`, `goals`.

**backend/worker** — job `forecast.alerts` (08:10), publicando `negative_balance` e `savings_at_risk` no máximo uma vez por mês por workspace.

**frontend/** — `previsao/` com o gráfico dos três cenários, a tabela mês a mês e o destaque do primeiro mês negativo; `metas/` com progresso, aporte necessário e prioridade.

### Critério de aceite

- [x] ~~Cenário conservador usa só `CONFIRMED` e os valores mínimos; otimista inclui `UNCERTAIN` e os máximos~~ → **reescrito**: conservador = PIOR caso (receita só `CONFIRMED` e no mínimo, despesa TODA e no máximo); otimista = MELHOR caso (o espelho). O porquê está no Resultado (UC-090)
- [x] O primeiro mês negativo é apontado corretamente em cada cenário (UC-091)
- [x] Quando a sobra não cobre todas as metas, `savingsPlan` distribui por prioridade e diz **quais metas ficam descobertas** (UC-105)
- [x] Meta com prazo vencido não gera divisão por zero nem aporte negativo — teste unitário
- [x] O aporte que atinge o alvo grava `completedAt` e publica `goal.completed` (UC-103)
- [x] Previsto vinculado a meta cria o aporte junto com a transação ao ser confirmado (UC-104)

### Pendências assumidas

`computeForecast` já recebe **parâmetros para parcelas de cartão e faturas em aberto**, mas na etapa 5 eles chegam vazios; a **etapa 8** os preenche. Orçamento de categoria variável como despesa prevista entra na **etapa 7**. Os alertas publicados aqui só viram aviso na etapa 6.

### Resultado (concluída)

**A decisão que mudou a especificação.** O critério dizia "conservador = só `CONFIRMED` e os valores mínimos". Lido ao pé da letra, o conservador descartaria as despesas incertas junto com as receitas incertas — e mostraria MAIS dinheiro sobrando que o esperado. Quem tem R$ 3.000 de conserto de carro marcado como incerto veria o risco sumir justo no cenário que existe para mostrá-lo. Como o título do UC-090 é "ver o melhor e o **pior** caso", o que foi implementado é a leitura assimétrica:

|                         | receita                                 | despesa                   |
| ----------------------- | --------------------------------------- | ------------------------- |
| conservador (pior caso) | só `CONFIRMED`, no mínimo               | TODA, no máximo           |
| esperado                | `CONFIRMED` + `PROBABLE`, valor do meio | idem                      |
| otimista (melhor caso)  | TODA, no máximo                         | só `CONFIRMED`, no mínimo |

Há um teste unitário dedicado a isso — "despesa incerta APARECE no conservador" — e outro que trava a ordem `conservador < esperado < otimista`.

**O que a previsão NÃO conta duas vezes.** O saldo de abertura é o patrimônio projetado de hoje, então ocorrência já confirmada não entra de novo: ela virou transação e já está no saldo. A ocorrência adiada pesa no mês em que o dinheiro move, não na data original — a identidade continua sendo a original, mas o fluxo de caixa acompanha o calendário.

**Uma lacuna da etapa 4 fechada.** A etapa 4 criava o `GoalContribution` ao confirmar um previsto, mas não detectava a conclusão da meta. Agora existe um caminho único (`contributeToGoal`) por onde passam o aporte da tela, o da confirmação e o do cron — e é lá que `completedAt` é gravado e `goal.completed` publicado. Sem isso, uma meta fechada por previsto automático nunca avisaria ninguém.

**Idempotência do alerta sem tabela nova.** O "no máximo um aviso por mês por workspace" é resolvido consultando o próprio `Outbox`: o subject já carrega o workspace e a linha permanece depois de publicada. Uma tabela de controle seria um segundo lugar para a mesma verdade ficar desatualizada.

**O gráfico foi escrito à mão, e por quê.** Três cenários são uma escala ordinal de uma coisa só, não três categorias — então é um matiz só (`--forecast-*`) em três claridades, validadas nos dois temas para claridade monótona, degrau visível e contraste. A forma é uma faixa entre o pior e o melhor caso com a linha do esperado por cima: três linhas de peso igual fariam o olho procurar qual é a resposta. SVG inline em vez de biblioteca porque é um gráfico só — a tela inteira ficou em **5,45 kB**. Se a etapa 7 trouxer cinco tipos de gráfico, a conta inverte.

**Três defeitos encontrados olhando a tela, não os testes:**

1. O eixo forçava o zero sempre. Com saldo entre 35 e 50 mil, a faixa vivia espremida no terço de cima e os três cenários viravam uma linha só. Agora o zero entra quando há mês negativo ou quando o saldo chega perto dele — truncar sempre esconderia o que o UC-091 pergunta, e forçar sempre achatava o gráfico.
2. Apagar uma meta não pedia confirmação, enquanto o planejamento pedia para o previsto. Inconsistente e perigoso: some com o histórico de aportes da tela.
3. Meta coberta exibia "R$ 1.875,00 de R$ 1.875,00". O "de" agora só aparece quando falta algo.

**Verificação.** 381 testes (eram 277): 68 unitários novos no domínio, escritos antes da implementação, e 36 de integração contra Postgres real. Pipeline completo sem cache — `format:check`, `lint`, `typecheck` 17/17, `test` 17/17, `build` 10/10 — mais 31 verificações num Chrome de verdade, sem erro de console.

---

## Etapa 6 · Notificações + SSE

**Objetivo:** fechar o circuito dos eventos. Tudo o que as etapas 2 a 5 publicaram passa a chegar ao usuário, e a tela passa a se atualizar sozinha.

**Depende de:** etapas 2 a 5 (são elas que produzem os eventos). **Casos de uso:** UC-123 a UC-127.

### Entregáveis

**backend/worker** — consumer `notifications` cobrindo todos os subjects já publicados: boas-vindas, reset, convite, previsto vencendo/atrasado, confirmação automática (**só quando `data.automatic = true`**), previsão negativa, poupança em risco, meta atingida; `mail/` com Nodemailer e templates; respeito à `NotificationPreference` de cada membro.

**backend/api** — módulo `notifications`; `SseGateway` em `GET /events/stream`, assinando `fina.user.{userId}.>` e os `fina.ws.{wsId}.>` do usuário por **NATS core**, com ping de 25 s.

**frontend/** — sino com contador, `notificacoes/`, preferências por tipo em `configuracoes/`, `useEventStream()` com o mapa evento → chaves de query e refetch geral ao reconectar.

### Critério de aceite

- [x] Confirmar uma ocorrência **na tela** não gera notificação; a confirmação pelo cron gera (UC-123 + §9.2)
- [x] Preferência desligada para um tipo impede o `inApp` e o e-mail daquele tipo, independentemente
- [x] Sem SMTP configurado, o sistema funciona normalmente e só o e-mail deixa de sair (UC-125)
- [x] Lançar numa aba atualiza a outra sem recarregar (UC-126) — verificado com **duas abas de Chrome** e a escrita acontecendo fora das duas
- [x] Derrubar o NATS e voltar: o front reconecta com backoff e refaz as queries (UC-127) — backoff de 1 s a 30 s, `invalidateQueries()` sem argumento na reconexão
- [x] Reprocessar o mesmo evento não cria notificação duplicada (`ProcessedEvent`)

### Resultado (concluída)

**O consumer assina TUDO.** `fina.>` em vez de uma lista de subjects, e quem decide o que vira aviso é `planNotification`. Com uma lista de filtros, cada evento novo exigiria lembrar de dois lugares — o mapa de mensagens e a assinatura — e esquecer o segundo produz o bug mais chato que existe: "por que essa notificação não chega".

**Um terceiro destinatário que a especificação não previa.** O convite vai para um ENDEREÇO, não para um usuário: quem é convidado pode não ter conta, e o `userId` do envelope é de quem convidou. Tratá-lo como evento de usuário mandaria o convite de volta para quem o enviou. Por isso existe `audience: 'email'`, usado pelo convite e pelo reset de senha.

**Tipo transacional não passa por preferência.** Desligar o e-mail de redefinição de senha deixaria a pessoa sem como voltar para a conta. Reset e convite saem sempre, e nem aparecem na tela de preferências.

**O e-mail sai depois do commit.** `deliver` grava as notificações e devolve quem quer e-mail; o envio acontece fora da transação. Enviar dentro faria um rollback deixar para trás um e-mail já entregue, falando de algo que não aconteceu. E uma falha de SMTP nunca derruba o consumer: a notificação no sino já está comitada.

**O mapa evento → cache mora no FRONT.** As chaves de query são invenção do cliente; se o servidor precisasse conhecê-las, toda chave nova exigiria mexer na API. O SSE manda o `subject` inteiro e quem sabe o que fazer com ele é quem tem o cache.

**Dois defeitos encontrados:** um vazamento real no `subscribeCore` do barramento — ele empurrava cada assinatura num array e nunca a removia, então cada aba aberta somava uma entrada que só `close()` limparia, o que nunca acontece num processo que fica de pé; e a API devolvia preferências de tipos cujo evento ainda não existe (cartão, importação), enquanto a tela já os filtrava — duas verdades sobre a mesma pergunta.

**Uma consequência inesperada:** com o SSE aberto, a rede NUNCA fica ociosa. Todo roteiro de verificação que usava `networkidle0` passou a estourar o timeout, e teve que mudar para esperar o conteúdo aparecer. Não é defeito — é o preço correto de uma conexão que fica de pé de propósito.

---

---

## Etapa 7 · Orçamentos + Dashboard + Relatórios

**Objetivo:** limites por categoria e a visão consolidada. Fecha o MVP.

**Depende de:** etapa 6 (os alertas precisam do canal). **Casos de uso:** UC-096 a UC-099, UC-117 a UC-122.

### Entregáveis

**backend/core** — `upsertBudgets` (lote), `copyBudgets`; `queries/`: `summary`, `by-category`, `by-nature`, `net-worth`, `savings-rate`, `cashflow`, `projection`, `export.csv`.

**backend/worker** — consumer `budget-alerts`: reage a `transaction.created/updated/deleted`, recalcula a categoria no mês e publica `budget.threshold_reached` só quando cruza 80% ou 100% e não existe `BudgetAlert` daquele limiar; serializado por `workspaceId`.

**frontend/** — `orcamentos/` com progresso, `dashboard/` completo (saldo, projetado, sobra prevista, previsto × realizado, donut, fixas × variáveis, próximos vencimentos, orçamentos, metas, plano de poupança) e `relatorios/` com export CSV.

### Critério de aceite

- [x] Gasto de categoria filha soma na mãe (UC-098)
- [x] Vinte transações depois de cruzar 80% geram **um** alerta, não vinte (UC-099) — teste de integração
- [x] Todo relatório respeita o `monthStartDay` do usuário
- [x] ~~Orçamento de categoria variável entra na previsão da etapa 5~~ — foi **adiado para a etapa 8** e entregue lá, junto com parcelas e faturas. Ver abaixo e no resultado da etapa 8.
- [x] O dashboard reflete um lançamento novo **imediatamente** (cálculo na leitura, sem read model)
- [x] Export CSV respeita os filtros aplicados na tela

### Resultado (concluída, com uma pendência assumida)

**A árvore e o limiar, no domínio.** `rollUpByCategory` sobe a árvore inteira (uma neta soma na filha E na avó) com guarda contra ciclo, porque um ciclo no banco travaria o servidor e não uma tela. `thresholdsCovered` devolve o limiar alcançado E todos abaixo dele: sem isso, quem pula de 0 a 150% receberia o aviso de "passou de 80%" depois, na primeira vez que um estorno derrubasse o gasto para 90% — uma boa notícia chegando com cara de má.

**Quem garante o "um aviso, não vinte" não é um `if`.** É a chave primária `(budgetId, threshold)` de `BudgetAlert`, gravada na mesma transação que publica o evento. Um controle em memória não sobreviveria ao restart nem seria compartilhado entre réplicas.

**O `monthStartDay` do orçamento é o do DONO do espaço.** Duas pessoas no mesmo workspace com dias diferentes fariam o mesmo mês começar em datas diferentes e o alerta disparar duas vezes. Já nos relatórios o recorte é de QUEM está olhando — ali cada um vê o próprio mês, e isso é o correto.

**O donut virou barras.** A especificação pedia um donut por categoria. O catálogo padrão do Fina tem doze categorias de despesa na raiz, e um donut só funciona como leitura à primeira vista com até seis fatias — pior ainda quando os valores são próximos, que é o caso de um mês comum. Barras horizontais ordenadas respondem à pergunta real ("onde foi a maior parte?") por comprimento, que o olho compara com precisão, e escalam para quantas categorias existirem. São de uma cor só, porque o comprimento já carrega a magnitude.

**Uma pendência assumida.** O último critério, "orçamento de categoria variável entra na previsão", ficou para a **etapa 8**. `computeForecast` já recebe `variableBudgets` e tem teste unitário para ele; o que falta é o `core` preencher esse parâmetro. Fazer agora significaria decidir sozinho o que é "ainda não consumido" num mês em curso, e essa decisão fica melhor junto com as parcelas e faturas em aberto, que entram pelo mesmo caminho e na mesma etapa. Está registrado, não esquecido.

**Um defeito encontrado olhando a tela:** o painel mostrava o período como `2026-09-01 a 2026-09-30` — data crua, enquanto todo o resto da tela é formatado. O roteiro do browser agora tem uma asserção que recusa qualquer data ISO visível.

---

---

## Etapa 8 · Cartão de crédito

**Objetivo:** a parte mais delicada do domínio. Faturas, parcelas, estorno e pagamento parcial sem perder um centavo.

**Depende de:** etapas 3, 5 e 7. **Casos de uso:** UC-060 a UC-073.

### Entregáveis

**backend/domain** — `resolveInvoice`, `splitInstallments`, `computeInvoice` (compras, saldo anterior, total devido, pagamentos `CLEARED`, situação derivada). Testes unitários antes da implementação.

**backend/core** — `createInstallments`, `updateInstallments` (`?from=N`), `deleteInstallments`, `payInvoice`, `removeInvoicePayment`, `closeInvoices`; desbloqueio do lançamento em conta `CREDIT_CARD` (pendência da etapa 3); bloqueio de edição em fatura `PAID`.

**backend/api** — módulo `credit-cards` com faturas, pagamento e remoção de pagamento.

**backend/worker** — jobs `invoices.close` (00:10) e `invoices.due_soon` (09:00).

**frontend/** — `cartoes/[id]/faturas/` com a fatura detalhada e os derivados, parcelamento inline no Sheet de lançamento e limite disponível.

**Integração** — parcelas futuras e faturas em aberto passam a alimentar `computeForecast` (pendência da etapa 5).

### Critério de aceite

- [x] Compra no dia do fechamento entra na fatura do mês; no dia seguinte, na próxima (UC-060)
- [x] `closingDay=31` em fevereiro cai no último dia (UC-031)
- [x] R$ 100,00 em 3× = 33,34 + 33,33 + 33,33, e a soma das parcelas **sempre** bate com o total (UC-061) — provado para **todos** os totais de 1 a 400 centavos em 1× a 12×, não só para o do exemplo
- [x] Estorno lançado no cartão abate a fatura e **não** vira receita do mês (UC-064)
- [x] Pagamento parcial deixa a fatura `PARTIAL` e carrega o restante como saldo anterior da seguinte (UC-069) — teste de integração
- [x] Pagamento `PENDING` **não** marca a fatura como paga (§8.4)
- [x] Remover o pagamento recalcula situação e saldo carregado sozinho, sem nenhuma escrita de correção (UC-070) — o teste compara o `updatedAt` da fatura antes e depois, que é a prova de que nada foi gravado
- [x] Editar transação de fatura `PAID` → 409 com a instrução de reabrir (UC-071)
- [x] Mudar o `closingDay` do cartão não altera fatura já criada (UC-032)

### Resultado (concluída)

**A dívida do cartão saiu do saldo de abertura da previsão.** Este foi o achado mais sério da etapa, e não estava em nenhum critério. `projectedNetWorthCents` soma todas as contas, cartão incluído — e a partir da etapa 8 o saldo de um cartão contém TODAS as compras já lançadas, inclusive as parcelas de 2028. A previsão começava descontando hoje um dinheiro que só sai daqui a dois anos, e depois descontava de novo no mês do vencimento. A previsão é de caixa; a dívida do cartão não é caixa. Ela agora entra só onde vira saída de caixa: no dia do vencimento da fatura.

**As parcelas NÃO entram pelo parâmetro `installments`.** A especificação lista "parcelas futuras de cartão" e "faturas em aberto" como duas fontes da previsão. São a mesma: cada parcela resolve a própria fatura quando é criada, então ela já está dentro das compras de alguma fatura futura. Alimentar as duas listas contaria o carnê duas vezes. `installments` continua existindo na função pura — é um contrato legítimo para quem modele parcela sem fatura — e o `core` passa vazio, com o comentário explicando por quê.

**Cada fatura contribui com `compras − pagamentos`, não com o total devido.** O total devido carrega o saldo anterior, que é o que a fatura anterior já contribuiu: somar os dois cobraria a mesma dívida em dois meses seguidos. Fatura vencida entra no primeiro mês da janela, porque dinheiro que já devia ter saído é dinheiro que sai agora.

**Fatura fechada e VAZIA não é "paga".** Lida ao pé da letra, a regra do §8.4 (`PAID` = fechada e pagamentos ≥ total devido) torna `0 ≥ 0` verdadeiro, e uma fatura zerada apareceria como paga. Não é só estranho: o UC-071 tranca tudo que está em fatura `PAID`, então uma fatura zerada por estorno ficaria impossível de corrigir justamente por estar zerada. `PAID` passou a exigir que tenha havido o que pagar ou o que foi pago.

**Só fatura FECHADA carrega as próprias compras.** Encontrado olhando a tela: a fatura de março (ainda aberta) empurrava suas compras como "saldo anterior" de abril, maio, junho e julho — que existiam por causa de um parcelamento. A mesma compra aparecia somada em todos os meses seguintes. Enquanto a fatura não fecha não há prazo vencido e não há o que carregar. O que uma fatura aberta continua carregando é o que ela própria **herdou** e não foi pago — essa dívida é real e sumiria do controle se a corrente parasse ali.

**Toda rota de cartão vive sob `/workspaces/:wsId/`,** inclusive `/invoices/:id`, que a §10 lista como exceção. O `WorkspaceMemberGuard` só sabe checar o `:wsId` da rota: uma rota de fatura sem ele passaria sem nenhuma verificação de vínculo, e conhecer o id de uma fatura bastaria para ler a dívida de outra pessoa. Um mecanismo de isolamento, não dois.

**O `paysInvoiceId` não é aceito no corpo do `POST /transactions`.** Ele entra por `TransactionExtras`, que só o próprio `core` preenche. Aceito pela API, permitiria um pagamento apontar para a fatura de outro cartão, ou uma transação órfã se declarar a parcela 3 de um carnê inexistente.

**Transferência saindo de cartão continua barrada** — é saque em cartão de crédito, fora do MVP (§6.3) — mas a mensagem mudou: não fala mais em "etapa 8". A trava genérica de cartão em `assertPostable` saiu, e é isso que libera o previsto recorrente no cartão (a assinatura, a mensalidade), que confirma resolvendo a fatura como qualquer compra.

**Pendência da etapa 7 fechada:** o orçamento de categoria variável entra na previsão. Só `VARIABLE`, porque gasto fixo já está previsto como lançamento previsto e somar o orçamento por cima contaria o aluguel duas vezes. No mês corrente entra só o que sobrou do limite; nos meses à frente, o limite inteiro. Mês sem orçamento gravado não entra — repetir o do mês passado colocaria na previsão um número que ninguém escreveu.

**Dois defeitos encontrados olhando a tela:** a fatura dizia "Fechou em 10/03/2026" estando em aberto (o tempo do verbo seguia a data, não o `status`), e o carregamento indevido descrito acima.

**Verificação:** 39 testes unitários de domínio, 31 de integração contra Postgres e 30 verificações no browser.

---

## Etapa 9 · Importação de extrato

**Objetivo:** parar de digitar. Upload → worker → revisão ao vivo → commit.

**Depende de:** etapas 3, 4, 6 e 8. **Casos de uso:** UC-106 a UC-116, UC-044, UC-045.

### Entregáveis

**shared/parsers** — implementação real de OFX e CSV (a assinatura foi criada na etapa 1), usada pelo worker e pelo preview no browser.

**backend/domain** — `importHash` com `normalize`, e o casamento de linha com ocorrência prevista (conta, valor próximo, janela de data).

**backend/core** — `createImportBatch`, `updateImportRows`, `commitImport` (todas as transações numa transação só, pelo caminho padrão com audit e outbox), `discardImport`; CRUD e teste de `CategoryRule`.

**backend/api** — módulos `imports` (multipart → `202`) e `rules`.

**backend/worker** — consumer `imports`: `PARSING` → linhas → `import.progress` por bloco → `REVIEW`; `FAILED` com mensagem em erro de parse.

**frontend/** — `importar/` com upload, mapeamento de colunas do CSV via preview local, barra de progresso por SSE e tela de revisão com duplicatas, sugestão de categoria e sugestão de casar com previsto.

### Critério de aceite

- [x] Duas transações **legitimamente idênticas** no mesmo dia podem ser importadas: a duplicata é sugerida e desmarcada, não bloqueada (UC-110)
- [x] `externalId` repetido do mesmo banco é bloqueado pelo unique parcial (§8.4)
- [x] Linha cujo hash bate com transação apagada aparece com aviso e **não** bloqueia (UC-111)
- [x] Linha compatível com ocorrência prevista é oferecida como confirmação daquela ocorrência (UC-112)
- [x] Arquivo inválido → batch `FAILED`, mensagem clara e **nenhuma** transação criada (UC-116)
- [x] O parser do preview no browser e o do worker produzem o mesmo resultado para o mesmo arquivo — teste comparando os dois
- [x] ~~Importação de ponta a ponta com Testcontainers (§14)~~ → **feita contra o Postgres real do compose**, que é o que as 245 provas de integração já usam. Ver abaixo.

### Resultado (concluída)

**Um erro dentro da transação aborta a transação inteira.** Este foi o defeito mais sério da etapa, e ele só apareceu porque o commit grava tudo num bloco só (UC-114). O `catch` da violação de unique do `externalId` parecia resolver: a linha duplicada seria pulada e o lote seguiria. No Postgres não segue — depois de qualquer erro, todo comando até o fim do bloco falha com `25P02`, e o erro que chega ao usuário não tem nada a ver com a causa. A correção é um `SAVEPOINT` por linha: a recusada volta sozinha, o lote continua, e o "tudo ou nada" continua valendo para as falhas de verdade.

**`withTransaction` passou a entrar na transação já aberta.** Sem isso, o commit de cinquenta linhas abriria cinquenta transações, e uma falha na linha 30 deixaria 29 lançamentos gravados sem nenhuma forma de saber quais. A alternativa seria duplicar cada caso de uso numa versão "…InTx", e a cópia é justamente onde as regras se perdem.

**`./data/uploads` não existia como um lugar só.** O caminho relativo é resolvido contra o diretório de trabalho de cada processo: em desenvolvimento a API roda em `backend/apps/api` e o worker em `backend/apps/worker`, então a API gravava o extrato numa pasta e o worker procurava noutra. O sintoma — "arquivo não pôde ser lido" — não apontava para a causa, e em produção o defeito some, porque os dois contêineres têm o mesmo CWD. `resolveStorageRoot` ancora na raiz do monorepo e cai de volta no CWD quando o marcador não existe, que é o comportamento certo dentro do contêiner.

**Testcontainers não entrou, e a razão é que ele daria uma segunda forma de obter um banco.** A suíte de integração já roda contra um Postgres de verdade (`fina_test`, do compose) — são 245 testes no `core` ao fim desta etapa, incluindo os 24 da importação de ponta a ponta. Acrescentar Testcontainers significaria manter dois caminhos para a mesma coisa, com a chance de divergirem. O que o critério pede — a importação provada contra um banco real, e não contra um dublê — está feito.

**O padrão da regra é SUBSTRING, não regex.** Regex daria mais poder a quem sabe escrevê-la e um erro incompreensível a todo mundo mais — e uma regex malformada vinda do banco derrubaria a importação inteira num ponto em que o usuário não tem como entender o que aconteceu.

**O aviso da importação vai só para QUEM PEDIU.** Quem publica `import.ready_for_review` é o worker, então o `userId` do envelope é o do sistema; sem um destinatário explícito no plano da mensagem, o aviso iria para o ator do sistema, ou seja, para ninguém. "Seu extrato está pronto para revisar" também não interessa aos outros membros: eles não podem fazer nada com ele.

**O progresso não passa pelo outbox.** Ele é descartável por natureza — um bloco perdido não muda nada, porque o próximo corrige o número na tela. Gravá-lo encheria a tabela de eventos com dezenas de linhas por importação que ninguém vai reprocessar, e a barra passaria a depender do relay para andar.

**A paridade browser × worker é garantida por ser a MESMA função**, não por dois parsers concordarem. O preview do CSV roda no browser com `@fina/parsers`, o arquivo nem sai da máquina enquanto a pessoa escolhe as colunas, e o teste prova que o separador e o `splitLine` do preview são os mesmos do commit.

**Verificação:** 30 testes de parser, 24 unitários de domínio, 24 de integração e 32 verificações no browser com o worker de pé — o caminho real, incluindo `outbox → relay → NATS → worker → disco`.

---

## Etapa 10 · Anexos, operação e fechamento

**Objetivo:** fechar a aplicação. Comprovantes, operação, empacotamento e polimento.

**Depende de:** todas as anteriores. **Casos de uso:** UC-056, UC-057, UC-128 a UC-136.

### Entregáveis

**Anexos** — upload com whitelist MIME, limite de tamanho, nome UUID em disco; download só por endpoint autenticado que valida o workspace do anexo; remoção.

**Admin** — módulo `admin`: listar e desativar usuários, abrir/fechar registro em runtime, gerar link de reset manual, saúde do sistema (NATS, stream, outbox pendente, última execução de cada cron) e DLQ com replay.

**Operação** — `scripts/backup.sh` e `restore.sh`; cron `cleanup` completo (sessões, `IdempotencyKey` > 24 h, arquivos de import > 30 dias, workspaces soft-deleted > 30 dias).

**Empacotamento** — `docker/api.Dockerfile`, `worker.Dockerfile`, `web.Dockerfile`; serviços `api`, `worker` e `web` no compose sob `--profile full`, com `healthcheck` na api e `depends_on: service_healthy` no worker e no web.

**Polimento** — atalhos de teclado, revisão de mobile (bottom-nav, tabelas), estados vazios e de erro, acessibilidade, e E2E Playwright: registro → convite → segundo usuário → transação compartilhada.

**Documentação** — `README.md` de instalação e uso; `ARQUITETURA.md` revisado contra o que foi de fato construído.

### Critério de aceite

- [x] `docker compose --profile full up -d` sobe tudo e o app responde em `localhost:3000` **numa máquina limpa**
- [x] O worker não sobe antes da migration rodar (§12)
- [x] Anexo não é acessível por URL direta sem sessão (UC-057)
- [x] Admin **não tem nenhuma rota** que devolva dado financeiro de workspace do qual não seja membro (UC-128)
- [x] `pnpm backup` e `pnpm restore` fecham o ciclo: derrubar o banco, restaurar e a aplicação volta com os dados
- [x] Mensagem na DLQ é reprocessável pelo admin sem duplicar efeito (UC-133)
- [x] E2E multiusuário passa
- [x] Todos os 136 casos de uso da §7 estão implementados ou explicitamente marcados como fase 2

### Resultado (concluída)

**`output: standalone` quebrava o build de quem desenvolve.** A cópia do modo standalone do Next cria symlinks, e no Windows criar symlink exige modo de desenvolvedor ou privilégio de administrador. Com ele ligado por padrão, `pnpm build` falhava na máquina de desenvolvimento — para produzir um artefato que só o Docker usa. Passou a ser ligado por `NEXT_STANDALONE=true`, que só o Dockerfile define. Empacotamento não pode custar isso a quem nunca vai gerar a imagem.

**`ALLOW_REGISTRATION` em memória tinha dois defeitos que só apareceriam em uso:** fechar o cadastro e vê-lo reabrir sozinho no próximo restart, e duas réplicas da API discordando sobre se ele está aberto. Virou a tabela `AppSetting`, com o `.env` como valor inicial e um cache por processo — a checagem acontece em toda tentativa de registro, que é a rota pública que mais recebe tentativa automatizada.

**Os crons não deixavam rastro.** Um cron que parou de rodar é a falha mais silenciosa do sistema: nada quebra, nada reclama, e o problema só aparece quando alguém nota que a fatura de outubro nunca fechou. A tabela `JobRun` registra cada execução — inclusive as que falham, porque o registro envolve o job de fora — e conta falhas seguidas, que é o que distingue ruído de problema.

**A bottom-nav do celular tinha onze itens.** A navegação cresceu de 5 para 11 ao longo das etapas, e onze ícones numa tela de 360 px viram uma fileira em que nada é alcançável com o polegar. Quatro destinos mais uma gaveta "Mais" — que acende quando o destino atual está dentro dela, senão quem está em Relatórios não veria nada aceso.

**O download de anexo é `attachment`, nunca `inline`.** Um SVG ou PDF aberto no contexto da própria origem pode executar script. Forçar o download tira o arquivo do contexto da aplicação, e o `X-Content-Type-Options: nosniff` impede o browser de adivinhar um tipo diferente do declarado.

**A whitelist de anexo é de TIPOS, não de extensões.** Quem renomeia `arquivo.exe` para `arquivo.pdf` muda a extensão e não muda o conteúdo. A extensão gravada no disco vem da lista, e o nome enviado é só rótulo — o arquivo em disco tem nome de UUID, e é isso que torna `../../etc/passwd` no nome um texto feio na tela e nada mais.

**O critério do UC-128 virou uma varredura sobre o RESULTADO**, e não uma inspeção da lista de rotas: é o resultado que vaza. O teste procura os valores e os nomes que existem no espaço alheio, um a um, e recusa qualquer chave com `cents` ou `balance` — para pegar o campo que alguém acrescentar amanhã sem pensar nisso.

**O replay da DLQ republica com o MESMO `eventId`.** É ele que torna o replay seguro: o `ProcessedEvent` do consumer recusa o que já foi processado. Um id novo faria o replay virar um evento novo — e aí duplicaria. O `publish` normal usa `msgID` para a deduplicação do JetStream, e o replay **não**: ela recusaria silenciosamente um replay feito dentro da janela de dois minutos, e o admin veria "reprocessado" sem que nada tivesse acontecido.

**Nenhum atalho usa Ctrl ou Cmd**, e nenhum dispara enquanto a pessoa está digitando. Sem essa guarda, escrever "Nubank" na descrição de um lançamento abriria a busca no "b" e o formulário no "n", perdendo o texto. O `?` que lista os atalhos é o que torna o resto descobrível: um atalho que ninguém sabe que existe não é atalho, é comportamento inesperado quando alguém encosta no teclado.

**O backup roda `pg_dump` dentro do contêiner**, e não na máquina: assim não é preciso ter o cliente do Postgres instalado, e a versão do dump é sempre a do servidor — versões diferentes é a causa clássica de um restore que recusa o próprio backup. O NATS não entra: é transporte, e o que ficou pendente está no `Outbox`.

**Testcontainers não entrou** (ver a nota da etapa 9), e a §14 do ARQUITETURA foi corrigida junto com as outras treze divergências, na nova §20 — a revisão do documento contra o código.

### Cinco defeitos que só o empacotamento revelou

Nenhum deles aparece em teste: a imagem monta ou não monta, e o contêiner sobe ou não sobe.

**Faltava `.dockerignore`.** O contexto do build levava `node_modules` com os engines do Prisma, o `.next` de desenvolvimento e a pasta de backups — gigabytes enviados ao daemon antes de a primeira linha do Dockerfile rodar. O `tooling/e2e` ia junto e arrastava o Playwright, que baixa navegadores dentro da imagem.

**`pnpm prune --prod` quebrava a subida.** Ele removia o CLI do Prisma, que é dependência de desenvolvimento — e é justamente ele que o `command` do compose usa para rodar `migrate:deploy`. A imagem ficava menor e não subia. A poda saiu.

**Os `rewrites` do Next são resolvidos no BUILD.** `API_INTERNAL_URL` como variável de ambiente do contêiner não tinha efeito nenhum: o valor vai serializado no manifesto de rotas, e o padrão `localhost:3001` ficou assado na imagem. O sintoma foi o proxy recusando conexão de dentro do próprio contêiner. Virou `ARG`. O comentário que eu mesmo tinha escrito no Dockerfile afirmava o contrário — e estava errado.

**`COPY public/` numa pasta que não existe.** Este projeto não tem `frontend/web/public` — o único ícone é o `app/icon.svg`, servido pelo bundle. Copiar um diretório inexistente faz o build **falhar**, não avisar.

**`corepack enable` sozinho deixa o download do pnpm para a primeira execução.** O contêiner não subia sem rede, o que é o oposto do que uma imagem serve. `corepack prepare pnpm@11.9.0 --activate` baixa na montagem.

E um sexto, da rede desta máquina e não do projeto: o registro npm respondendo em 30–55 s por pacote de dentro do contêiner derrubava o `pnpm install` no timeout padrão de 60 s. Os Dockerfiles passaram a instalar com `fetch-timeout` alto e quatro conexões — menos paralelismo e mais paciência, que é o certo para rede lenta e não custa nada em rede boa.

---

## Ao final da etapa 10

A aplicação está concluída conforme o escopo MVP do [ARQUITETURA.md](./ARQUITETURA.md). Fica para a fase 2, por decisão registrada na §6.3: investimentos com posições, dívidas com amortização, categorização aprendida, Web Push, multi-moeda com cotação, PWA e read model separado para relatórios.

---

## Etapa 11 · Sugestões, simulação e fecho do mês

**Fora do plano original.** Nasceu da pergunta "o que poderia melhorar?", respondida lendo o código em vez da lista de funcionalidades. O diagnóstico está na [§22 do ARQUITETURA.md](./ARQUITETURA.md): a previsão responde "o que acontece se nada mudar", e nenhuma decisão tem essa forma.

Duas das entregas estavam listadas acima como fase 2 e foram antecipadas: **categorização aprendida** (porque o motor de regras já existia e só faltava quem olhasse o histórico) e **PWA** (porque o layout mobile já estava pronto desde a etapa 10, e sem manifesto o aplicativo continuava sendo uma aba de navegador).

### Entregáveis

| Entrega                 | UC     | Onde                                                                     |
| ----------------------- | ------ | ------------------------------------------------------------------------ |
| Detecção de recorrência | UC-140 | `domain/recurring.ts`, `core/finance/suggestions.ts`, `/w/:id/sugestoes` |
| Regras aprendidas       | UC-140 | `suggestRules` em `domain/imports.ts`                                    |
| Simulador "e se"        | UC-137 | `domain/simulation.ts`, `POST /forecast/simulate`, painel na previsão    |
| O que mudou             | UC-138 | `domain/variation.ts`, `GET /reports/variation`, aba dos relatórios      |
| Fecho do mês            | UC-139 | `GET /reports/close`, `/w/:id/fecho`                                     |
| Instalável (PWA)        | —      | `app/manifest.ts`, `public/sw.js`, `public/offline.html`, ícones         |
| Mediana na estimativa   | —      | `estimateVariable`, campo `estimateMode` no previsto                     |

### Critério de aceite

- Um histórico de 13 meses produz sugestão de recorrência com conta, categoria e próxima data, e **não** sugere o que já virou previsto.
- Recusar uma sugestão a remove para sempre; desfazer a traz de volta.
- A simulação de uma compra em 12× devolve o custo no fim da janela e, havendo meta, em quantos meses ela atrasa — sem gravar nada.
- O relatório de variação ordena pelo que MUDOU e nomeia os lançamentos que explicam.
- O fecho do mês conta as quatro pendências e leva a cada uma com o filtro certo.

### O que fica de fora

- **Simular vários cenários salvos lado a lado.** A simulação é descartável por decisão (§22); comparar hipóteses nomeadas exigiria persistir, e persistir é exatamente o que cria resíduo na previsão de verdade.
- **Aplicar a regra sugerida retroativamente.** A regra sugere categoria em importações FUTURAS. Recategorizar o passado em lote é outra operação, com outro risco, e merece a sua própria tela de revisão.
- **Alerta de aumento de preço por notificação.** A detecção existe e aparece na tela; mandar pelo sino exigiria um cron e uma regra de não repetir o aviso a cada execução.

### O que a construção corrigiu

Além dos quatro defeitos de tela listados na §22, um achado de empacotamento: o `docker/web.Dockerfile` dizia, com comentário explicando, que **não** copiava `public/` porque a pasta não existia. Ela passou a existir nesta etapa. Sem a linha nova o build passa, a imagem sobe, e o PWA não funciona — manifesto apontando para ícones 404 e service worker inexistente. Falha silenciosa e só no contêiner.
