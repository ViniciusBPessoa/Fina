import { cn } from '@/lib/utils';

type Tone = 'neutral' | 'income' | 'expense' | 'muted' | 'warning';

const tones: Record<Tone, string> = {
  neutral: 'border-border bg-muted text-foreground',
  income: 'border-income/40 bg-income/10 text-income',
  expense: 'border-expense/40 bg-expense/10 text-expense',
  muted: 'border-border bg-transparent text-muted-foreground',
  // `warning` usa o token âmbar que já existia para "alerta" (§globals.css).
  // Entrou na etapa 4, para a ocorrência ADIADA: ela não é boa nem ruim, é um
  // estado de atenção, e pintá-la de verde ou vermelho daria juízo errado.
  warning: 'border-warning/40 bg-warning/10 text-warning',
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
