import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * Os nomes que `globals.css` acrescenta às escalas do Tailwind. Sem isto o
 * `twMerge` não os reconhece como medida: `min-h-target` e `min-h-12` ficariam os
 * dois na classe, e quem vence seria a ordem do CSS.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: ['target', 'control', 'control-lg'],
      container: [
        'form',
        'settings',
        'short',
        'read',
        'chart',
        'list',
        'wide',
        'shell',
        'sheet',
        'entry',
      ],
      radius: ['control', 'panel'],
      shadow: ['float'],
    },
  },
});

/** Junta classes resolvendo conflitos do Tailwind. Convenção do shadcn/ui. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
