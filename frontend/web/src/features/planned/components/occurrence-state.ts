import type { Occurrence } from '@fina/contracts';
import { today } from '@fina/utils';
import { STATES, type State } from '@/components/ui/state';

/** Em que estado está uma ocorrência. Como ele se escreve mora em `ui/state`. */
export function occurrenceState(o: Occurrence): {
  state: State;
  label: string;
  className: string;
} {
  const state: State =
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
