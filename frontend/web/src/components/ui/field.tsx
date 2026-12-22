'use client';

/**
 * A moldura comum de todo campo: rótulo, o campo, e o erro ou a dica embaixo.
 *
 * Estava copiada em `input.tsx`, `select.tsx`, `textarea.tsx` e
 * `money-input.tsx` — quatro cópias que já tinham divergido no espaçamento e
 * no tamanho do rótulo. Um formulário com um `Input` ao lado de um `Select`
 * saía com os dois rótulos em alturas diferentes.
 */

export interface FieldProps {
  label?: string;
  error?: string;
  hint?: string;
  className?: string;
}

/**
 * As classes do controle em si, compartilhadas por input, select e textarea: uma
 * linha onde se escreve, e não uma caixa. A letra é a do corpo do texto, e nunca
 * menor que 16px, porque abaixo disso o iPhone aproxima a tela ao tocar.
 */
export const controlClass =
  'border-input bg-transparent w-full min-h-[44px] rounded-none border-0 border-b-2 px-0 text-base ' +
  'placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50';

export function Field({
  id,
  label,
  error,
  hint,
  className,
  children,
}: FieldProps & { id: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="text-muted-foreground block text-sm">
          {label}
        </label>
      )}
      {children}
      {error && (
        <p id={`${id}-error`} className="text-danger mt-1 text-sm" role="alert">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={`${id}-hint`} className="text-muted-foreground mt-1 text-sm">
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
