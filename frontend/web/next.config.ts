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
  transpilePackages: ['@fina/contracts', '@fina/utils', '@fina/parsers'],
  async rewrites() {
    const api = process.env.API_INTERNAL_URL ?? 'http://localhost:3001';
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
};

export default nextConfig;
