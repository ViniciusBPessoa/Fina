import { cn } from '@/lib/utils';

/** Em que pé está um valor. É a pergunta que o Fina responde em toda tela. */
export type State =
  'confirmed' | 'planned' | 'postponed' | 'overdue' | 'estimated' | 'unestimated' | 'skipped';

/**
 * Como cada estado se chama e se escreve, num lugar só: o Início, o Extrato, a
 * grade, as faturas e o painel dizem a mesma coisa do mesmo jeito.
 *
 * Nenhum depende de cor. Quem mudar a forma de um estado muda aqui.
 */
export const STATES: Record<State, { label: string; className: string }> = {
  confirmed: { label: 'confirmado', className: 'font-bold' },
  planned: { label: 'previsto', className: '' },
  postponed: { label: 'adiado', className: '' },
  overdue: { label: 'atrasado', className: 'overdue' },
  estimated: { label: 'estimado', className: 'italic' },
  unestimated: { label: 'a estimar', className: 'italic text-muted-foreground' },
  skipped: { label: 'não vai acontecer', className: 'line-through text-muted-foreground' },
};

/** Um nome ou um valor escrito no estado em que está. */
export function InState({
  state,
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { state: State }) {
  return <span className={cn(STATES[state].className, className)} {...props} />;
}
