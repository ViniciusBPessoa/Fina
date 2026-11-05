'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * A casca da aplicação: lateral no desktop, barra de baixo no celular (§11).
 *
 * ETAPA 12 (repaginação): três mudanças, as três tiradas dos apps de banco.
 *
 *  1. **O "+" virou o centro da barra de baixo**, e não um botão flutuando
 *     por cima do conteúdo. Ele abre as ações rápidas — lançar, transferir,
 *     colar a notificação do banco, importar extrato —, porque "registrar
 *     dinheiro" tem quatro formas e a pessoa escolhe na hora.
 *  2. **A barra tem quatro destinos fixos** (Início, Extrato, Planejar, Mais)
 *     escolhidos por uso, e não os quatro primeiros de uma lista: antes, mudar
 *     a ordem do menu do desktop mudava a barra do celular sem ninguém notar.
 *  3. **No Início, o topo do celular é da cor da marca** e continua no
 *     cabeçalho da página, como no Nubank: a primeira coisa que se vê é o
 *     saldo, num bloco que se reconhece de longe.
 *
 * `next/link` e não `<a>`: com âncora comum cada clique recarregaria a página
 * inteira, jogaria fora o cache do TanStack Query e refaria todas as consultas.
 */

export interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export interface QuickAction {
  href: string;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface AppShellProps {
  children: React.ReactNode;
  nav?: NavGroup[];
  /** Os destinos da barra de baixo do celular, na ordem. O "+" fica no meio. */
  mobileTabs?: NavItem[];
  /** Seletor de espaço — no topo da lateral no desktop, no cabeçalho no celular. */
  switcher?: React.ReactNode;
  /** Olho, sino, menu do usuário. */
  actions?: React.ReactNode;
  /** O que o "+" oferece. Ausente fora de um espaço. */
  quickActions?: QuickAction[];
  /** Na tela inicial o topo do celular ganha a cor da marca. */
  heroHeader?: boolean;
}

export function AppShell({
  children,
  nav = [],
  mobileTabs = [],
  switcher,
  actions,
  quickActions = [],
  heroHeader = false,
}: AppShellProps) {
  const pathname = usePathname();
  const items = nav.flatMap((group) => group.items);
  const hasNav = items.length > 0;
  const [moreOpen, setMoreOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  // Navegar fecha as gavetas. Sem isto elas ficariam abertas por cima da tela nova.
  useEffect(() => {
    setMoreOpen(false);
    setAddOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen && !addOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMoreOpen(false);
        setAddOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [moreOpen, addOpen]);

  // O item mais específico vence: `/w/x/contas` não deve acender também o
  // item da raiz `/w/x`.
  const activeHref = items
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  const tabHrefs = new Set(mobileTabs.map((tab) => tab.href));
  const drawerItems = items.filter((item) => !tabHrefs.has(item.href));
  const [firstTabs, lastTabs] = [mobileTabs.slice(0, 2), mobileTabs.slice(2)];

  return (
    <div className="min-h-dvh md:flex">
      {/* ------------------------------------------------ lateral (desktop) */}
      {hasNav && (
        <aside className="border-border bg-card sticky top-0 hidden h-dvh w-68 shrink-0 flex-col border-r md:flex">
          <div className="flex items-center gap-2.5 px-6 pt-6 pb-5">
            <BrandMark />
            <span className="text-lg font-extrabold tracking-tight">Fina</span>
          </div>

          {switcher && <div className="px-4 pb-3">{switcher}</div>}

          {quickActions[0] && (
            <div className="px-4 pb-5">
              <Link
                href={quickActions[0].href}
                className="bg-primary text-primary-foreground shadow-card flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-bold transition-[filter,transform] duration-100 hover:brightness-110 active:scale-[0.98]"
              >
                <Plus className="size-4.5" aria-hidden />
                Novo lançamento
              </Link>
            </div>
          )}

          <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-4">
            {nav.map((group) => (
              <div key={group.label}>
                <p className="eyebrow px-3 pb-1.5">{group.label}</p>
                <div className="space-y-0.5">
                  {group.items.map(({ href, label, icon: Icon }) => (
                    <Link
                      key={href}
                      href={href}
                      aria-current={href === activeHref ? 'page' : undefined}
                      className={cn(
                        'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors',
                        href === activeHref
                          ? 'bg-primary-soft text-primary-ink font-bold'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground font-medium',
                      )}
                    >
                      <Icon className="size-[1.125rem] shrink-0" />
                      {label}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </nav>

          <p className="text-muted-foreground border-border border-t px-6 py-3.5 text-xs">
            Aperte{' '}
            <kbd className="border-border bg-muted rounded border px-1 py-0.5 font-mono text-[0.6875rem]">
              ?
            </kbd>{' '}
            para os atalhos
          </p>
        </aside>
      )}

      {/* ---------------------------------------------- coluna do conteúdo */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className={cn(
            'sticky top-0 z-20',
            heroHeader
              ? // No Início do celular o cabeçalho é o começo do bloco da marca;
                // no desktop ele volta a ser a faixa neutra de sempre.
                'bg-hero text-hero-foreground on-hero md:bg-background/85 md:text-foreground md:border-border md:border-b md:backdrop-blur-md'
              : 'border-border bg-background/85 border-b backdrop-blur-md',
          )}
        >
          <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 md:px-8">
            {/* No desktop a marca e o seletor vivem no topo da lateral. Quando
                NÃO há lateral (configurações, administração, criar espaço)
                eles voltam, senão a tela fica sem caminho de volta. */}
            <div className={cn('flex min-w-0 items-center gap-2', hasNav && 'md:hidden')}>
              <Link
                href="/"
                aria-label="Ir para o início"
                className="flex items-center gap-2 rounded-md"
              >
                <BrandMark onHero={heroHeader} />
                {!hasNav && <span className="text-lg font-extrabold tracking-tight">Fina</span>}
              </Link>
              {switcher}
            </div>
            {hasNav && <div className="hidden md:block" />}
            {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
          </div>
        </header>

        <main
          className={cn(
            'mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-8 md:py-8',
            // espaço para a barra de baixo não cobrir o conteúdo no celular
            hasNav && 'pb-32 md:pb-12',
            heroHeader && 'pt-0 md:pt-8',
          )}
        >
          {children}
        </main>
      </div>

      {/* --------------------------------------------- barra de baixo (celular) */}
      {hasNav && (
        <>
          {(moreOpen || addOpen) && (
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => {
                setMoreOpen(false);
                setAddOpen(false);
              }}
              className="animate-fade-in fixed inset-0 z-30 bg-black/50 backdrop-blur-[2px] md:hidden"
            />
          )}

          {moreOpen && (
            <nav
              aria-label="Mais destinos"
              className="bg-card animate-slide-from-bottom fixed inset-x-0 bottom-0 z-40 rounded-t-3xl px-4 pt-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:hidden"
            >
              <span aria-hidden className="bg-input mx-auto mb-3 block h-1 w-10 rounded-full" />
              <div className="grid grid-cols-3 gap-2">
                {drawerItems.map(({ href, label, icon: Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    aria-current={href === activeHref ? 'page' : undefined}
                    className={cn(
                      'flex flex-col items-center gap-2 rounded-2xl py-3.5 text-xs font-semibold',
                      href === activeHref
                        ? 'bg-primary-soft text-primary-ink'
                        : 'text-foreground bg-muted/60',
                    )}
                  >
                    <Icon className="size-5" />
                    {label}
                  </Link>
                ))}
              </div>
            </nav>
          )}

          {addOpen && (
            <div
              role="menu"
              aria-label="Registrar"
              className="bg-card animate-slide-from-bottom fixed inset-x-0 bottom-0 z-40 rounded-t-3xl px-4 pt-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:hidden"
            >
              <span aria-hidden className="bg-input mx-auto mb-3 block h-1 w-10 rounded-full" />
              <p className="px-2 pb-2 text-base font-bold">Registrar</p>
              <div className="space-y-1">
                {quickActions.map(({ href, label, description, icon: Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    role="menuitem"
                    className="hover:bg-accent flex items-center gap-3.5 rounded-2xl px-2 py-2.5"
                  >
                    <span className="bg-muted grid size-11 shrink-0 place-items-center rounded-full">
                      <Icon className="size-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{label}</span>
                      <span className="text-muted-foreground block text-xs">{description}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          <nav
            aria-label="Navegação principal"
            className="border-border bg-card/95 fixed inset-x-0 bottom-0 z-50 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
          >
            <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center">
              {firstTabs.map((tab) => (
                <TabLink key={tab.href} tab={tab} active={tab.href === activeHref} />
              ))}

              {quickActions.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setAddOpen((open) => !open);
                  }}
                  aria-expanded={addOpen}
                  aria-label={addOpen ? 'Fechar' : 'Registrar'}
                  className="bg-primary text-primary-foreground shadow-raised mx-auto -mt-7 grid size-14 place-items-center rounded-full transition-transform active:scale-95"
                >
                  {addOpen ? (
                    <X className="size-6" aria-hidden />
                  ) : (
                    <Plus className="size-6" aria-hidden />
                  )}
                </button>
              ) : (
                <span />
              )}

              {lastTabs.map((tab) =>
                tab.href === '#mais' ? (
                  <button
                    key="mais"
                    type="button"
                    onClick={() => {
                      setAddOpen(false);
                      setMoreOpen((open) => !open);
                    }}
                    aria-expanded={moreOpen}
                    className={cn(
                      'flex flex-col items-center justify-center gap-1 text-[0.6875rem] font-semibold transition-colors',
                      // A gaveta acende quando o destino atual está DENTRO dela.
                      drawerItems.some((item) => item.href === activeHref) || moreOpen
                        ? 'text-primary-ink'
                        : 'text-muted-foreground',
                    )}
                  >
                    <tab.icon className="size-[1.375rem]" />
                    {tab.label}
                  </button>
                ) : (
                  <TabLink key={tab.href} tab={tab} active={tab.href === activeHref} />
                ),
              )}
            </div>
          </nav>
        </>
      )}
    </div>
  );
}

function TabLink({ tab, active }: { tab: NavItem; active: boolean }) {
  const Icon = tab.icon;
  return (
    <Link
      href={tab.href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex flex-col items-center justify-center gap-1 text-[0.6875rem] font-semibold transition-colors',
        active ? 'text-primary-ink' : 'text-muted-foreground',
      )}
    >
      <Icon className="size-[1.375rem]" />
      {tab.label}
    </Link>
  );
}

/**
 * A marca: um "F" num quadrado com o degradê da Ardósia. Sobre o cabeçalho da
 * marca (Início, celular) ele vira claro, senão sumiria no fundo da mesma cor.
 */
function BrandMark({ onHero = false }: { onHero?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-[0.625rem] text-sm font-extrabold',
        onHero
          ? 'bg-hero-foreground/15 text-hero-foreground md:bg-hero-gradient md:text-hero-foreground'
          : 'bg-hero-gradient text-hero-foreground',
      )}
    >
      F
    </span>
  );
}
