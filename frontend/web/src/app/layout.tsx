import type { Metadata } from 'next';
import { Providers } from '@/providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'Fina',
  description: 'Controle e planejamento financeiro',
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
    <html lang="pt-BR" suppressHydrationWarning>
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
      </body>
    </html>
  );
}
