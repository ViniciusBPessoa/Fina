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

// -------------------------------------------------- etapa 4: planejamento

/**
 * `automatic` é o campo que decide se o usuário recebe aviso.
 *
 * A §6.2 promete notificar só a confirmação feita pelo cron: avisar alguém do
 * que ele acabou de fazer na tela é ruído. O SSE, ao contrário, reage sempre —
 * a outra aba precisa se atualizar nos dois casos. Um evento só com um booleano
 * resolve as duas necessidades; dois eventos diferentes obrigariam o gateway de
 * SSE a assinar os dois para sempre.
 */
export const PlannedOccurrenceConfirmed = defineEvent(
  'planned.occurrence_confirmed',
  'ws',
  z.object({
    plannedItemId: z.string().uuid(),
    itemName: z.string(),
    /** A data ORIGINAL da ocorrência — a identidade (UC-084). */
    occurrenceDate: z.string(),
    transactionId: z.string().uuid(),
    amountCents: z.number().int(),
    /** Quanto estava previsto, para o consumer poder dizer a diferença. */
    plannedAmountCents: z.number().int(),
    accountId: z.string().uuid(),
    categoryId: z.string().uuid(),
    /** Mês de competência da transação criada, `YYYY-MM`. */
    month: z.string(),
    /** `true` = veio do cron `planned.auto_confirm` (UC-086). */
    automatic: z.boolean(),
  }),
);

/**
 * Lembrete e atraso compartilham o payload, e ele carrega uma LISTA.
 *
 * O cron roda uma vez por dia por workspace: publicar um evento por ocorrência
 * faria o usuário receber cinco e-mails de manhã em vez de um resumo. É a mesma
 * decisão do evento de lote da etapa 3.
 */
const occurrenceReminder = z.object({
  occurrences: z
    .array(
      z.object({
        plannedItemId: z.string().uuid(),
        itemName: z.string(),
        occurrenceDate: z.string(),
        /** Onde ela aparece: difere de `occurrenceDate` quando foi adiada. */
        date: z.string(),
        amountCents: z.number().int(),
        type: z.enum(['INCOME', 'EXPENSE']),
      }),
    )
    .min(1),
});

export const PlannedOccurrenceDue = defineEvent('planned.occurrence_due', 'ws', occurrenceReminder);

export const PlannedOccurrenceOverdue = defineEvent(
  'planned.occurrence_overdue',
  'ws',
  occurrenceReminder,
);

/**
 * Criar, editar, pausar ou apagar um previsto — e também mexer nos overrides.
 *
 * Um evento só porque o que interessa a quem escuta é sempre a mesma coisa: a
 * previsão daquele workspace mudou, recalcule. Distinguir a ação seria detalhe
 * que nenhum consumer usaria.
 */
export const PlannedItemChanged = defineEvent(
  'planned.item_changed',
  'ws',
  z.object({
    plannedItemIds: z.array(z.string().uuid()).min(1),
    action: z.enum(['created', 'updated', 'paused', 'deleted', 'overrides']),
  }),
);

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
  PlannedOccurrenceConfirmed,
  PlannedOccurrenceDue,
  PlannedOccurrenceOverdue,
  PlannedItemChanged,
} as const;

export type KnownEvent = (typeof EVENTS)[keyof typeof EVENTS];

export function findEventByName(name: string): KnownEvent | undefined {
  return Object.values(EVENTS).find((event) => event.name === name);
}
