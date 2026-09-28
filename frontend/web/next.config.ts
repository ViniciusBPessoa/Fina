import { join } from 'node:path';
import type { NextConfig } from 'next';

/**
 * O browser só conhece localhost:3000. Tudo que bate em /api/* é reescrito para
 * a API interna (§11).
 *
 * Isso resolve três coisas de uma vez: cookie httpOnly numa origem só, nada de
 * CORS, e SSE atravessando sem configuração extra. Em produção esse papel pode
 * passar para um Caddy sem mudar uma linha de código.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  /**
   * `standalone` SÓ quando se está montando a imagem (§12).
   *
   * Ele faz o Next copiar para o build apenas o que o servidor de fato
   * importa, e é o que permite a imagem subir sem arrastar o `node_modules`
   * inteiro do monorepo — que, com o pnpm, é uma árvore de links simbólicos
   * que não sobrevive à cópia.
   *
   * Ligado por variável de ambiente e não sempre porque essa cópia CRIA
   * symlinks, e no Windows criar symlink exige modo de desenvolvedor ou
   * privilégio de administrador. Deixá-lo ligado por padrão quebraria
   * `pnpm build` na máquina de quem desenvolve — e empacotamento não pode
   * custar isso a quem nunca vai gerar a imagem. O Dockerfile liga a
   * variável; o Linux de dentro do contêiner cria os links sem reclamar.
   */
  ...(process.env.NEXT_STANDALONE === 'true'
    ? { output: 'standalone' as const, outputFileTracingRoot: join(import.meta.dirname, '../..') }
    : {}),
  transpilePackages: ['@fina/contracts', '@fina/utils', '@fina/parsers'],
  /**
   * Atenção: isto roda no BUILD, não em cada request. O valor de
   * `API_INTERNAL_URL` é serializado no manifesto de rotas, então defini-lo só
   * como variável de ambiente do contêiner não tem efeito — o Dockerfile o
   * passa como `ARG`.
   */
  async rewrites() {
    const api = process.env.API_INTERNAL_URL ?? 'http://localhost:3001';
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
};

export default nextConfig;
