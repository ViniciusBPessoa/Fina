import { cn } from '@/lib/utils';

type Tone = 'primary' | 'income' | 'expense' | 'warning' | 'budget';

/**
 * A barra de progresso do orçamento, da meta e da fatura.
 *
 * `tone="budget"` decide a cor sozinha pela porcentagem — verde até 80, âmbar
 * até 100, vermelho depois. Essa regra estava copiada em quatro telas, e no
 * painel um dos cortes estava em 90 em vez de 80: a mesma situação aparecia
 * verde numa tela e âmbar na outra.
 *
 * A barra passa de 100% sem transbordar (o preenchimento é limitado), mas o
 * número ao lado dela, que quem chama escreve, continua mostrando o valor real
 * — esconder que o orçamento estourou em 140% seria mentir por arredondamento.
 */
export function Progress({
  percent,
  tone = 'primary',
  className,
  label,
}: {
  percent: number;
  tone?: Tone;
  className?: string;
  /** Descrição para leitor de tela, já que a barra sozinha não diz do que é. */
  label?: string;
}) {
  const filled = Math.min(100, Math.max(0, percent));

  const color =
    tone === 'budget'
      ? percent >= 100
        ? 'bg-expense-vivid'
        : percent >= 80
          ? 'bg-warning-vivid'
          : 'bg-income-vivid'
      : tone === 'income'
        ? 'bg-income-vivid'
        : tone === 'expense'
          ? 'bg-expense-vivid'
          : tone === 'warning'
            ? 'bg-warning-vivid'
            : 'bg-primary';

  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(percent)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className={cn('bg-muted h-2 w-full overflow-hidden rounded-full', className)}
    >
      <div
        className={cn('h-full rounded-full transition-[width] duration-500', color)}
        style={{ width: `${filled}%` }}
      />
    </div>
  );
}
