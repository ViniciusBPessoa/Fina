'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { MoreHorizontal, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * A casca da aplicação: barra lateral no desktop, barra inferior no celular
 * (§11).
 *
 * ETAPA 3: a navegação passou a ter destino. Os itens vêm de fora, e não daqui,
 * porque dependem do workspace aberto — `/w/[wsId]/contas` não existe antes de
 * haver espaço.
 *
 * REDESENHO: os onze destinos eram uma lista corrida de onze linhas iguais.
 * Encontrar "Orçamentos" ali exigia ler todos os rótulos, um a um, porque nada
 * na forma da lista dizia onde procurar. Agora eles estão em três grupos com
 * nome — o que se olha, o que se planeja, o que se cadastra —, e achar um item
 * passa a ser escolher um grupo e depois uma linha entre três ou quatro.
 *
 * A lateral também deixou de ser uma coluna vazia ao lado do conteúdo: ela tem
 * fundo próprio, ocupa a altura toda, e carrega a marca, o seletor de espaço e
 * a ação mais frequente da aplicação. O cabeçalho encolheu para o que sobrou.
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

interface AppShellProps {
  children: React.ReactNode;
  nav?: NavGroup[];
  /** Seletor de espaço — no topo da lateral no desktop, no cabeçalho no celular. */
  switcher?: React.ReactNode;
  /** Sino, tema, menu do usuário. */
  actions?: React.ReactNode;
  /** Destino do botão de ação principal. Ausente fora de um espaço. */
  newTransactionHref?: string;
}

/**
 * Quantos destinos cabem na barra do celular.
 *
 * Quatro, mais o botão "Mais". A navegação cresceu de 5 para 11 itens ao longo
 * das etapas, e onze ícones numa tela de 360px viram uma fileira ilegível em
 * que nada é alcançável com o polegar. O corte é por largura, não por
 * importância: o resto continua a um toque de distância.
 */
const MOBILE_SLOTS = 4;

