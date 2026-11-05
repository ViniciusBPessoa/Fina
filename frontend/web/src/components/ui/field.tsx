'use client';

/**
 * A moldura comum de todo campo: rótulo, o campo, e o erro ou a dica embaixo.
 *
 * Estava copiada em `input.tsx`, `select.tsx`, `textarea.tsx` e
 * `money-input.tsx` — quatro cópias que já tinham divergido no espaçamento e
 * no tamanho do rótulo. Um formulário com um `Input` ao lado de um `Select`
 * saía com os dois rótulos em alturas diferentes.
 */

import { cn } from '@/lib/utils';

export interface FieldProps {
  label?: string;
  error?: string;
  hint?: string;
  className?: string;
}

/** As classes do controle em si, compartilhadas por input, select e textarea. */
export const controlClass =
  'border-input bg-card w-full rounded-md border px-3.5 text-sm transition-colors ' +
  'placeholder:text-muted-foreground/70 ' +
  'hover:border-muted-foreground/40 focus-visible:border-ring ' +
  'disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60';

export function Field({
  id,
  label,
  error,
  hint,
  className,
  children,
}: FieldProps & { id: string; children: React.ReactNode }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {label && (
        <label htmlFor={id} className="text-foreground block text-[0.8125rem] font-medium">
          {label}
        </label>
      )}
      {children}
      {error && (
        <p id={`${id}-error`} className="text-expense text-xs" role="alert">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={`${id}-hint`} className="text-muted-foreground text-xs leading-4">
          {hint}
        </p>
      )}
    </div>
  );
}

/** O `aria-describedby` do controle: o erro tem precedência sobre a dica. */
export function describedBy(id: string, error?: string, hint?: string): string | undefined {
  if (error) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
}
