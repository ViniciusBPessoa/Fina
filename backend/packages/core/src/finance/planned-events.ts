/**
 * Os eventos do planejamento, num lugar só (§9.2) — mesmo motivo do
 * `transaction-events.ts`: o evento nunca fica para trás quando um caso de uso
 * novo aparece, porque todos passam por aqui.
 */

import {
  PlannedItemChanged,
  PlannedOccurrenceConfirmed,
  PlannedOccurrenceDue,
  PlannedOccurrenceOverdue,
} from '@fina/events';
import type { TxCtx } from '../ctx';
import { outbox } from '../outbox';

export type PlannedItemAction = 'created' | 'updated' | 'paused' | 'deleted' | 'overrides';

export async function emitPlannedItemChanged(
  ctx: TxCtx,
  action: PlannedItemAction,
  plannedItemIds: string[],
): Promise<string> {
  return outbox(ctx.tx, PlannedItemChanged, { plannedItemIds, action }, ctx);
}

export interface ConfirmedEvent {
  plannedItemId: string;
  itemName: string;
  occurrenceDate: string;
  transactionId: string;
  amountCents: number;
  plannedAmountCents: number;
  accountId: string;
  categoryId: string;
  month: string;
  automatic: boolean;
}

export async function emitOccurrenceConfirmed(ctx: TxCtx, data: ConfirmedEvent): Promise<string> {
  return outbox(ctx.tx, PlannedOccurrenceConfirmed, data, ctx);
}

export interface ReminderOccurrence {
  plannedItemId: string;
  itemName: string;
  occurrenceDate: string;
  date: string;
  amountCents: number;
  type: 'INCOME' | 'EXPENSE';
}

/** UC-087. Um evento por workspace, com a lista — não um por ocorrência. */
export async function emitOccurrenceReminder(
  ctx: TxCtx,
  kind: 'due' | 'overdue',
  occurrences: ReminderOccurrence[],
): Promise<string> {
  const definition = kind === 'due' ? PlannedOccurrenceDue : PlannedOccurrenceOverdue;
  return outbox(ctx.tx, definition, { occurrences }, ctx);
}
