import { formatCentsPlain } from '@fina/utils';
import { formatCents } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Uma frase que já veio pronta com valores dentro, como o corpo de uma
 * notificação: só o dinheiro ganha a marca que o modo "ocultar valores"
 * procura, e o resto da frase continua legível.
 */
export function MoneyText({ children }: { children: string }) {
  return children.split(/([+−-]?\s?R\$\s?[\d.]+(?:,\d{2})?)/).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} data-money>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/**
 * O valor de um previsto, que pode ainda não existir.
 *
 * Um previsto que varia, sem histórico nem valor padrão, chega da API como
 * zero, porque não há o que medir. Escrever "R$ 0,00" afirmaria um valor que
 * ninguém estimou. Zero só pode ser isso: o contrato não aceita previsto de
 * zero real.
 */
export function PlannedMoney({ cents, className, ...props }: React.ComponentProps<typeof Money>) {
  if (cents === 0) {
    return <span className="text-muted-foreground italic">a estimar</span>;
  }
  return <Money cents={cents} className={className} {...props} />;
}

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
 * pessoa lê um extrato. Entrada ganha a cor dela aqui, e em mais nenhum lugar.
 *
 * `plain` tira o "R$". É para o número dentro de uma frase ou de uma grade,
 * onde o cifrão repetido vira ruído e ninguém duvida de que é dinheiro.
 */
export function Money({
  cents,
  currency = 'BRL',
  signed,
  plain,
  className,
}: {
  cents: number;
  currency?: string;
  /** Escreve o sinal pela direção: `+` para entrada, `−` para saída. */
  signed?: 'INCOME' | 'EXPENSE' | 'TRANSFER';
  plain?: boolean;
  className?: string;
}) {
  const amount = (plain ? formatCentsPlain(cents) : formatCents(cents, currency)).replace('-', '−');
  const sign = signed === 'INCOME' ? '+' : signed === 'EXPENSE' ? '−' : '';

  return (
    <span
      data-money
      className={cn('whitespace-nowrap', signed === 'INCOME' && 'text-income', className)}
    >
      {sign}
      {amount}
    </span>
  );
}
