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
import { Field, controlClass, describedBy, type FieldProps } from './field';

interface MoneyInputProps
  extends
    Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'className'>,
    FieldProps {
  className?: string;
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
    <Field id={inputId} label={label} error={error} hint={hint} className={className}>
      <div className="relative">
        <span className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm">
          R$
        </span>
        <input
          ref={ref}
          id={inputId}
          data-money
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(inputId, error, hint)}
          className={cn(controlClass, 'h-9.5 pr-3 pl-9 tabular-nums', error && 'border-expense')}
          {...props}
        />
      </div>
    </Field>
  );
});
