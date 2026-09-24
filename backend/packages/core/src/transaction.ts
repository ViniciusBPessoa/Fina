/**
 * O invólucro de toda escrita (§4.6).
 *
 * `withTransaction` existe para que nenhum caso de uso precise lembrar de abrir
 * a transação — e para que a revisão de código consiga ver, de relance, que a
 * entidade, a auditoria e o outbox estão no mesmo bloco.
 */

import type { PrismaTx } from '@fina/db';
import type { Ctx, TxCtx } from './ctx';

export async function withTransaction<T>(
  ctx: Ctx,
  fn: (txCtx: TxCtx) => Promise<T>,
): Promise<T> {
  return ctx.prisma.$transaction(async (tx: PrismaTx) => fn({ ...ctx, tx }));
}

/**
 * Idempotência de consumer (§9.3).
 *
 * O registro em `ProcessedEvent` entra na MESMA transação do efeito. Se o
 * evento chegar de novo — e com *at-least-once* ele vai chegar —, a inserção
 * conflita, a função devolve `false` e o consumer só dá `ack`.
 *
 * É isto que torna seguro reprocessar a DLQ (UC-133).
 */
export async function processOnce<T>(
  ctx: Ctx,
  consumer: string,
  eventId: string,
  effect: (txCtx: TxCtx) => Promise<T>,
): Promise<{ processed: boolean; result?: T }> {
  try {
    const result = await withTransaction(ctx, async (txCtx) => {
      await txCtx.tx.processedEvent.create({ data: { consumer, eventId } });
      return effect(txCtx);
    });
    return { processed: true, result };
  } catch (error) {
    if (isUniqueViolation(error)) return { processed: false };
    throw error;
  }
}

/** `P2002` do Prisma: violação de unique. */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

/** `P2003`: violação de chave estrangeira. */
export function isForeignKeyViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2003'
  );
}
