'use client';

import { forwardRef, useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Field, controlClass, describedBy, type FieldProps } from './field';

interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'className'>, FieldProps {
  className?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, error, hint, className, id, children, ...props },
  ref,
) {
  const generatedId = useId();
  const selectId = id ?? generatedId;

  return (
    <Field id={selectId} label={label} error={error} hint={hint} className={className}>
      <div className="relative">
        <select
          ref={ref}
          id={selectId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(selectId, error, hint)}
          className={cn(
            controlClass,
            // `appearance-none` e uma seta desenhada por nós: a nativa do Windows é
            // um triângulo num quadrado com borda própria, e o campo aqui não tem
            // caixa. As opções abertas são pintadas pelo sistema, que precisa do
            // fundo dito por extenso no tema escuro.
            'cursor-pointer appearance-none truncate pr-7 [&>*]:bg-background',
            error && 'border-danger',
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown className="text-muted-foreground pointer-events-none absolute top-1/2 right-0 size-4 -translate-y-1/2" />
      </div>
    </Field>
  );
});
