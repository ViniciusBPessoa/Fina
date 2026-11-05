import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import { ServiceWorker } from '@/components/service-worker';
import { Providers } from '@/providers';
import './globals.css';

/**
 * Plus Jakarta Sans, e não a fonte do sistema.
 *
 * A tela do Fina é quase toda número, e esta família tem algarismos de largura
 * fixa de verdade (`tnum`, ligado no `body`) e um desenho geométrico e amigável
 * — a mesma família de sensação das fontes dos bancos digitais, sem ser a de
 * nenhum deles. A pilha de sistema muda entre Windows, Mac e Linux, e as
 * colunas de dinheiro não alinhavam em nenhum.
 *
 * O `next/font` baixa a fonte no BUILD e a serve da própria aplicação: em
 * execução, nada sai para o Google — o que importa para um app local.
 */
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-jakarta',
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
    { media: '(prefers-color-scheme: light)', color: '#f5f5fa' },
    { media: '(prefers-color-scheme: dark)', color: '#0b0c12' },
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
    <html lang="pt-BR" className={jakarta.variable} suppressHydrationWarning>
      <head>
        {/* Aplica o tema e o modo de valores ocultos antes da primeira
            pintura: sem isso, quem usa tema escuro vê um flash branco a cada
            carregamento — e quem escondeu os valores os veria piscar. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var e=document.documentElement;var t=localStorage.getItem('fina-theme')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);e.classList.toggle('dark',d);e.style.colorScheme=d?'dark':'light';if(localStorage.getItem('fina-privacy')==='on')e.setAttribute('data-privacy','on')}catch(x){}})()`,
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
