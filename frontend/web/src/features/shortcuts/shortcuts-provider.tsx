'use client';

/**
 * Os atalhos globais e a ajuda que os lista (§11).
 *
 * Vive no layout da área autenticada, como o SSE: um registro por aba, que
 * sobrevive à navegação. Montá-los por tela faria cada atalho existir só onde
 * alguém se lembrou de colocá-lo.
 *
 * O `?` que abre a lista é o que torna o resto descobrível. Um atalho que
 * ninguém sabe que existe não é um atalho — é um comportamento inesperado
 * quando alguém encosta no teclado.
 */

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useShortcuts, type Shortcut } from './use-shortcuts';

export function ShortcutsProvider({ wsId, enabled }: { wsId?: string; enabled: boolean }) {
  const router = useRouter();
  const [helpOpen, setHelpOpen] = useState(false);

  const shortcuts = useMemo<Shortcut[]>(() => {
    const go = (path: string) => () => router.push(path);

    const inWorkspace: Shortcut[] = wsId
      ? [
          { key: 'n', label: 'Novo lançamento', run: go(`/w/${wsId}/transacoes?novo=1`) },
          { key: 'l', label: 'Ir para Lançamentos', run: go(`/w/${wsId}/transacoes`) },
          { key: 'i', label: 'Ir para Início', run: go(`/w/${wsId}`) },
          { key: 'p', label: 'Ir para Previsão', run: go(`/w/${wsId}/previsao`) },
          { key: 'o', label: 'Ir para Orçamentos', run: go(`/w/${wsId}/orcamentos`) },
          { key: 'r', label: 'Ir para Relatórios', run: go(`/w/${wsId}/relatorios`) },
          { key: 'c', label: 'Ir para Cartões', run: go(`/w/${wsId}/cartoes`) },
        ]
      : [];

    return [
      ...inWorkspace,
      { key: '?', label: 'Mostrar esta lista', run: () => setHelpOpen((open) => !open) },
    ];
  }, [router, wsId]);

  useShortcuts(shortcuts, enabled);

  return (
    <Dialog
      open={helpOpen}
      onClose={() => setHelpOpen(false)}
      title="Atalhos de teclado"
      footer={<Button onClick={() => setHelpOpen(false)}>Fechar</Button>}
    >
      <p className="text-muted-foreground">
        Funcionam fora dos campos de texto — digitar continua sendo digitar.
      </p>
      <dl className="mt-3 space-y-1.5">
        {shortcuts.map((shortcut) => (
          <div key={shortcut.key} className="flex items-baseline justify-between gap-3">
            <dt>
              <kbd className="border-border bg-muted rounded border px-1.5 py-0.5 font-mono text-xs">
                {shortcut.key}
              </kbd>
            </dt>
            <dd className="text-muted-foreground flex-1 text-right">{shortcut.label}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
