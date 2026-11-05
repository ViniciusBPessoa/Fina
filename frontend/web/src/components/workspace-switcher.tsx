'use client';

import { useParams, useRouter } from 'next/navigation';
import { Check, ChevronsUpDown, Plus, Settings } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useWorkspaces } from '@/features/workspaces/api';
import { cn } from '@/lib/utils';

/** Os itens do rodapé do menu, que não são espaços mas ações sobre eles. */
const acaoClass =
  'hover:bg-accent text-muted-foreground hover:text-foreground flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors';

/**
 * UC-015. Trocar de espaço é navegar: o destino é `/w/{id}`.
 *
 * O espaço atual sai da URL, e não do `WorkspaceProvider`: o seletor vive no
 * cabeçalho, que está ACIMA de `/w/[wsId]` na árvore de layouts, e lá o
 * contexto ainda não existe. Lendo o contexto, ele mostrava "Escolher espaço"
 * mesmo com um espaço aberto na tela.
 *
 * "Configurações do espaço" mora AQUI, e não no menu lateral, por dois
 * motivos. O primeiro é que a tela de destino — renomear, membros, convites,
 * apagar — trata do espaço como objeto, e não do dinheiro dentro dele; posta
 * entre "Relatórios" e "Categorias" ela desmancharia o agrupamento por tarefa
 * que o resto da navegação segue. O segundo é que este menu é o único lugar
 * presente nos dois formatos: no desktop ele encabeça a lateral, no celular
 * vai para o cabeçalho — a lateral não existe lá.
 *
 * Antes disto a tela era ÓRFÃ: nenhum link em lugar nenhum apontava para
 * `/w/{id}/workspace`, e as quatro funções que só ela oferece só eram
 * alcançáveis digitando o endereço na barra do navegador.
 */
export function WorkspaceSwitcher() {
  const router = useRouter();
  const params = useParams<{ wsId?: string }>();
  const { data: workspaces } = useWorkspaces();
  const [open, setOpen] = useState(false);

  const current = workspaces?.find((w) => w.id === params?.wsId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!workspaces || workspaces.length === 0) return null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        // Largura cheia porque agora ele mora no topo da barra lateral, e não
        // no cabeçalho: ali ele é o cabeçalho do espaço, não um item solto.
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-current/15 px-3 py-2 text-sm font-semibold transition-colors hover:bg-current/5"
      >
        <span className="truncate">{current?.name ?? 'Escolher espaço'}</span>
        <ChevronsUpDown className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
      </button>

      {open && (
        <>
          {/* Fecha ao clicar fora, sem biblioteca de popover */}
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />
          <div
            role="menu"
            className="border-border bg-card text-foreground shadow-overlay animate-slide-up absolute left-0 z-20 mt-1.5 w-64 overflow-hidden rounded-2xl border p-2"
          >
            <p className="eyebrow px-2.5 pt-1 pb-1.5">Espaços</p>
            {workspaces.map((ws) => (
              <button
                key={ws.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  router.push(`/w/${ws.id}`);
                }}
                className={cn(
                  'hover:bg-accent flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-sm transition-colors',
                  ws.id === current?.id && 'text-primary-ink font-semibold',
                )}
              >
                <span className="truncate">{ws.name}</span>
                {ws.id === current?.id && <Check className="size-4 shrink-0" />}
              </button>
            ))}

            <div className="border-border mt-1.5 space-y-0.5 border-t pt-1.5">
              {/* Só com um espaço aberto: fora de `/w/[wsId]` não há o que
                  configurar, e o item levaria a uma rota sem id. */}
              {current && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    router.push(`/w/${current.id}/workspace`);
                  }}
                  className={acaoClass}
                >
                  <Settings className="size-4" />
                  Configurações do espaço
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  router.push('/workspaces/novo');
                }}
                className={acaoClass}
              >
                <Plus className="size-4" />
                Criar espaço
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
