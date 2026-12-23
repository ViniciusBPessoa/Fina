'use client';

/**
 * Atalhos de teclado (§11).
 *
 * A regra que vale para todos: **um atalho nunca dispara enquanto a pessoa
 * está digitando.** Sem essa guarda, escrever "Nubank" na descrição de um
 * lançamento abriria a busca no "b" e o formulário de novo lançamento no "n" —
 * e o texto digitado se perderia. É por isso que a checagem de foco vem antes
 * de qualquer outra coisa.
 *
 * Nenhum atalho usa Ctrl ou Cmd: eles pertencem ao browser, e tomá-los de
 * volta quebra copiar, colar e recarregar dentro da própria aplicação.
 */

import { useEffect } from 'react';
import { isModalOpen } from '@/lib/use-modal';

export interface Shortcut {
  /** A tecla, em minúscula. `?` e `/` contam como estão. */
  key: string;
  label: string;
  run: () => void;
}

/** `true` quando o foco está num campo de texto ou num elemento editável. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable ||
    // Um `role="textbox"` também recebe texto, mesmo sem ser `<input>`.
    target.getAttribute('role') === 'textbox'
  );
}

export function useShortcuts(shortcuts: readonly Shortcut[], enabled = true): void {
  useEffect(() => {
    if (!enabled) return;

    function onKeyDown(event: KeyboardEvent) {
      // Modificador pressionado é atalho do browser ou do sistema, não nosso.
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTyping(event.target)) return;

      const match = shortcuts.find((shortcut) => shortcut.key === event.key.toLowerCase());
      if (!match) return;
      // Com um painel aberto, "l" levaria embora um formulário pela metade.
      if (isModalOpen() && match.key !== '?') return;

      event.preventDefault();
      match.run();
    }

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [shortcuts, enabled]);
}
