'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Brand } from '@/components/brand';
import { cn } from '@/lib/utils';

/**
 * A casca: uma linha em cima, uma linha para escrever embaixo, e a página.
 *
 *  · **Em cima** ficam a marca, os três destinos de todo dia e "Tudo". No
 *    celular só cabem a marca e "Tudo", que é um toque a mais para qualquer
 *    lugar, e o mesmo toque para todos.
 *  · **"Tudo"** é o menu inteiro numa tela, em quatro colunas de palavras. Nada
 *    fica escondido atrás de um ícone: toda função do app está escrita ali.
 *  · **Embaixo** fica onde se escreve o que gastou. É a ação mais frequente, e
 *    ela está em toda tela do espaço, no mesmo lugar, ao alcance do polegar.
 *
 * `next/link` e não `<a>`: com âncora comum cada clique recarregaria a página
 * inteira, jogaria fora o cache do TanStack Query e refaria todas as consultas.
 */

export interface NavItem {
  href: string;
  label: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

interface AppShellProps {
  children: React.ReactNode;
  /** As colunas de "Tudo". */
  nav?: NavGroup[];
  /** Os destinos que ficam sempre escritos em cima, no computador. */
  shortcuts?: NavItem[];
  /** O nome do espaço aberto. */
  place?: string | null;
  /** Avisos não lidos. */
  unread?: number;
  /** Para onde leva a linha de escrever. Ausente para quem só lê. */
  writeHref?: string;
  /** O pé de "Tudo": ocultar valores, tema, espaços, conta. */
  menuFooter?: React.ReactNode;
}

export function AppShell({
  children,
  nav = [],
  shortcuts = [],
  place,
  unread = 0,
  writeHref,
  menuFooter,
}: AppShellProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  // Navegar fecha o menu. Sem isto ele ficaria aberto por cima da tela nova.
  useEffect(() => setOpen(false), [pathname]);

  // O item mais específico vence, e o Início (`/w/x`) só acende na própria tela:
  // todo endereço do espaço começa por ele, inclusive os que não têm item aqui.
  const activeHref = [...shortcuts, ...nav.flatMap((group) => group.items)]
    .filter(
      (item) =>
        pathname === item.href ||
        (!/^\/w\/[^/]+$/.test(item.href) && pathname.startsWith(`${item.href}/`)),
    )
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  const showWrite = writeHref && pathname !== writeHref;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 px-5 py-2 md:px-8 md:py-5">
        <div className="flex min-w-0 items-center gap-4">
          <Link
            href="/"
            aria-label="Fina, ir para o início"
            className="flex min-h-[44px] items-center"
          >
            <Brand />
          </Link>
          {place && <span className="text-muted-foreground truncate text-sm">{place}</span>}
        </div>

        <nav aria-label="Principal" className="flex shrink-0 items-center gap-6 md:gap-8">
          {shortcuts.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.href === activeHref ? 'page' : undefined}
              className={cn(
                'lk lk-quiet hidden md:inline-flex',
                item.href === activeHref && 'font-bold',
              )}
            >
              {item.label}
            </Link>
          ))}
          {unread > 0 && (
            <Link href="/notificacoes" className="lk text-sm">
              {unread === 1 ? '1 aviso' : `${unread > 99 ? '99+' : unread} avisos`}
            </Link>
          )}
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-expanded={open}
            aria-haspopup="dialog"
            className="lk lk-quiet"
          >
            Tudo
          </button>
        </nav>
      </header>

      <main
        className={cn(
          'mx-auto w-full max-w-[74rem] flex-1 px-5 pt-3 pb-16 md:px-8 md:pt-6',
          // espaço para a linha de escrever não cobrir o fim da página
          showWrite && 'pb-40',
        )}
      >
        {children}
      </main>

      {showWrite && (
        <div className="bg-background border-border fixed inset-x-0 bottom-0 z-50 border-t pb-[env(safe-area-inset-bottom)]">
          <Link
            href={writeHref}
            // No computador o texto começa onde começa a coluna do Início, para a
            // linha de escrever ser a última linha da página.
            className="text-muted-foreground hover:text-foreground mx-auto flex min-h-[60px] max-w-[49.5rem] items-center px-5 text-[1.05rem] md:min-h-[68px] md:pl-[12.75rem] md:text-[1.15rem] lg:-translate-x-[3.4rem]"
          >
            <span aria-hidden className="bg-foreground animate-blink mr-2.5 h-[1.15em] w-[3px]" />
            Escreva o que gastou ou recebeu
          </Link>
        </div>
      )}

      {open && <Everything nav={nav} activeHref={activeHref} onClose={close} footer={menuFooter} />}
    </div>
  );
}

/** "Tudo": o menu do app, numa tela só. */
function Everything({
  nav,
  activeHref,
  onClose,
  footer,
}: {
  nav: NavGroup[];
  activeHref?: string;
  onClose: () => void;
  footer?: React.ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('button, a[href]')?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab') return;
      // O menu cobre a tela: o Tab dá a volta aqui dentro, em vez de continuar
      // pelos links que estão atrás e ninguém vê.
      const stops = [
        ...(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]') ?? []),
      ];
      const edge = event.shiftKey ? stops[0] : stops.at(-1);
      if (document.activeElement !== edge) return;
      event.preventDefault();
      (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
      back?.focus();
    };
  }, [onClose]);

  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label="Tudo"
      className="bg-background animate-fade-in fixed inset-0 z-60 overflow-y-auto px-5 py-2 pb-16 md:px-8 md:py-5"
    >
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className="lk">
          Fechar
        </button>
      </div>

      {nav.length > 0 && (
        <nav
          aria-label="Todos os destinos"
          className="mx-auto mt-3 grid max-w-[74rem] gap-x-10 gap-y-6 sm:grid-cols-2 md:mt-[7vh] lg:grid-cols-4"
        >
          {nav.map((group) => (
            <section key={group.label}>
              <h2 className="text-muted-foreground">{group.label}</h2>
              <ul className="mt-1">
                {group.items.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      // O destino pode ser a própria tela (`?colar=1`): aí a rota
                      // não muda, e quem fecha o menu é o clique.
                      onClick={onClose}
                      aria-current={item.href === activeHref ? 'page' : undefined}
                      className={cn(
                        'lk lk-quiet text-[1.3rem] md:min-h-[50px] md:text-[1.4rem]',
                        item.href === activeHref && 'font-bold',
                      )}
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
      )}

      {footer && <div className="mx-auto mt-8 max-w-[74rem] md:mt-[7vh]">{footer}</div>}
    </div>
  );
}