export function AppShell({
  children,
  nav = [],
  switcher,
  actions,
  newTransactionHref,
}: AppShellProps) {
  const pathname = usePathname();
  const items = nav.flatMap((group) => group.items);
  const hasNav = items.length > 0;
  const [moreOpen, setMoreOpen] = useState(false);

  // Navegar fecha a gaveta. Sem isto ela ficaria aberta por cima da tela nova.
  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  // O item mais específico vence: `/w/x/contas` não deve acender também o
  // item da raiz `/w/x`.
  const activeHref = items
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <div className="min-h-dvh md:flex">
      {/* ------------------------------------------------ lateral (desktop) */}
      {hasNav && (
        <aside className="border-border bg-card sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r md:flex">
          <div className="flex items-center gap-2 px-5 pt-5 pb-4">
            <BrandMark />
            <span className="text-[0.9375rem] font-semibold tracking-tight">Fina</span>
          </div>

          {switcher && <div className="px-3 pb-3">{switcher}</div>}

          {newTransactionHref && (
            <div className="px-3 pb-4">
              <Link
                href={newTransactionHref}
                className="bg-primary text-primary-foreground shadow-card flex h-9.5 w-full items-center justify-center gap-2 rounded-md text-sm font-medium transition-[filter,transform] duration-100 hover:brightness-110 active:translate-y-px"
              >
                <Plus className="size-4" aria-hidden />
                Novo lançamento
              </Link>
            </div>
          )}

          <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 pb-4">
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
                        'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors',
                        href === activeHref
                          ? // Preenchimento na cor da marca, não o cinza de antes.
                            // Com `bg-accent` o item ativo ficava a um por cento
                            // do fundo e era preciso procurá-lo.
                            'bg-primary-soft text-primary font-medium'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      {label}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </nav>

          <p className="text-muted-foreground border-border border-t px-5 py-3 text-xs">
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
        <header className="border-border bg-background/85 sticky top-0 z-20 border-b backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 md:px-8">
            {/* No desktop a marca e o seletor vivem no topo da lateral, e
                repeti-los aqui deixaria o cabeçalho com duas vezes a mesma
                informação — por isso `md:hidden`.
  
                Mas quando NÃO há lateral (configurações, administração, criar
                espaço) eles precisam voltar, senão a tela fica sem marca e sem
                nenhum caminho de volta para o espaço: era preciso o botão
                "voltar" do browser para sair de Configurações. */}
            <div className={cn('flex min-w-0 items-center gap-2', hasNav && 'md:hidden')}>
              <Link
                href="/"
                aria-label="Ir para o início"
                className="flex items-center gap-2 rounded-md"
              >
                <BrandMark />
                {!hasNav && (
                  <span className="text-[0.9375rem] font-semibold tracking-tight">Fina</span>
                )}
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
            hasNav && 'pb-28 md:pb-10',
          )}
        >
          {children}
        </main>
      </div>

      {/* --------------------------------------------- barra de baixo (celular) */}
      {hasNav && (
        <>
          {newTransactionHref && (
            <Link
              href={newTransactionHref}
              aria-label="Novo lançamento"
              className="bg-primary text-primary-foreground shadow-raised fixed right-4 bottom-20 z-30 flex size-13 items-center justify-center rounded-full transition-transform active:scale-95 md:hidden"
            >
              <Plus className="size-6" aria-hidden />
            </Link>
          )}

          {moreOpen && (
            <>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setMoreOpen(false)}
                className="animate-fade-in fixed inset-0 z-20 bg-black/50 backdrop-blur-[2px] md:hidden"
              />
              <nav
                aria-label="Mais destinos"
                className="border-border bg-card animate-slide-from-bottom fixed inset-x-0 bottom-16 z-30 grid grid-cols-3 gap-1 border-t p-3 md:hidden"
              >
                {items.slice(MOBILE_SLOTS).map(({ href, label, icon: Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    aria-current={href === activeHref ? 'page' : undefined}
                    className={cn(
                      'flex flex-col items-center gap-1.5 rounded-lg py-3 text-xs',
                      href === activeHref
                        ? 'bg-primary-soft text-primary font-medium'
                        : 'text-muted-foreground',
                    )}
                  >
                    <Icon className="size-5" />
                    {label}
                  </Link>
                ))}
              </nav>
            </>
          )}

          <nav className="border-border bg-card/95 fixed inset-x-0 bottom-0 z-30 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden">
            <div className="mx-auto flex h-16 max-w-2xl">
              {items.slice(0, MOBILE_SLOTS).map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={href === activeHref ? 'page' : undefined}
                  className={cn(
                    'flex flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] transition-colors',
                    href === activeHref ? 'text-primary font-medium' : 'text-muted-foreground',
                  )}
                >
                  <Icon className="size-5" />
                  {label}
                </Link>
              ))}

              {items.length > MOBILE_SLOTS && (
                <button
                  type="button"
                  onClick={() => setMoreOpen((open) => !open)}
                  aria-expanded={moreOpen}
                  className={cn(
                    'flex flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] transition-colors',
                    // A gaveta acende quando o destino atual está DENTRO dela:
                    // sem isso, quem está em Relatórios não veria nada aceso.
                    items.slice(MOBILE_SLOTS).some((item) => item.href === activeHref)
                      ? 'text-primary font-medium'
                      : 'text-muted-foreground',
                  )}
                >
                  <MoreHorizontal className="size-5" />
                  Mais
                </button>
              )}
            </div>
          </nav>
        </>
      )}
    </div>
  );
}

/**
 * A marca.
 *
 * Um "F" num quadrado com a cor primária. Não é um logotipo — é o mínimo para
 * que o canto superior esquerdo pareça um produto e não um texto solto, que
 * era exatamente o que estava lá.
 */
function BrandMark() {
  return (
    <span
      aria-hidden
      className="bg-primary text-primary-foreground flex size-7 shrink-0 items-center justify-center rounded-lg text-sm font-bold"
    >
      F
    </span>
  );
}
