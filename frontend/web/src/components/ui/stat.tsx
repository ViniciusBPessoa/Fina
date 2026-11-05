import { cn } from '@/lib/utils';

type Tone = 'neutral' | 'income' | 'expense' | 'auto';

/**
 * Um número com nome — patrimônio, entrou no mês, saldo do período.
 *
 * Existe porque esse arranjo (rótulo pequeno em cima, valor grande no meio,
 * comparação pequena embaixo) estava escrito à mão em sete lugares, com sete
 * tamanhos de fonte diferentes. Num painel, números que deveriam se comparar
 * entre si não podem ter alturas de linha distintas: o olho compara o tamanho
 * antes de ler o valor.
 *
 * `tone="auto"` pinta pelo sinal — negativo em vermelho, o resto neutro. É o
 * que quase todo saldo quer, e deixá-lo explícito em cada chamada só criava
 * oportunidade de esquecer.
 */
export function Stat({
  label,
  value,
  hint,
  tone = 'neutral',
  negative,
  icon: Icon,
  size = 'md',
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: Tone;
  /** Para `tone="auto"`: o valor é negativo? */
  negative?: boolean;
  icon?: React.ComponentType<{ className?: string }>;
  size?: 'md' | 'lg';
  className?: string;
}) {
  const color =
    tone === 'income'
      ? 'text-income'
      : tone === 'expense'
        ? 'text-expense'
        : tone === 'auto' && negative
          ? 'text-expense'
          : 'text-foreground';

  return (
    <div className={cn('min-w-0', className)}>
      <div className="text-muted-foreground flex items-center gap-1.5 text-[0.8125rem] font-medium">
        {Icon && <Icon className="size-3.5 shrink-0" aria-hidden />}
        <span className="truncate">{label}</span>
      </div>
      <p
        className={cn(
          'numeral mt-1.5 font-bold',
          size === 'lg' ? 'text-[2rem] leading-9' : 'text-[1.375rem] leading-8',
          color,
        )}
      >
        {value}
      </p>
      {hint && <div className="text-muted-foreground mt-1 text-[0.8125rem]">{hint}</div>}
    </div>
  );
}
