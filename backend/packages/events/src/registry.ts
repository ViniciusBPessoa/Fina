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
 * A previsão de um workspace mostra mês negativo (UC-094).
 *
 * O cenário vai no payload porque "negativo no conservador" e "negativo no
 * esperado" são notícias de gravidade muito diferente: a primeira é um aviso,
 * a segunda é um problema. Quem escreve a notificação precisa saber qual das
 * duas está entregando.
 */
export const ForecastNegativeBalance = defineEvent(
  'forecast.negative_balance',
  'ws',
  z.object({
    scenario: z.enum(['conservative', 'expected', 'optimistic']),
    /** O primeiro mês que fecha negativo, `YYYY-MM`. */
    month: z.string(),
    closingBalanceCents: z.number().int(),
    /** Quantos meses à frente o cron olhou. */
    horizonMonths: z.number().int(),
  }),
);

/** A sobra prevista não cobre o plano de poupança (UC-095). */
export const ForecastSavingsAtRisk = defineEvent(
  'forecast.savings_at_risk',
  'ws',
  z.object({
    /** Primeiro mês em que o plano não fecha. */
    month: z.string(),
    targetCents: z.number().int(),
    coveredCents: z.number().int(),
    shortfallCents: z.number().int(),
    /** As metas que ficam descobertas (UC-105). */
    uncoveredGoalIds: z.array(z.string().uuid()),
  }),
);

/**
 * A meta bateu o alvo (UC-103).
 *
 * `automatic` distingue o aporte feito na tela do que veio junto com a
 * confirmação de um previsto — inclusive pelo cron (UC-104). É a mesma regra
 * de `planned.occurrence_confirmed`: quem agiu não precisa ser avisado do que
 * acabou de fazer (§9.2).
 */
export const GoalCompleted = defineEvent(
  'goal.completed',
  'ws',
  z.object({
    goalId: z.string().uuid(),
    goalName: z.string(),
    targetCents: z.number().int(),
    accumulatedCents: z.number().int(),
    /** O aporte que fechou a meta. */
    contributionId: z.string().uuid(),
    automatic: z.boolean(),
  }),
);

/**
 * O gasto de uma categoria cruzou 80% ou 100% do orçamento do mês (UC-099).
 *
 * Publicado UMA vez por limiar por mês, não uma por transação: quem controla
 * isso é a tabela `BudgetAlert`, checada na mesma transação que publica. Vinte
 * compras depois de passar de 80% geram um evento, não vinte.
 */
export const BudgetThresholdReached = defineEvent(
  'budget.threshold_reached',
  'ws',
  z.object({
    budgetId: z.string().uuid(),
    categoryId: z.string().uuid(),
    categoryName: z.string(),
    /** `YYYY-MM`. */
    month: z.string(),
    threshold: z.union([z.literal(80), z.literal(100)]),
    limitCents: z.number().int(),
    spentCents: z.number().int(),
  }),
);

/**
 * A fatura fechou (UC-067) e a fatura vence em breve (UC-073).
 *
 * Dois eventos e não um com um campo `kind`: os dois dizem coisas diferentes
 * ("chegou a conta" e "o prazo está acabando"), o usuário liga e desliga cada
 * um por conta própria em `NotificationPreference`, e um campo discriminador
 * obrigaria a preferência a olhar dentro do payload para decidir se entrega.
 *
 * `situation` viaja no payload do vencimento porque quem publica é quem já
 * calculou a corrente inteira: obrigar o consumer a recalcular a fatura para
 * descobrir se ela já está paga seria refazer no worker um trabalho que o
 * `core` acabou de fazer.
 */
const invoiceNotice = z.object({
  invoiceId: z.string().uuid(),
  accountId: z.string().uuid(),
  accountName: z.string(),
  /** `YYYY-MM`. */
  referenceMonth: z.string(),
  dueDate: z.string(),
  totalDueCents: z.number().int(),
  remainingCents: z.number().int(),
  situation: z.enum(['OPEN', 'CLOSED', 'PARTIAL', 'PAID']),
});

export const InvoiceClosed = defineEvent('invoice.closed', 'ws', invoiceNotice);

export const InvoiceDueSoon = defineEvent(
  'invoice.due_soon',
  'ws',
  invoiceNotice.extend({ daysUntilDue: z.number().int() }),
);

/**
 * Importação de extrato (UC-106 a UC-116).
 *
 * `import.requested` é o único evento do catálogo que **precisa** ser
 * durável: ele não avisa ninguém, ele MANDA o worker trabalhar. Perdê-lo
 * deixaria o batch em `QUEUED` para sempre, e o usuário olhando uma barra que
 * nunca anda.
 *
 * `import.progress` é o oposto: é descartável por natureza. Ele só existe
 * para a barra andar, e um pedaço perdido não muda nada — o próximo bloco
 * corrige o número na tela.
 */
export const ImportRequested = defineEvent(
  'import.requested',
  'ws',
  z.object({
    importId: z.string().uuid(),
    accountId: z.string().uuid(),
    source: z.enum(['OFX', 'CSV']),
    fileName: z.string(),
    requestedById: z.string().uuid(),
  }),
);

export const ImportProgress = defineEvent(
  'import.progress',
  'ws',
  z.object({
    importId: z.string().uuid(),
    status: z.enum(['QUEUED', 'PARSING', 'REVIEW', 'COMMITTED', 'FAILED']),
    processed: z.number().int(),
    total: z.number().int(),
  }),
);

export const ImportReadyForReview = defineEvent(
  'import.ready_for_review',
  'ws',
  z.object({
    importId: z.string().uuid(),
    fileName: z.string(),
    rowsTotal: z.number().int(),
    rowsNew: z.number().int(),
    rowsDuplicated: z.number().int(),
    /** Quem pediu a importação: é a ele que o aviso interessa. */
    requestedById: z.string().uuid(),
  }),
);

export const ImportFailed = defineEvent(
  'import.failed',
  'ws',
  z.object({
    importId: z.string().uuid(),
    fileName: z.string(),
    error: z.string(),
    requestedById: z.string().uuid(),
  }),
);

export const ImportCommitted = defineEvent(
  'import.committed',
  'ws',
  z.object({
    importId: z.string().uuid(),
    created: z.number().int(),
    skipped: z.number().int(),
  }),
);

/**
 * Uma notificação foi criada para UM usuário (UC-123).
 *
 * Escopo `user`, não `ws`: o sino é pessoal. Um evento de workspace faria a
 * notificação de alguém chegar na aba de todo mundo do espaço, e o contador
 * de não-lidas subiria para quem não recebeu nada.
 *
 * O consumer deste evento é o SSE, e só. Quem grava a `Notification` é o
 * consumer de notificações — publicar isto de volta e reprocessar criaria um
 * laço.
 */
export const NotificationCreated = defineEvent(
  'notification.created',
  'user',
  z.object({
    notificationId: z.string().uuid(),
    type: z.string(),
    title: z.string(),
    /** Quantas não-lidas o usuário tem agora, para o sino não precisar buscar. */
    unreadCount: z.number().int(),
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
  ForecastNegativeBalance,
  ForecastSavingsAtRisk,
  GoalCompleted,
  BudgetThresholdReached,
  InvoiceClosed,
  InvoiceDueSoon,
  ImportRequested,
  ImportProgress,
  ImportReadyForReview,
  ImportFailed,
  ImportCommitted,
  NotificationCreated,
} as const;

export type KnownEvent = (typeof EVENTS)[keyof typeof EVENTS];

export function findEventByName(name: string): KnownEvent | undefined {
  return Object.values(EVENTS).find((event) => event.name === name);
}
