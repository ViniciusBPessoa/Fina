import { formatCents } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Um valor em dinheiro na tela.
 *
 * Todo número de dinheiro passa por aqui, e não por `formatCents` solto, por
 * um motivo só: o `data-money`. É ele que o modo "ocultar valores" procura
 * (`globals.css`), e um valor formatado fora deste componente continuaria à
 * mostra com o olho fechado.
 *
 * `signed` escreve o sinal pelo tipo do lançamento — `+` para entrada, `−`
 * (o sinal de menos tipográfico, não o hífen) para saída —, que é como a
 * pessoa lê um extrato.
 */
export function Money({
  cents,
  currency = 'BRL',
  signed,
  className,
}: {
  cents: number;
  currency?: string;
  /** Escreve o sinal pela direção: `+` para entrada, `−` para saída. */
  signed?: 'INCOME' | 'EXPENSE' | 'TRANSFER';
  className?: string;
}) {
  const text =
    signed === 'INCOME'
      ? `+${formatCents(cents, currency)}`
      : signed === 'EXPENSE'
        ? `−${formatCents(cents, currency)}`
        : formatCents(cents, currency);

  return (
    <span data-money className={cn('tabular-nums', className)}>
      {text}
    </span>
  );
}
