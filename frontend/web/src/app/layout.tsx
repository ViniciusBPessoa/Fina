import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { ServiceWorker } from '@/components/service-worker';
import { Providers } from '@/providers';
import './globals.css';

/**
 * Encode Sans, numa família só, do número grande ao rótulo.
 *
 * Os dez algarismos têm a mesma largura, então os valores alinham em coluna sem
 * ajuste. O eixo de largura (75% a 125%) deixa o nome comprido estreitar e o
 * título alargar sem trocar de letra. Ela não tem itálico: estado de um valor se
 * diz com símbolo e palavra (`ui/state-mark`), e não com o jeito da letra.
 *
 * O arquivo mora no repositório, com a licença ao lado, e não vem do Google nem
 * no build: a aplicação monta sem internet.
 */
const encode = localFont({
  src: './fonts/encode-sans.woff2',
  weight: '100 900',
  declarations: [{ prop: 'font-stretch', value: '75% 125%' }],
  display: 'swap',
  variable: '--font-encode',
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
    { media: '(prefers-color-scheme: light)', color: '#eff0f1' },
    { media: '(prefers-color-scheme: dark)', color: '#1d1e1f' },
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
    <html lang="pt-BR" className={encode.variable} suppressHydrationWarning>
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
