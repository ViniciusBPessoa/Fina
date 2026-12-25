'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

/** O mesmo ponto de `--breakpoint-desk` (globals.css). */
const WIDE = '(min-width: 68.75rem)';

/**
 * O Início tem dois desenhos, e não um que se adapta: no computador o rio corre
 * deitado, no celular ele desce pela margem. Escondê-los com CSS montaria os
 * dois, com cada formulário em dobro para quem navega por teclado ou por leitor.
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

/** A largura de um elemento, em px. Zero até ele existir. */
export function useWidth(): [(element: HTMLElement | null) => void, number] {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return [setElement, width];
}
