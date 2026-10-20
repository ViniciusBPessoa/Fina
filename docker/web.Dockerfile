# syntax=docker/dockerfile:1
#
# Web (§12). O Next roda em modo `standalone`: ele copia para `dist` só o que
# o servidor de fato importa, e o resultado sobe sem `node_modules` inteiro.
#
# `API_INTERNAL_URL` é lido em tempo de BUILD, e não de execução. Os `rewrites`
# do Next são resolvidos quando o build roda e vão serializados no manifesto —
# passá-los como variável de ambiente do contêiner não tem efeito nenhum, e o
# sintoma é o proxy tentando `localhost:3001` de dentro da imagem.
#
# Por isso é um `ARG` com o padrão do compose. Quem sobe a API em outro
# endereço passa `--build-arg API_INTERNAL_URL=...`.

FROM node:24-alpine AS base
# `prepare --activate` baixa o pnpm AGORA, na montagem da imagem. Só
# `corepack enable` deixa o download para a primeira execução — e aí o
# contêiner não sobe sem rede, o que é o oposto do que uma imagem serve.
RUN corepack enable && corepack prepare pnpm@11.9.0 --activate
WORKDIR /app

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

FROM deps AS build
COPY . .
# Liga o `output: standalone` do Next só aqui: fora do contêiner ele quebraria
# o build no Windows, onde criar symlink exige privilégio (ver next.config.ts).
ENV NEXT_STANDALONE=true
ARG API_INTERNAL_URL=http://api:3001
ENV API_INTERNAL_URL=${API_INTERNAL_URL}
RUN pnpm --filter @fina/web... run build

FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

COPY --from=build /app/frontend/web/.next/standalone ./
# O `standalone` NÃO inclui os assets estáticos: eles são servidos pelo mesmo
# processo, mas ficam fora do bundle e precisam ser copiados à parte.
COPY --from=build /app/frontend/web/.next/static ./frontend/web/.next/static

# ETAPA 11: agora HÁ `public/`, e ela precisa ser copiada à parte pelo mesmo
# motivo dos estáticos — o `standalone` não a inclui.
#
# O que mora lá é o que torna a aplicação instalável: os ícones do manifesto,
# o `sw.js` e a casca offline. Sem esta linha o build passa, a imagem sobe, e
# o PWA simplesmente não funciona — o manifesto aponta para ícones que
# respondem 404 e o service worker nunca é encontrado. É a pior forma de
# falhar: silenciosa e só no contêiner.
COPY --from=build /app/frontend/web/public ./frontend/web/public

USER node
EXPOSE 3000
CMD ["node", "frontend/web/server.js"]
