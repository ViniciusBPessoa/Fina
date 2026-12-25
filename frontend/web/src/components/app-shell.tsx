'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Eye, EyeOff, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Brand } from '@/components/brand';
import { TextAction } from '@/components/ui/text-action';
import { useModal } from '@/lib/use-modal';
import { cn } from '@/lib/utils';
import { usePrivacy } from '@/providers/privacy-provider';

/**
 * A casca (DESIGN.md): os destinos de todo dia, sempre à vista, e a página.
 *
 *  · **A navegação é uma só.** No computador ela fica no topo, fixa; no celular,
 *    embaixo, ao alcance do polegar. É o mesmo elemento nos dois: quem navega por
 *    leitor de tela não encontra o menu em dobro.
 *  · **Em cima** ficam a marca, os avisos, o olho dos valores e "Tudo".
 *  · **"Tudo"** é o menu inteiro numa tela, em quatro colunas de palavras. Nada
 *    fica escondido atrás de um ícone: toda função do app está escrita ali.
 *
 * `next/link` e não `<a>`: com âncora comum cada clique recarregaria a página
 * inteira, jogaria fora o cache do TanStack Query e refaria todas as consultas.
 */

export interface NavItem {
  href: string;
  label: string;
}

export interface MainNavItem extends NavItem {
  icon: LucideIcon;
  /** A ação de todo dia: no computador ela é um bloco, e vem por último. */
  action?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

interface AppShellProps {
  children: React.ReactNode;
  /** As colunas de "Tudo". */
  nav?: NavGroup[];
  /** Os destinos sempre à vista, na ordem do celular. */
  main?: MainNavItem[];
  /** O nome do espaço aberto. */
  place?: string | null;
  /** Avisos não lidos. */
  unread?: number;
  /** O pé de "Tudo": ocultar valores, tema, espaços, conta. */
  menuFooter?: React.ReactNode;
}

export function AppShell({
  children,
  nav = [],
  main = [],
  place,
  unread = 0,
  menuFooter,
}: AppShellProps) {
  const pathname = usePathname();
  const { hidden, toggle } = usePrivacy();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  // Navegar fecha o menu. Sem isto ele ficaria aberto por cima da tela nova.
  useEffect(() => setOpen(false), [pathname]);

  // O item mais específico vence, e o Início (`/w/x`) só acende na própria tela:
  // todo endereço do espaço começa por ele, inclusive os que não têm item aqui.
  const activeHref = [...main, ...nav.flatMap((group) => group.items)]
    .filter(
      (item) =>
        pathname === item.href ||
        (!/^\/w\/[^/]+$/.test(item.href) && pathname.startsWith(`${item.href}/`)),
    )
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#conteudo"
        className="bg-primary text-primary-foreground sr-only z-80 p-4 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Pular para o conteúdo
      </a>
      <header className="bg-background z-40 mx-auto flex w-full max-w-shell items-center gap-1 px-4 py-1.5 desk:sticky desk:top-0 desk:h-(--header) desk:px-10 desk:py-0">
        <Link
          href="/"
          aria-label="Fina, ir para o início"
          className="flex min-h-target shrink-0 items-center"
        >
          <Brand />
        </Link>
        {place && (
          <span className="text-muted-foreground ml-2 min-w-0 truncate text-sm">{place}</span>
        )}

        {main.length > 0 && (
          <nav
            aria-label="Principal"
            className={cn(
              'border-input bg-card fixed inset-x-0 bottom-0 z-50 flex border-t pb-[env(safe-area-inset-bottom)]',
              'desk:static desk:ml-auto desk:items-center desk:gap-0.5 desk:border-0 desk:bg-transparent desk:pb-0',
            )}
          >
            {main.map(({ href, label, icon: Icon, action }) => {
              const active = href === activeHref;
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative flex min-h-[62px] min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[0.78rem] font-stretch-[88%]',
                    'desk:min-h-target desk:flex-none desk:flex-row desk:px-3.5 desk:text-base desk:font-stretch-100%',
                    active
                      ? 'text-foreground font-bold'
                      : 'text-muted-foreground desk:text-foreground desk:hover:bg-accent font-medium',
                    // O traço da tela aberta: em cima no celular, embaixo no computador.
                    active &&
                      'before:bg-primary before:absolute before:inset-x-[14%] before:-top-px before:h-1 desk:before:inset-x-0 desk:before:top-auto desk:before:bottom-0',
                    action &&
                      'desk:bg-primary desk:text-primary-foreground desk:hover:bg-primary desk:rounded-control desk:order-last desk:ml-1.5 desk:font-semibold desk:hover:opacity-90 desk:before:hidden',
                  )}
                >
                  <Icon aria-hidden className="size-6 desk:hidden" />
                  <span className="max-w-full truncate">{label}</span>
                </Link>
              );
            })}
          </nav>
        )}

        <div
          className={cn(
            'flex shrink-0 items-center gap-1',
            !main.length && 'ml-auto',
            'max-desk:ml-auto',
          )}
        >
          {unread > 0 && (
            <TextAction href="/notificacoes" size="sm" className="px-2">
              {unread === 1 ? '1 aviso' : `${unread > 99 ? '99+' : unread} avisos`}
            </TextAction>
          )}
          <button
            type="button"
            onClick={toggle}
            aria-pressed={hidden}
            aria-label="Ocultar valores"
            title={hidden ? 'Mostrar valores' : 'Ocultar valores'}
            className="hover:bg-accent aria-pressed:bg-accent grid size-target place-items-center rounded-control"
          >
            {hidden ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          </button>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-expanded={open}
            aria-haspopup="dialog"
            className="hover:bg-accent min-h-target rounded-control px-2.5 font-semibold"
          >
            Tudo
          </button>
        </div>
      </header>

      <main
        id="conteudo"
        tabIndex={-1}
        className={cn(
          'outline-none',
          'mx-auto w-full max-w-shell flex-1 px-4 pt-1.5 pb-16 desk:px-10 desk:pt-3',
          // espaço para a navegação de baixo não cobrir o fim da página
          main.length > 0 && 'max-desk:pb-28',
        )}
      >
        {children}
      </main>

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

  useModal(true, onClose, panel);

  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label="Tudo"
      tabIndex={-1}
      className="bg-background animate-fade-in fixed inset-0 z-60 overflow-y-auto px-4 py-1.5 pb-16 desk:px-10 desk:py-3.5"
    >
      <div className="flex justify-end">
        <TextAction onClick={onClose}>Fechar</TextAction>
      </div>

      {nav.length > 0 && (
        <nav
          aria-label="Todos os destinos"
          className="mx-auto mt-3 grid max-w-shell gap-x-10 gap-y-6 sm:grid-cols-2 md:mt-[7vh] lg:grid-cols-4"
        >
          {nav.map((group) => (
            <section key={group.label}>
              <h2 className="border-foreground border-t-2 pt-2 font-[650]">{group.label}</h2>
              <ul className="mt-1">
                {group.items.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      // O destino pode ser a própria tela (`?colar=1`): aí a rota
                      // não muda, e quem fecha o menu é o clique.
                      onClick={onClose}
                      aria-current={item.href === activeHref ? 'page' : undefined}
                      className={cn('lk lk-quiet text-xl', item.href === activeHref && 'font-bold')}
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

      {footer && <div className="mx-auto mt-8 max-w-shell md:mt-[7vh]">{footer}</div>}
    </div>
  );
}
