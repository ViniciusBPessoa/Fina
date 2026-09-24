import type { Metadata } from 'next';
import { Providers } from '@/providers';
import { ThemeToggle } from '@/components/theme-toggle';
import './globals.css';

export const metadata: Metadata = {
  title: 'Fina',
  description: 'Controle e planejamento financeiro',
};

/**
 * O shell da aplicação. Server Component: só estrutura.
 *
 * A sidebar e o seletor de workspace entram na etapa 2, quando passar a existir
 * usuário e workspace para selecionar (§5).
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
      <body className="min-h-dvh">
        <Providers>
          <header className="border-b border-border">
            <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
              <span className="font-semibold tracking-tight">Fina</span>
              <ThemeToggle />
            </div>
          </header>
          <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
