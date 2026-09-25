/**
 * O catálogo de eventos (§9.2), tipado.
 *
 * Cada evento declara escopo e schema do payload. Publicar um evento que não
 * está aqui não compila; publicar com payload errado falha na hora, com a
 * mensagem do Zod.
 *
 * ETAPA 1: só `sys.ping`, que serve para provar o caminho api → outbox → relay
 * → NATS → worker de ponta a ponta. Cada etapa seguinte acrescenta os seus.
 */

import { z } from 'zod';
import { buildSubject, filterForName, type EventScope, type SubjectIds } from './subjects';

export interface EventDefinition<S extends z.ZodTypeAny = z.ZodTypeAny> {
  /** Nome curto, como no catálogo da §9.2: `transaction.created`. */
  readonly name: string;
  readonly scope: EventScope;
  readonly schema: S;
}

export type PayloadOf<D extends EventDefinition> = z.infer<D['schema']>;

function defineEvent<S extends z.ZodTypeAny>(
  name: string,
  scope: EventScope,
  schema: S,
): EventDefinition<S> {
  return { name, scope, schema };
}

/** Subject completo de um evento, com os ids do contexto. */
export function subjectOf(def: EventDefinition, ids: SubjectIds = {}): string {
  return buildSubject(def.scope, def.name, ids);
}

/** Filtro para um consumer durável escutar este evento em todos os escopos. */
export function filterOf(def: EventDefinition): string {
  return filterForName(def.scope, def.name);
}

// ------------------------------------------------------------------ etapa 1

export const SysPing = defineEvent(
  'ping',
  'sys',
  z.object({
    message: z.string(),
    /** Quem publicou: útil para ver o caminho completo no log. */
    origin: z.string(),
  }),
);

// ---------------------------------------------- etapa 2: identidade e acesso
//
// Os três são publicados pela API e consumidos pelo worker de notificações, que
// chega na ETAPA 6. Até lá eles atravessam o barramento sem ninguém escutando —
// e isso é o comportamento correto do outbox, não uma pendência: o evento fica
// gravado e o consumer, quando existir, passa a reagir sem mudar quem publica.

export const UserRegistered = defineEvent(
  'user.registered',
  'user',
  z.object({
    userId: z.string().uuid(),
    email: z.string(),
    name: z.string(),
    /** O workspace pessoal criado junto com a conta (UC-001). */
    workspaceId: z.string().uuid(),
    isFirstUser: z.boolean(),
  }),
);

export const PasswordResetRequested = defineEvent(
  'user.password_reset_requested',
  'user',
  z.object({
    userId: z.string().uuid(),
    email: z.string(),
    name: z.string(),
    /**
     * O token EM CLARO, que só existe aqui e no e-mail. O banco guarda apenas
     * o hash (§13). É por isso que o evento não pode ser re-lido depois: a
     * retenção do stream é de 7 dias e o token expira em 1 hora.
     */
    token: z.string(),
    expiresAt: z.string(),
  }),
);

export const InvitationCreated = defineEvent(
  'workspace.invitation_created',
  'ws',
  z.object({
    invitationId: z.string().uuid(),
    workspaceId: z.string().uuid(),
    workspaceName: z.string(),
    email: z.string(),
    role: z.string(),
    invitedByName: z.string(),
    /** Em claro, como no reset: o banco só tem o hash. */
    token: z.string(),
    expiresAt: z.string(),
  }),
);

// ------------------------------------------------ etapa 3: financeiro
//
// UM formato para os três eventos de transação, e com LISTA de ids mesmo no
// caso de um registro só. O motivo está no UC-054: a operação em lote gera um
// evento único, não um por item. Se o evento de uma transação tivesse
// `transactionId` e o de lote `transactionIds`, todo consumer teria que tratar
// dois formatos do mesmo assunto para sempre.
//
// Os campos derivados (`accountIds`, `categoryIds`, `months`) existem para o
// consumer de orçamento da etapa 7: com eles ele sabe o que recalcular sem
// precisar reler a transação no banco.
const transactionChange = z.object({
  transactionIds: z.array(z.string().uuid()).min(1),
  accountIds: z.array(z.string().uuid()).default([]),
  categoryIds: z.array(z.string().uuid()).default([]),
  /** Meses de competência tocados, no formato `YYYY-MM`. */
  months: z.array(z.string()).default([]),
  /** `true` quando veio de uma operação em lote (UC-054). */
  bulk: z.boolean().default(false),
});

export const TransactionCreated = defineEvent('transaction.created', 'ws', transactionChange);
export const TransactionUpdated = defineEvent('transaction.updated', 'ws', transactionChange);
export const TransactionDeleted = defineEvent('transaction.deleted', 'ws', transactionChange);

/**
 * Todos os eventos conhecidos. O worker usa para validar, o admin para listar.
 * Cada etapa registra os seus aqui.
 */
export const EVENTS = {
  SysPing,
  UserRegistered,
  PasswordResetRequested,
  InvitationCreated,
  TransactionCreated,
  TransactionUpdated,
  TransactionDeleted,
} as const;

export type KnownEvent = (typeof EVENTS)[keyof typeof EVENTS];

export function findEventByName(name: string): KnownEvent | undefined {
  return Object.values(EVENTS).find((event) => event.name === name);
}
