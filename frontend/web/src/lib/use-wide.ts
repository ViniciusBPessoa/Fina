'use client';

import { useSyncExternalStore } from 'react';

/** O mesmo ponto de `--breakpoint-desk` (globals.css). */
const WIDE = '(min-width: 68.75rem)';

/**
 * Para a tela que tem dois desenhos, e não um que se adapta. Escondê-los com CSS
 * montaria os dois, com cada formulário em dobro para quem navega por teclado ou
 * por leitor de tela.
 */
export function useWide(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}
