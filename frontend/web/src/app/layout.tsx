import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { ServiceWorker } from '@/components/service-worker';
import { Providers } from '@/providers';
import './globals.css';

/**
 * A Inter, e não a fonte do sistema.
 *
 * Não é preciosismo: a tela do Fina é quase toda número, e a Inter tem
 * algarismos de largura fixa de verdade (`tabular-nums`) e um desenho que
 * separa o 1 do l e o 0 do O. A pilha de sistema muda entre Windows, Mac e
 * Linux, então a mesma tela saía com três espacejamentos diferentes e as
 * colunas de dinheiro não alinhavam em nenhum deles.
 *
 * `display: 'swap'` para o texto aparecer com a fonte de sistema enquanto a
 * Inter carrega, em vez de a tela ficar em branco.
 */
const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: 'Fina',
  description: 'Controle e planejamento financeiro',
  /**
   * `manifest.ts` gera `/manifest.webmanifest`, e é ele que torna a aplicação
   * instalável (etapa 11). `appleWebApp` porque o iOS ignora o manifesto para
   * decidir se abre em tela cheia — lá quem manda ainda são estas metatags.
   */
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Fina', statusBarStyle: 'default' },
  icons: {
    icon: [{ url: '/favicon-32.png', sizes: '32x32', type: 'image/png' }],
    apple: [{ url: '/icon-192.png', sizes: '192x192', type: 'image/png' }],
  },
};

/**
 * A cor da barra do navegador acompanha o tema, e o `viewport-fit` deixa o
 * conteúdo ir até a borda no celular — a navegação de baixo já respeita a área
 * segura por conta própria.
 */
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f5f6f8' },
    { media: '(prefers-color-scheme: dark)', color: '#17181c' },
  ],
  viewportFit: 'cover',
};

/**
 * A raiz da aplicação: `<html>`, tema e providers. Nada de casca.
 *
 * A casca com cabeçalho e navegação mora em `(app)/layout.tsx`, porque só faz
 * sentido para quem está autenticado — e `(auth)/layout.tsx` tem a sua própria,
 * centrada e sem navegação. Quando o `AppShell` estava AQUI, ele aparecia nos
 * dois grupos de rota: a tela de login ganhava um cabeçalho que não leva a
 * lugar nenhum, e as telas internas ficavam com dois cabeçalhos empilhados.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* Aplica o tema antes da primeira pintura: sem isso, quem usa tema
            escuro vê um flash branco a cada carregamento. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('fina-theme')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d)}catch(e){}})()`,
          }}
        />
      </head>
      <body>
        <Providers>{children}</Providers>
        <ServiceWorker />
      </body>
    </html>
  );
}
