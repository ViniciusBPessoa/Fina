/**
 * O contexto que TODO caso de uso recebe (§4.6).
 *
 * Um caso de uso nunca descobre sozinho quem é o usuário nem em qual workspace
 * está: recebe pronto. É o que permite que a API (onde isso vem do cookie) e o
 * worker (onde vem do cron) chamem exatamente a mesma função.
 */

import type { PrismaClient, PrismaTx } from '@fina/db';

export interface Ctx {
  prisma: PrismaClient;
  /** Obrigatório em qualquer escrita financeira. Nenhuma query roda sem ele. */
  workspaceId?: string;
  /** Quem está agindo. No worker, o id do sistema ou do dono da regra. */
  actorId: string;
  /** Mesmo X-Request-Id do HTTP, propagado até o evento (§9.2). */
  requestId?: string;
}

/** Contexto já dentro de uma transação aberta. */
export interface TxCtx extends Ctx {
  tx: PrismaTx;
}

/** Ator usado pelo worker quando a ação não parte de uma pessoa. */
export const SYSTEM_ACTOR_ID = '00000000-0000-7000-8000-000000000000';

export class CoreError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = 'CoreError';
  }
}

/** O recurso não existe — ou é de outro workspace, o que dá no mesmo (§7.1). */
export class NotFoundError extends CoreError {
  constructor(what: string) {
    super(`${what} não encontrado`, 'NOT_FOUND', 404);
    this.name = 'NotFoundError';
  }
}

/** A operação conflita com o estado atual: duplicata, regra de negócio, etc. */
export class ConflictError extends CoreError {
  constructor(message: string, code = 'CONFLICT') {
    super(message, code, 409);
    this.name = 'ConflictError';
  }
}

/** O ator existe e foi identificado, mas não tem direito a esta operação. */
export class ForbiddenError extends CoreError {
  constructor(message: string, code = 'FORBIDDEN') {
    super(message, code, 403);
    this.name = 'ForbiddenError';
  }
}

/** Credencial ausente, inválida ou expirada. */
export class UnauthorizedError extends CoreError {
  constructor(message = 'Credenciais inválidas', code = 'UNAUTHORIZED') {
    super(message, code, 401);
    this.name = 'UnauthorizedError';
  }
}

export class ValidationError extends CoreError {
  constructor(message: string, code = 'VALIDATION') {
    super(message, code, 422);
    this.name = 'ValidationError';
  }
}

/** Garante que o contexto tem workspace antes de qualquer escrita financeira. */
export function requireWorkspace(ctx: Ctx): string {
  if (!ctx.workspaceId) {
    throw new CoreError('operação financeira sem workspace no contexto', 'NO_WORKSPACE', 500);
  }
  return ctx.workspaceId;
}
