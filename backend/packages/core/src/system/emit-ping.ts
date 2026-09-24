/**
 * Caso de uso de ping — ETAPA 1.
 *
 * Não tem valor de negócio: existe para provar, de ponta a ponta, o caminho que
 * TODA escrita vai usar daqui para frente (§9.3):
 *
 *   api → core → $transaction { Outbox } → commit
 *       → OutboxRelay → NATS/JetStream → worker → ProcessedEvent → efeito
 *
 * Se este caminho está de pé, a fundação está de pé.
 */

import { SysPing } from '@fina/events';
import type { Ctx } from '../ctx';
import { outbox } from '../outbox';
import { withTransaction } from '../transaction';

export interface EmitPingInput {
  message: string;
  origin: string;
}

export async function emitPing(ctx: Ctx, input: EmitPingInput): Promise<{ eventId: string }> {
  return withTransaction(ctx, async (txCtx) => {
    const eventId = await outbox(txCtx.tx, SysPing, input, ctx);
    return { eventId };
  });
}
