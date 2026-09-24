/**
 * Outbox transacional (§9.3).
 *
 * O evento é gravado na MESMA transação da escrita. Só depois do commit o
 * relay publica no NATS. Isso elimina os dois defeitos clássicos de publicar
 * direto: evento de um dado que deu rollback, e dado gravado cujo evento se
 * perdeu porque o broker estava fora.
 */

import { type Prisma, type PrismaClient, type PrismaTx } from '@fina/db';
import {
  createEnvelope,
  subjectOf,
  type EventDefinition,
  type EventEnvelope,
  type PayloadOf,
} from '@fina/events';
import type { Ctx } from './ctx';

/**
 * Enfileira um evento. Chamado dentro da transação do caso de uso, logo depois
 * da escrita e da auditoria.
 *
 * O payload é validado aqui: evento malformado falha em quem publicou, com a
 * mensagem do Zod, e não três serviços adiante.
 */
export async function outbox<D extends EventDefinition>(
  tx: PrismaTx,
  definition: D,
  data: PayloadOf<D>,
  ctx: Ctx,
): Promise<string> {
  const payload = definition.schema.parse(data) as unknown;

  const subject = subjectOf(definition, {
    workspaceId: ctx.workspaceId,
    userId: ctx.actorId,
  });

  const envelope = createEnvelope(subject, payload, {
    workspaceId: ctx.workspaceId,
    userId: ctx.actorId,
    requestId: ctx.requestId,
  });

  await tx.outbox.create({
    data: {
      id: envelope.id,
      subject: envelope.subject,
      payload: envelope as unknown as Prisma.InputJsonValue,
    },
  });

  return envelope.id;
}

export interface PendingEvent {
  id: string;
  subject: string;
  envelope: EventEnvelope;
  attempts: number;
}

/**
 * Pega um lote de eventos pendentes para publicar.
 *
 * `FOR UPDATE SKIP LOCKED` é o que permite N réplicas da API rodando o relay ao
 * mesmo tempo sem publicar duplicado: quem chegou primeiro trava a linha, os
 * outros pulam para a próxima em vez de esperar.
 */
export async function claimPendingOutbox(
  prisma: PrismaClient,
  limit = 100,
  olderThanMs = 0,
): Promise<PendingEvent[]> {
  const cutoff = new Date(Date.now() - olderThanMs);

  const rows = await prisma.$queryRaw<
    Array<{ id: string; subject: string; payload: unknown; attempts: number }>
  >`
    SELECT "id", "subject", "payload", "attempts"
    FROM "Outbox"
    WHERE "publishedAt" IS NULL
      AND "createdAt" <= ${cutoff}
    ORDER BY "createdAt"
    FOR UPDATE SKIP LOCKED
    LIMIT ${limit}
  `;

  return rows.map((row) => ({
    id: row.id,
    subject: row.subject,
    envelope: row.payload as EventEnvelope,
    attempts: row.attempts,
  }));
}

export async function markOutboxPublished(prisma: PrismaClient, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await prisma.outbox.updateMany({
    where: { id: { in: ids } },
    data: { publishedAt: new Date() },
  });
}

export async function markOutboxFailed(
  prisma: PrismaClient,
  id: string,
  error: unknown,
): Promise<void> {
  await prisma.outbox.update({
    where: { id },
    data: {
      attempts: { increment: 1 },
      lastError: error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500),
    },
  });
}

/** Quantos eventos estão esperando publicação. Vai para o /health e o admin. */
export async function countPendingOutbox(prisma: PrismaClient): Promise<number> {
  return prisma.outbox.count({ where: { publishedAt: null } });
}
