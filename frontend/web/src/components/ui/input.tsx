'use client';

import { forwardRef, useId } from 'react';
import { cn } from '@/lib/utils';
import { Field, controlClass, describedBy, type FieldProps } from './field';

interface InputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'className'>, FieldProps {
  className?: string;
  /** Ícone à esquerda dentro do campo — busca, moeda, calendário. */
  icon?: React.ComponentType<{ className?: string }>;
}

/**
 * Campo com rótulo e erro juntos.
 *
 * O erro é ligado ao input por `aria-describedby` e `aria-invalid`: sem isso,
 * quem usa leitor de tela ouve "campo de texto" e não descobre o que falhou.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, className, id, icon: Icon, ...props },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <Field id={inputId} label={label} error={error} hint={hint} className={className}>
      <div className="relative">
        {Icon && (
          <Icon className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(inputId, error, hint)}
          className={cn(controlClass, 'h-9.5', Icon && 'pl-9', error && 'border-expense')}
          {...props}
        />
      </div>
    </Field>
  );
});
