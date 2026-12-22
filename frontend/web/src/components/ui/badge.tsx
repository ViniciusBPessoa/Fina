import { cn } from '@/lib/utils';

type Tone = 'neutral' | 'strong' | 'warning' | 'danger';

const tones: Record<Tone, string> = {
  neutral: 'text-muted-foreground',
  strong: 'text-foreground font-semibold',
  // O que pede atenção leva o mesmo sublinhado ondulado do atraso: em escala de
  // cinza, a cor sozinha não diria nada.
  warning: 'text-warning overdue',
  danger: 'text-danger font-semibold',
};

/**
 * Uma palavra de estado ao lado de um nome: "pausado", "arquivada", "provável".
 *
 * Não tem fundo nem borda. Numa lista de letra, uma pílula colorida por linha
 * vira a primeira coisa que se vê, e o que interessa é o nome e o valor.
 */
export function Badge({
  tone = 'neutral',
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn('text-xs font-normal whitespace-nowrap', tones[tone], className)}
      {...props}
    />
  );
}
