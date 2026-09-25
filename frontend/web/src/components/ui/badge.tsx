import { cn } from '@/lib/utils';

type Tone = 'neutral' | 'income' | 'expense' | 'muted';

const tones: Record<Tone, string> = {
  neutral: 'border-border bg-muted text-foreground',
  income: 'border-income/40 bg-income/10 text-income',
  expense: 'border-expense/40 bg-expense/10 text-expense',
  muted: 'border-border bg-transparent text-muted-foreground',
};

/** Etiqueta pequena: status do lançamento, natureza da categoria, tag. */
export function Badge({
  tone = 'neutral',
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs whitespace-nowrap',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}
