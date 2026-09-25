'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

/**
 * A casca da aplicação: sidebar no desktop, bottom-nav no celular (§11).
 *
 * ETAPA 3: a navegação passou a ter destino. Os itens vêm de fora, e não daqui,
 * porque dependem do workspace aberto — `/w/[wsId]/contas` não existe antes de
 * haver espaço.
 *
 * `next/link` e não `<a>`: com âncora comum cada clique recarregaria a página
 * inteira, jogaria fora o cache do TanStack Query e refaria todas as consultas.
 */

export interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface AppShellProps {
  children: React.ReactNode;
  nav?: NavItem[];
  header?: React.ReactNode;
}

export function AppShell({ children, nav = [], header }: AppShellProps) {
  const pathname = usePathname();
  const hasNav = nav.length > 0;

  // O item mais específico vence: `/w/x/contas` não deve acender também o
  // item da raiz `/w/x`.
  const activeHref = nav
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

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
                <Link
                  key={href}
                  href={href}
                  aria-current={href === activeHref ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition',
                    href === activeHref
                      ? 'bg-accent font-medium'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  <Icon className="size-4" />
                  {label}
                </Link>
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
              <Link
                key={href}
                href={href}
                aria-current={href === activeHref ? 'page' : undefined}
                className={cn(
                  'flex flex-1 flex-col items-center gap-1 py-2 text-xs',
                  href === activeHref ? 'text-foreground font-medium' : 'text-muted-foreground',
                )}
              >
                <Icon className="size-5" />
                {label}
              </Link>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
