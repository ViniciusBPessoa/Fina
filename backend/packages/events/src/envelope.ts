/**
 * O envelope de todo evento da Fina (§9.2).
 *
 * `data` é validado por um schema Zod próprio de cada subject, declarado no
 * registry. Isso significa que um evento malformado falha na PUBLICAÇÃO, do
 * lado de quem errou, e não três serviços adiante.
 */

import { z } from 'zod';
import { uuidv7 } from '@fina/utils';

export const envelopeSchema = z.object({
  /** UUID v7: ordena por tempo e é a chave de idempotência dos consumers. */
  id: z.string().uuid(),
  subject: z.string().min(1),
  occurredAt: z.string().datetime(),
  workspaceId: z.string().uuid().optional(),
  userId: z.string().uuid().optional(),
  /** Mesmo `X-Request-Id` da chamada HTTP que originou o evento. */
  requestId: z.string().optional(),
  version: z.literal(1),
  data: z.unknown(),
});

export interface EventEnvelope<T = unknown> {
  id: string;
  subject: string;
  occurredAt: string;
  workspaceId?: string;
  userId?: string;
  requestId?: string;
  version: 1;
  data: T;
}

export interface EnvelopeContext {
  workspaceId?: string;
  userId?: string;
  requestId?: string;
  /** Só para teste: fixa o id em vez de gerar. */
  eventId?: string;
  occurredAt?: Date;
}

export function createEnvelope<T>(
  subject: string,
  data: T,
  ctx: EnvelopeContext = {},
): EventEnvelope<T> {
  return {
    id: ctx.eventId ?? uuidv7(),
    subject,
    occurredAt: (ctx.occurredAt ?? new Date()).toISOString(),
    ...(ctx.workspaceId ? { workspaceId: ctx.workspaceId } : {}),
    ...(ctx.userId ? { userId: ctx.userId } : {}),
    ...(ctx.requestId ? { requestId: ctx.requestId } : {}),
    version: 1,
    data,
  };
}

export function encodeEnvelope(envelope: EventEnvelope): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(envelope));
}

export function decodeEnvelope(bytes: Uint8Array): EventEnvelope {
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
  return envelopeSchema.parse(parsed) as EventEnvelope;
}
