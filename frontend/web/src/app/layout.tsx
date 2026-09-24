import type { Metadata } from 'next';
import { Providers } from '@/providers';
import { AppShell } from '@/components/app-shell';
import { ThemeToggle } from '@/components/theme-toggle';
import './globals.css';

export const metadata: Metadata = {
  title: 'Fina',
  description: 'Controle e planejamento financeiro',
};

/**
 * O shell da aplicação. Server Component: só estrutura.
 *
 * A navegação chega vazia na etapa 1 — não há para onde ir antes de existir
 * workspace. A etapa 2 passa os itens e o seletor de workspace para o
 * `AppShell`, sem mexer neste arquivo.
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
        <Providers>
          <AppShell
            header={
              <>
                <span className="font-semibold tracking-tight">Fina</span>
                <ThemeToggle />
              </>
            }
          >
            {children}
          </AppShell>
        </Providers>
      </body>
    </html>
  );
}
