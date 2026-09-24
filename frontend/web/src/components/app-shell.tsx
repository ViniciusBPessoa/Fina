import { cn } from '@/lib/utils';

/**
 * A casca da aplicação: sidebar no desktop, bottom-nav no celular (§11).
 *
 * ETAPA 1: a estrutura existe e é responsiva, mas a navegação está VAZIA de
 * propósito — não há para onde navegar antes de existir workspace. A etapa 2
 * preenche os itens e o seletor de workspace; a 3 em diante, as telas.
 *
 * Ela entra agora, e não depois, porque é a decisão de layout que define onde
 * cada tela vai caber. Descobrir na etapa 7 que o dashboard não cabe no
 * desenho custaria retrabalho em todas as telas anteriores.
 */

export interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface AppShellProps {
  children: React.ReactNode;
  /** Vazio na etapa 1; preenchido na etapa 2. */
  nav?: NavItem[];
  header?: React.ReactNode;
}

export function AppShell({ children, nav = [], header }: AppShellProps) {
  const hasNav = nav.length > 0;

  return (
    <div className="min-h-dvh">
      <header className="border-border bg-background sticky top-0 z-20 border-b">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          {header}
        </div>
      </header>

      <div className="mx-auto flex max-w-6xl">
        {/* Sidebar: só no desktop, e só quando há para onde ir */}
        {hasNav && (
          <aside className="border-border hidden w-56 shrink-0 border-r py-6 pr-4 md:block">
            <nav className="space-y-1">
              {nav.map(({ href, label, icon: Icon }) => (
                <a
                  key={href}
                  href={href}
                  className="hover:bg-accent flex items-center gap-3 rounded-md px-3 py-2 text-sm transition"
                >
                  <Icon className="size-4" />
                  {label}
                </a>
              ))}
            </nav>
          </aside>
        )}

        <main
          className={cn(
            'min-w-0 flex-1 px-4 py-8',
            // espaço para a bottom-nav não cobrir o conteúdo no celular
            hasNav && 'pb-24 md:pb-8',
            hasNav && 'md:pl-6',
          )}
        >
          {children}
        </main>
      </div>

      {/* Bottom-nav: só no celular */}
      {hasNav && (
        <nav className="border-border bg-background fixed inset-x-0 bottom-0 z-20 border-t md:hidden">
          <div className="mx-auto flex max-w-6xl">
            {nav.map(({ href, label, icon: Icon }) => (
              <a
                key={href}
                href={href}
                className="text-muted-foreground flex flex-1 flex-col items-center gap-1 py-2 text-xs"
              >
                <Icon className="size-5" />
                {label}
              </a>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
