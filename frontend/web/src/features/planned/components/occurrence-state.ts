import type { Occurrence } from '@fina/contracts';
import { today } from '@fina/utils';

export type OccurrenceState =
  'confirmed' | 'overdue' | 'postponed' | 'planned' | 'estimated' | 'unestimated' | 'skipped';

/**
 * O estado de uma ocorrência na letra.
 *
 * Um lugar só, para a grade, a lista do celular e o painel dizerem a mesma coisa
 * do mesmo jeito: negrito aconteceu, redondo é previsto, itálico é estimativa,
 * riscado não vai acontecer, ondulado passou da data. Nenhum depende de cor.
 */
const STATES: Record<OccurrenceState, { label: string; className: string }> = {
  confirmed: { label: 'confirmado', className: 'font-bold' },
  overdue: { label: 'atrasado', className: 'overdue' },
  postponed: { label: 'adiado', className: '' },
  planned: { label: 'previsto', className: '' },
  estimated: { label: 'estimado', className: 'italic' },
  unestimated: { label: 'a estimar', className: 'italic text-muted-foreground' },
  skipped: { label: 'não vai acontecer', className: 'line-through text-muted-foreground' },
};

export function occurrenceState(o: Occurrence): {
  state: OccurrenceState;
  label: string;
  className: string;
} {
  const state: OccurrenceState =
    o.status === 'REALIZED'
      ? 'confirmed'
      : o.status === 'SKIPPED'
        ? 'skipped'
        : o.date < today()
          ? 'overdue'
          : o.estimated && o.amountCents === 0
            ? 'unestimated'
            : o.postponed
              ? 'postponed'
              : o.estimated
                ? 'estimated'
                : 'planned';
  return { state, ...STATES[state] };
}

/** O que a ocorrência vale: o que foi de verdade, se já foi. */
export function occurrenceCents(o: Occurrence): number {
  return o.status === 'REALIZED' ? (o.realizedAmountCents ?? o.amountCents) : o.amountCents;
}
