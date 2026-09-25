/**
 * O evento de transação, num lugar só (§9.2).
 *
 * Toda escrita financeira passa por aqui, e por isso o evento nunca fica para
 * trás quando um caso de uso novo aparece: criar, editar, apagar, restaurar,
 * reconciliar e o lote publicam pela mesma função, dentro da transação que
 * gravou o dado (§9.3).
 */

import { TransactionCreated, TransactionDeleted, TransactionUpdated } from '@fina/events';
import type { TxCtx } from '../ctx';
import { outbox } from '../outbox';

export type TransactionAction = 'created' | 'updated' | 'deleted';

export interface TransactionChange {
  transactionIds: string[];
  /** Contas tocadas, incluindo a de destino de uma transferência. */
  accountIds?: Array<string | null | undefined>;
  categoryIds?: Array<string | null | undefined>;
  /** Meses de competência (`YYYY-MM`) — o que o alerta de orçamento recalcula. */
  months?: string[];
  bulk?: boolean;
}

const DEFINITIONS = {
  created: TransactionCreated,
  updated: TransactionUpdated,
  deleted: TransactionDeleted,
} as const;

/** Remove nulos e repetidos: o payload é uma lista de chaves, não um histórico. */
function clean(values: Array<string | null | undefined> = []): string[] {
  return [...new Set(values.filter((v): v is string => typeof v === 'string' && v.length > 0))];
}

export async function emitTransactionEvent(
  ctx: TxCtx,
  action: TransactionAction,
  change: TransactionChange,
): Promise<string> {
  return outbox(
    ctx.tx,
    DEFINITIONS[action],
    {
      transactionIds: change.transactionIds,
      accountIds: clean(change.accountIds),
      categoryIds: clean(change.categoryIds),
      months: [...new Set(change.months ?? [])],
      bulk: change.bulk ?? false,
    },
    ctx,
  );
}
