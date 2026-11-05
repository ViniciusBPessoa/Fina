import { cn } from '@/lib/utils';

type Tone = 'neutral' | 'income' | 'expense' | 'muted' | 'warning' | 'primary';

/**
 * As etiquetas usavam `bg-income/10` — a cor do texto a dez por cento de
 * opacidade sobre o que estivesse atrás. Sobre o cinza da página isso dava um
 * bege sujo, e sobre o cartão branco dava outra cor: a mesma etiqueta mudava de
 * tom conforme o lugar. Agora cada fundo é um token próprio, escolhido para a
 * superfície em que a etiqueta aparece, e a borda saiu — o preenchimento
 * sozinho já a separa, e sem a borda ela fica mais leve no meio do texto.
 */
const tones: Record<Tone, string> = {
  neutral: 'bg-muted text-foreground',
  income: 'bg-income-soft text-income',
  expense: 'bg-expense-soft text-expense',
  muted: 'bg-transparent text-muted-foreground ring-border ring-1 ring-inset',
  // `warning` usa o token âmbar que já existia para "alerta" (§globals.css).
  // Entrou na etapa 4, para a ocorrência ADIADA: ela não é boa nem ruim, é um
  // estado de atenção, e pintá-la de verde ou vermelho daria juízo errado.
  warning: 'bg-warning-soft text-warning',
  primary: 'bg-primary-soft text-primary-ink',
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
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}
