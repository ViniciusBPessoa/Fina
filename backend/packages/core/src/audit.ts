/**
 * Auditoria (§6.2): toda mutação grava antes e depois, com quem fez.
 *
 * `audit()` é chamado DENTRO da transação do caso de uso. Não existe caminho em
 * que o dado é gravado e a auditoria não — ou os dois acontecem, ou nenhum.
 */

import { Prisma, type AuditAction, type PrismaTx } from '@fina/db';
import { uuidv7 } from '@fina/utils';
import type { Ctx } from './ctx';

/** Campos que nunca entram no log, mesmo que estejam no objeto. */
const REDACTED = new Set(['passwordHash', 'tokenHash', 'password', 'refreshToken']);

/**
 * Remove segredos e normaliza o objeto para caber em `jsonb`.
 * Data vira ISO; `undefined` some; hash e senha viram `[redacted]`.
 */
export function sanitizeForAudit(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(sanitizeForAudit);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (item === undefined) continue;
      out[key] = REDACTED.has(key) ? '[redacted]' : sanitizeForAudit(item);
    }
    return out;
  }
  if (typeof value === 'bigint') return value.toString();
  return value;
}

/**
 * Coluna `Json?` no Postgres distingue "sem valor" de "valor JSON null". O
 * Prisma exige `DbNull` para o primeiro caso — passar `null` puro não compila,
 * e é bom que não compile: num log de auditoria os dois significam coisas
 * diferentes (criação não tem `before`; um campo apagado tem `after: null`).
 */
function jsonOrDbNull(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  const sanitized = sanitizeForAudit(value);
  return sanitized === null ? Prisma.DbNull : (sanitized as Prisma.InputJsonValue);
}

export async function audit(
  tx: PrismaTx,
  ctx: Ctx,
  entity: string,
  entityId: string,
  action: AuditAction,
  before: unknown,
  after: unknown,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      id: uuidv7(),
      workspaceId: ctx.workspaceId ?? null,
      userId: ctx.actorId,
      entity,
      entityId,
      action,
      before: jsonOrDbNull(before),
      after: jsonOrDbNull(after),
      requestId: ctx.requestId ?? null,
    },
  });
}

/**
 * Operação em lote gera UM registro, não um por item (UC-054).
 * `entityId` recebe o id do lote e `after` o resumo do que foi feito.
 */
export async function auditBulk(
  tx: PrismaTx,
  ctx: Ctx,
  entity: string,
  summary: { ids: string[]; changes: unknown },
): Promise<string> {
  const batchId = uuidv7();
  await tx.auditLog.create({
    data: {
      id: batchId,
      workspaceId: ctx.workspaceId ?? null,
      userId: ctx.actorId,
      entity,
      entityId: batchId,
      action: 'BULK',
      before: Prisma.DbNull,
      after: jsonOrDbNull({ count: summary.ids.length, ...summary }),
      requestId: ctx.requestId ?? null,
    },
  });
  return batchId;
}
