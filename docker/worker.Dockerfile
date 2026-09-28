# syntax=docker/dockerfile:1
#
# Worker (§12). O contexto do build é a RAIZ do repositório, não `backend/apps/worker`:
# o pnpm workspace precisa enxergar `shared/` e `backend/packages/` para
# resolver os `workspace:*`. Um contexto menor faria o `pnpm install` falhar
# procurando pacotes que existem no repositório e não no contexto.

FROM node:24-alpine AS base
# `prepare --activate` baixa o pnpm AGORA, na montagem da imagem. Só
# `corepack enable` deixa o download para a primeira execução — e aí o
# contêiner não sobe sem rede, o que é o oposto do que uma imagem serve.
RUN corepack enable && corepack prepare pnpm@11.9.0 --activate
WORKDIR /app

# ---------------------------------------------------------------- dependências
#
# Os manifestos primeiro, o código depois: mudar uma linha de TypeScript não
# pode invalidar a camada de `node_modules`, que é a mais cara do build.
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY tooling ./tooling
COPY shared/utils/package.json ./shared/utils/
COPY shared/contracts/package.json ./shared/contracts/
COPY shared/parsers/package.json ./shared/parsers/
COPY backend/packages/db/package.json ./backend/packages/db/
COPY backend/packages/domain/package.json ./backend/packages/domain/
COPY backend/packages/events/package.json ./backend/packages/events/
COPY backend/packages/core/package.json ./backend/packages/core/
COPY backend/apps/api/package.json ./backend/apps/api/
COPY backend/apps/worker/package.json ./backend/apps/worker/
COPY frontend/web/package.json ./frontend/web/

# O E2E fica fora da imagem (ver .dockerignore) e o glob do workspace não
# encontra nada — mas o `--frozen-lockfile` ainda leria o lockfile inteiro.
# Estas duas variáveis cortam o que mais demora e nada acrescenta aqui.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
ENV PUPPETEER_SKIP_DOWNLOAD=1

# Rede lenta ou com NAT no meio (Docker Desktop, VPN, CI compartilhado) faz o
# registro responder em dezenas de segundos por pacote, e o padrão do pnpm — 60 s
# de timeout com 16 conexões simultâneas — desiste no meio da instalação. Menos
# conexões e mais paciência trocam alguns minutos de build por não falhar.
RUN pnpm config set fetch-timeout 600000  && pnpm config set network-concurrency 4  && pnpm config set fetch-retries 5  && pnpm install --frozen-lockfile

# ---------------------------------------------------------------------- build
FROM deps AS build
COPY . .
RUN pnpm --filter @fina/worker... run build

# --------------------------------------------------------------------- runtime
#
# **Sem `pnpm prune --prod`**, e isso é deliberado. A poda removeria o CLI do
# Prisma, que é uma dependência de desenvolvimento — e é justamente ele que o
# `command` do compose usa para rodar `migrate:deploy` na subida (§12). A
# imagem ficaria menor e não subiria.
#
# O Prisma Client já foi gerado no estágio anterior: o `build` do `@fina/db` é
# `prisma generate && tsc`.
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app ./

# `wget` para o healthcheck do compose; `--no-cache` para não deixar índice.
RUN apk add --no-cache wget

# Não roda como root: o contêiner monta um volume de uploads, e um processo
# root escrevendo nele deixaria arquivos que o host não consegue apagar.
RUN mkdir -p /app/data/uploads && chown -R node:node /app/data
USER node

EXPOSE 3002
CMD ["node", "backend/apps/worker/dist/main.js"]
