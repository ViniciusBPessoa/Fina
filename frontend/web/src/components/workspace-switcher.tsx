'use client';

import { useParams, useRouter } from 'next/navigation';
import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useWorkspaces } from '@/features/workspaces/api';
import { cn } from '@/lib/utils';

/**
 * UC-015. Trocar de espaço é navegar: o destino é `/w/{id}`.
 *
 * O espaço atual sai da URL, e não do `WorkspaceProvider`: o seletor vive no
 * cabeçalho, que está ACIMA de `/w/[wsId]` na árvore de layouts, e lá o
 * contexto ainda não existe. Lendo o contexto, ele mostrava "Escolher espaço"
 * mesmo com um espaço aberto na tela.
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
        className="hover:bg-accent border-border flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-sm font-medium transition-colors"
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
            className="border-border bg-card shadow-overlay animate-slide-up absolute left-0 z-20 mt-1.5 w-60 overflow-hidden rounded-xl border p-1.5"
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
                  'hover:bg-accent flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors',
                  ws.id === current?.id && 'text-primary font-medium',
                )}
              >
                <span className="truncate">{ws.name}</span>
                {ws.id === current?.id && <Check className="size-4 shrink-0" />}
              </button>
            ))}

            <div className="border-border mt-1.5 border-t pt-1.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  router.push('/workspaces/novo');
                }}
                className="hover:bg-accent text-muted-foreground hover:text-foreground flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors"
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
