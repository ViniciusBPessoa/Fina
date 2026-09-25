'use client';

/**
 * Campo de dinheiro.
 *
 * O estado é o TEXTO que a pessoa digitou; o valor em centavos sai dele por
 * `parseAmountToCents`, o mesmo utilitário que o back usa (§11). Guardar o
 * número e reformatar a cada tecla brigaria com quem está no meio de digitar
 * "1.2" para chegar em "1.234,56".
 *
 * A conversão nunca passa por `float`: "1.234,56" vira 123456 direto.
 */

import { forwardRef, useId, useRef, useState } from 'react';
import { MoneyError, formatCentsPlain, parseAmountToCents } from '@fina/utils';
import { cn } from '@/lib/utils';

interface MoneyInputProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange'
> {
  label?: string;
  error?: string;
  hint?: string;
  valueCents: number | null;
  onValueChange: (cents: number | null) => void;
}

export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(function MoneyInput(
  { label, error, hint, valueCents, onValueChange, className, id, ...props },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  const [text, setText] = useState(() => (valueCents === null ? '' : formatCentsPlain(valueCents)));

  /**
   * O último valor que ESTE campo emitiu.
   *
   * Sem esta referência não dá para distinguir "o pai devolveu o que acabei de
   * digitar" de "o pai trocou o valor por fora" (limpar filtros, abrir outro
   * registro). Reformatar no primeiro caso reescreveria o texto no meio da
   * digitação: quem digita "12" veria "12,00" aparecer sob o cursor.
   */
  const emitted = useRef<number | null>(valueCents);

  if (valueCents !== emitted.current) {
    emitted.current = valueCents;
    setText(valueCents === null ? '' : formatCentsPlain(valueCents));
  }

  function emit(cents: number | null) {
    emitted.current = cents;
    onValueChange(cents);
  }

  function onChange(raw: string) {
    setText(raw);
    if (raw.trim() === '') {
      emit(null);
      return;
    }
    try {
      emit(parseAmountToCents(raw));
    } catch (err) {
      // Texto ainda incompleto ("1.", "-") não é erro: o campo só não produz
      // valor até virar um número de verdade.
      if (!(err instanceof MoneyError)) throw err;
      emit(null);
    }
  }

  /** Ao sair do campo, normaliza para a forma canônica: 1234,5 → 1.234,50 */
  function onBlur() {
    if (valueCents !== null) setText(formatCentsPlain(valueCents));
  }

  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={inputId} className="text-sm font-medium">
          {label}
        </label>
      )}
      <div className="relative">
        <span className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm">
          R$
        </span>
        <input
          ref={ref}
          id={inputId}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          aria-invalid={error ? true : undefined}
          className={cn(
            'border-input bg-card h-10 w-full rounded-md border pr-3 pl-9 text-sm tabular-nums',
            'focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none',
            error && 'border-expense',
            className,
          )}
          {...props}
        />
      </div>
      {error && (
        <p className="text-expense text-xs" role="alert">
          {error}
        </p>
      )}
      {!error && hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
});
