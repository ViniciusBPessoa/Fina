import { cn } from '@/lib/utils';
import type { State } from './state';

/** Os dois fios de "aproximadamente". */
const WAVES =
  'M1.5 6.2c2.2-2.6 4.3-2.6 6.5-.6s4.3 2 6.5-.6M1.5 11.4c2.2-2.6 4.3-2.6 6.5-.6s4.3 2 6.5-.6';

/** A palavra e o desenho de cada estado. Sem cor nenhuma os dois continuam dizendo tudo. */
const MARKS: Record<State, { word: string; shape: React.ReactNode }> = {
  confirmed: {
    word: 'já aconteceu',
    shape: (
      <>
        <circle cx="8" cy="8" r="8" fill="currentColor" />
        <path d="M4.4 8.3l2.5 2.5 4.8-5.2" className="stroke-background" />
      </>
    ),
  },
  planned: { word: 'previsto', shape: <circle cx="8" cy="8" r="6.7" stroke="currentColor" /> },
  postponed: {
    word: 'adiado',
    shape: <path d="M8 1.3A6.7 6.7 0 1 1 1.3 8M8 4.5V8l2.6 1.8" stroke="currentColor" />,
  },
  overdue: {
    word: 'atrasado',
    shape: (
      <>
        <path d="M8 .6L15.6 14.6H.4z" fill="currentColor" />
        <path d="M8 5.4v4.4M8 11.4v1.7" className="stroke-background" />
      </>
    ),
  },
  estimated: { word: 'estimado', shape: <path d={WAVES} stroke="currentColor" /> },
  unestimated: { word: 'a estimar', shape: <path d={WAVES} stroke="currentColor" /> },
  skipped: {
    word: 'pulado',
    shape: <path d="M2 3l5 5-5 5M8 3l5 5-5 5" stroke="currentColor" />,
  },
};

/** Só o desenho, para o eixo dos dias. A palavra vai para quem ouve a tela. */
export function StateIcon({ state, className }: { state: State; className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      strokeWidth="1.8"
      aria-hidden
      className={cn('size-4 shrink-0', className)}
    >
      {MARKS[state].shape}
    </svg>
  );
}

/** Em que pé está: o desenho, a palavra e o que mais houver a dizer. */
export function StateMark({
  state,
  children,
  className,
}: {
  state: State;
  /** Depois da palavra: ", 18 dez", " há 7 dias". */
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'flex items-start gap-1.5 text-sm',
        state === 'overdue' ? 'text-warning font-semibold' : 'text-muted-foreground',
        className,
      )}
    >
      <StateIcon state={state} className="mt-[0.1rem]" />
      <span className="min-w-0">
        {MARKS[state].word}
        {children}
      </span>
    </span>
  );
}
