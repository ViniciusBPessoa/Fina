'use client';

import { useParams, useRouter } from 'next/navigation';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { useState } from 'react';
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

  if (!workspaces || workspaces.length === 0) return null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="hover:bg-accent flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium transition"
      >
        {current?.name ?? 'Escolher espaço'}
        <ChevronDown className="size-4 opacity-60" />
      </button>

      {open && (
        <>
          {/* Fecha ao clicar fora, sem biblioteca de popover */}
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />
          <div
            role="menu"
            className="border-border bg-card absolute left-0 z-20 mt-1 w-56 overflow-hidden rounded-md border shadow-lg"
          >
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
                  'hover:bg-accent flex w-full items-center justify-between px-3 py-2 text-left text-sm',
                  ws.id === current?.id && 'bg-accent/50',
                )}
              >
                <span className="truncate">{ws.name}</span>
                {ws.id === current?.id && <Check className="size-4 shrink-0" />}
              </button>
            ))}

            <div className="border-border border-t">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  router.push('/workspaces/novo');
                }}
                className="hover:bg-accent text-muted-foreground flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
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
