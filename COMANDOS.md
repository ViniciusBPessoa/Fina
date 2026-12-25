# Comandos

Cola de bolso: o que digitar para subir e para derrubar. Tudo a partir da raiz
do projeto.

A explicação de cada coisa está no [README](README.md); aqui só os comandos.

---

## O caminho curto

Para **usar** a aplicação, sem mexer no código:

```bash
docker compose --profile full up -d     # sobe tudo: banco, fila, e-mail, api, worker, web
docker compose --profile full down      # derruba tudo, sem perder dado nenhum
```

Depois de subir, a aplicação está em <http://localhost:3000>.

A primeira subida leva alguns minutos montando as imagens. As seguintes são
rápidas. A migração do banco roda sozinha.

> **Não existe `pnpm up`.** `up` é um comando de verdade do pnpm e **atualiza as
> dependências** — não sobe nada. Para subir é `docker compose`, como acima.

---

## O caminho de desenvolvimento

Quando for mexer no código e querer recarga automática:

```bash
pnpm infra:up      # só o que a aplicação precisa por baixo: banco, NATS e Mailpit
pnpm dev           # api, worker e web, com watch — fica preso no terminal
```

Para parar:

```bash
# Ctrl+C no terminal do `pnpm dev`
pnpm infra:down    # derruba os contêineres de infraestrutura
```

`Ctrl+C` sozinho para a api, o worker e o web. Os três contêineres continuam de
pé até o `pnpm infra:down` — e deixá-los rodando não faz mal, só ocupa as
portas.

---

## Na primeira vez

Antes do caminho de desenvolvimento, uma vez só:

```bash
cp .env.example .env     # se ainda não existir .env
pnpm install
pnpm infra:up
pnpm db:migrate
```

Com o `pnpm dev` no ar, `pnpm demo` cria o usuário **`demo@fina.local`** com a
senha **`fina-demo-123`** e seis meses de dados de demonstração. Sem ele, a
primeira conta que você criar na tela vira o administrador do sistema.

No caminho curto (Docker), nada disso é necessário além do `.env`: a migração
roda dentro do contêiner.

---

## Quando outra aplicação ocupa as mesmas portas

O Fina usa a **3000**, a **3001** e a **5432**. Com outra aplicação nelas, o
`docker compose up` falha com _port is already allocated_ — e, pior, um
`localhost:3000` pode responder o app errado.

Para ver de quem são as portas agora:

```bash
docker ps --format "{{.Names}}\t{{.Ports}}"
```

Pare só o que colide, e depois devolva:

```bash
docker stop <nome>
docker start <nome>
```

---

## Conferir se subiu

```bash
docker compose ps                                  # estado de cada serviço
curl http://localhost:3001/api/v1/health           # a api respondeu?
docker compose logs -f api                         # acompanhar a api
docker compose logs -f                             # acompanhar tudo
```

| Onde                             | O quê                                 |
| -------------------------------- | ------------------------------------- |
| <http://localhost:3000>          | a aplicação                           |
| <http://localhost:8025>          | os e-mails que ela enviaria (Mailpit) |
| <http://localhost:3001/api/docs> | a documentação da API                 |

---

## Derrubar, com e sem apagar

```bash
docker compose --profile full down       # para tudo e MANTÉM os dados
docker compose --profile full down -v    # para tudo e APAGA o banco e a fila
```

O `-v` remove os volumes `fina_pgdata` e `fina_nats`. É irreversível e não
pergunta nada.

Se sobrar algum processo node preso na porta depois de um `Ctrl+C` que não
pegou:

```bash
netstat -ano | findstr ":3000 :3001"     # descobre o PID
taskkill /PID <pid> /F
```

---

## Quando não sobe

| Sintoma                               | Quase sempre é                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------ |
| `port is already allocated`           | outra aplicação ocupando 3000, 3001 ou 5432 — ver a seção acima                |
| `Can't reach database server`         | Docker Desktop caiu. `docker ps` para confirmar                                |
| `table ... does not exist` nos testes | falta `pnpm db:migrate` — e o banco de teste precisa da migração também        |
| `EPERM` no `pnpm build`               | o `pnpm dev` está rodando e o Windows travou a DLL do Prisma. Pare o dev antes |
| `localhost:3000` abre outro app       | é outra aplicação na porta. O Fina não subiu                                   |

---

## Capturas das telas

Comparam a interface com uma base, em 390 e 1440 px, claro e escuro. Usam respostas
gravadas com dados fictícios e o relógio parado em 17/12/2026: não sobem banco, API
nem worker, e não tocam nos seus dados.

```bash
pnpm build                                          # as capturas usam o build
pnpm --filter @fina/e2e run visual:atualizar        # tira a base (no commit de partida)
pnpm visual                                         # compara com a base
```

O mesmo comando roda as medidas do Início (contraste, toque de 44px, nada passando da
borda, valores ocultos) e o roteiro de teclado. Para rodar só um deles, sem precisar
da base:

```bash
pnpm visual medidas
pnpm visual teclado
```

A base fica em `tooling/e2e/visual/base/`, fora do git. Só quando uma tela passa a
pedir outra coisa à API é preciso regravar, com o Docker aberto:

```bash
pnpm --filter @fina/e2e run visual:gravar           # pilha própria (fina-visual), que some no fim
```

---

## O banco dos testes de integração

A integração usa um banco separado, o `fina_test`, e apaga as tabelas dele a cada
teste. Uma vez só, com a infraestrutura de pé:

```bash
docker exec fina-db createdb -U fina fina_test
DATABASE_URL=postgresql://fina:fina@localhost:5432/fina_test pnpm --filter @fina/db exec prisma migrate deploy
```

Para usar outro endereço, defina `TEST_DATABASE_URL`.

---

## O resto

```bash
pnpm test          # unidade e integração (a integração usa o banco fina_test)
pnpm lint          # ESLint, inclusive as regras de camada
pnpm typecheck     # tsc em todos os pacotes
pnpm e2e           # Playwright (precisa da aplicação no ar)
pnpm db:studio     # abre o Prisma Studio no banco de desenvolvimento
pnpm backup        # dump do banco + arquivos em data/backups/<timestamp>/
pnpm restore data/backups/<timestamp>
```
