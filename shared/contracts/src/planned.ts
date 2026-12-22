/**
 * Planejamento — UC-074 a UC-088 (§10).
 *
 * O formato do item previsto depende do que ele é, e é aqui que isso fica
 * decidido de uma vez para os dois lados: `FIXED` exige valor, `RANGE` exige
 * uma faixa que seja faixa, `WEEKLY` exige dia da semana. O banco tem CHECK
 * para as mesmas regras (§8.4) — a diferença é que aqui a mensagem é em
 * português e chega no campo certo do formulário.
 */

import { z } from 'zod';
import {
  CategoryType,
  PlannedAmountMode,
  PlannedCertainty,
  PlannedEstimateMode,
  PlannedFrequency,
  PlannedOverrideStatus,
} from './enums';
import { centsSchema, isoDateSchema, monthSchema, positiveCentsSchema, uuidSchema } from './common';
import { transactionSchema } from './transactions';

// ----------------------------------------------------------------- item

/**
 * As regras de forma, num lugar só, reaproveitadas na criação e na edição.
 *
 * `ctx.addIssue` com `path` é o que faz a mensagem aparecer embaixo do campo em
 * vez de num alerta solto no topo do formulário.
 */
function checkPlannedShape(
  value: {
    frequency: PlannedFrequency;
    dayOfMonth?: number | null;
    dayOfWeek?: number | null;
    amountMode: PlannedAmountMode;
    amountCents?: number | null;
    minCents?: number | null;
    maxCents?: number | null;
    startDate: string;
    endDate?: string | null;
  },
  ctx: z.RefinementCtx,
): void {
  if (value.frequency === 'WEEKLY' && (value.dayOfWeek === null || value.dayOfWeek === undefined)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['dayOfWeek'],
      message: 'Escolha o dia da semana',
    });
  }

  if (value.amountMode === 'FIXED' && !value.amountCents) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['amountCents'],
      message: 'Informe o valor',
    });
  }

  if (value.amountMode === 'RANGE') {
    if (value.minCents === null || value.minCents === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['minCents'],
        message: 'Informe o mínimo',
      });
    }
    if (value.maxCents === null || value.maxCents === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxCents'],
        message: 'Informe o máximo',
      });
    }
    if (
      value.minCents !== null &&
      value.minCents !== undefined &&
      value.maxCents !== null &&
      value.maxCents !== undefined &&
      value.minCents > value.maxCents
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxCents'],
        message: 'O máximo não pode ser menor que o mínimo',
      });
    }
  }

  if (value.endDate && value.endDate < value.startDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endDate'],
      message: 'O fim não pode ser antes do início',
    });
  }
}

const plannedItemFields = {
  name: z.string().trim().min(1, 'Dê um nome ao previsto').max(120),
  type: CategoryType,
  accountId: uuidSchema,
  categoryId: uuidSchema,
  /**
   * A meta só aparece na tela a partir da etapa 5, mas o campo existe desde
   * agora porque `confirmOccurrence` já cria o aporte quando ele vem (UC-104).
   */
  goalId: uuidSchema.nullish(),

  frequency: PlannedFrequency,
  interval: z.number().int().min(1).max(60).default(1),
  /** 1 a 31. O dia que não existe no mês cai no último dia dele (§9.6). */
  dayOfMonth: z.number().int().min(1).max(31).nullish(),
  /** 0 = domingo. */
  dayOfWeek: z.number().int().min(0).max(6).nullish(),
  startDate: isoDateSchema,
  endDate: isoDateSchema.nullish(),

  amountMode: PlannedAmountMode.default('FIXED'),
  amountCents: positiveCentsSchema.nullish(),
  minCents: positiveCentsSchema.nullish(),
  maxCents: positiveCentsSchema.nullish(),
  /** `VARIABLE`: quantas realizações entram na estimativa (UC-075). */
  estimateFromLastN: z.number().int().min(1).max(24).nullish(),
  /** Como essas realizações são resumidas. Mediana no padrão (etapa 11). */
  estimateMode: PlannedEstimateMode.default('MEDIAN'),

  certainty: PlannedCertainty.default('CONFIRMED'),
  /** Débito automático e salário: o worker confirma sozinho (UC-086). */
  autoConfirm: z.boolean().default(false),
};

export const createPlannedItemSchema = z.object(plannedItemFields).superRefine(checkPlannedShape);
export type CreatePlannedItemInput = z.infer<typeof createPlannedItemSchema>;

/**
 * A edição não deixa trocar `type`: uma receita prevista que virasse despesa
 * mudaria o sinal das ocorrências já confirmadas. Quem errou o tipo apaga e
 * cria de novo — o item nunca gerou nada, ou gerou e o histórico importa.
 *
 * Sem `superRefine` aqui de propósito: um `PATCH` de um campo só não tem os
 * outros para comparar. A forma final é validada no `core`, sobre o registro
 * já mesclado — é o mesmo caminho do lançamento (UC-049).
 */
export const updatePlannedItemSchema = z.object(plannedItemFields).omit({ type: true }).partial();
export type UpdatePlannedItemInput = z.infer<typeof updatePlannedItemSchema>;

export const plannedItemSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  type: CategoryType,
  accountId: uuidSchema,
  accountName: z.string(),
  categoryId: uuidSchema,
  categoryName: z.string(),
  goalId: uuidSchema.nullable(),

  frequency: PlannedFrequency,
  interval: z.number().int(),
  dayOfMonth: z.number().int().nullable(),
  dayOfWeek: z.number().int().nullable(),
  startDate: isoDateSchema,
  endDate: isoDateSchema.nullable(),

  amountMode: PlannedAmountMode,
  amountCents: centsSchema.nullable(),
  minCents: centsSchema.nullable(),
  maxCents: centsSchema.nullable(),
  estimateFromLastN: z.number().int().nullable(),
  estimateMode: PlannedEstimateMode,

  certainty: PlannedCertainty,
  autoConfirm: z.boolean(),
  active: z.boolean(),
  /** Quantas ocorrências dele já viraram transação. */
  realizedCount: z.number().int(),
  createdAt: z.string(),
});
export type PlannedItem = z.infer<typeof plannedItemSchema>;

export const plannedItemsResponseSchema = z.object({
  items: z.array(plannedItemSchema),
});
export type PlannedItemsResponse = z.infer<typeof plannedItemsResponseSchema>;

export const listPlannedItemsQuerySchema = z.object({
  /**
   * `z.coerce.boolean()` não serve: em JS `Boolean('false')` é `true`, então
   * `?includeInactive=false` ligaria o filtro. O mesmo motivo do
   * `includeArchived` das contas.
   */
  includeInactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
export type ListPlannedItemsQuery = z.infer<typeof listPlannedItemsQuerySchema>;

export const pausePlannedItemSchema = z.object({ active: z.boolean() });
export type PausePlannedItemInput = z.infer<typeof pausePlannedItemSchema>;

// ------------------------------------------------------------ ocorrências

export const occurrenceStatusSchema = z.enum(['PENDING', 'SKIPPED', 'REALIZED']);
export type OccurrenceStatus = z.infer<typeof occurrenceStatusSchema>;

export const occurrenceSchema = z.object({
  plannedItemId: uuidSchema,
  itemName: z.string(),
  type: CategoryType,
  accountId: uuidSchema,
  categoryId: uuidSchema,
  /** A identidade da ocorrência: data original, mesmo adiada (UC-084). */
  occurrenceDate: isoDateSchema,
  /** Onde ela aparece no calendário. */
  date: isoDateSchema,
  amountCents: centsSchema,
  minCents: centsSchema.nullable(),
  maxCents: centsSchema.nullable(),
  certainty: PlannedCertainty,
  status: occurrenceStatusSchema,
  postponed: z.boolean(),
  adjusted: z.boolean(),
  estimated: z.boolean(),
  /** Preenchido quando `status = REALIZED`. */
  transactionId: uuidSchema.nullable(),
  realizedAmountCents: centsSchema.nullable(),
  note: z.string().nullable(),
});
export type Occurrence = z.infer<typeof occurrenceSchema>;

export const occurrencesQuerySchema = z.object({
  from: isoDateSchema,
  to: isoDateSchema,
  /** Só as de um item. Usado pela linha da grade. */
  plannedItemId: uuidSchema.optional(),
});
export type OccurrencesQuery = z.infer<typeof occurrencesQuerySchema>;

export const occurrencesResponseSchema = z.object({
  occurrences: z.array(occurrenceSchema),
  /**
   * O que AINDA vai acontecer no período: só as pendentes. As já confirmadas
   * são transações e aparecem no saldo; as marcadas como "não vai acontecer"
   * não entram em soma nenhuma. Somar as três daria um número que não
   * corresponde a nada que o usuário possa esperar da conta.
   */
  totals: z.object({
    plannedIncomeCents: centsSchema,
    plannedExpenseCents: centsSchema,
    pendingCount: z.number().int(),
    realizedCount: z.number().int(),
    skippedCount: z.number().int(),
  }),
});
export type OccurrencesResponse = z.infer<typeof occurrencesResponseSchema>;

/**
 * UC-082. `date` é a data ORIGINAL da ocorrência — a identidade. A data em que
 * o dinheiro de fato andou vai em `paidDate`, que é o que a transação recebe.
 *
 * Separar os dois é o que permite confirmar uma ocorrência adiada sem perder a
 * idempotência: `plannedDate` continua sendo a original.
 */
export const confirmOccurrenceSchema = z.object({
  plannedItemId: uuidSchema,
  date: isoDateSchema,
  /** O valor REAL, que pode ser diferente do previsto (UC-088). */
  amountCents: positiveCentsSchema,
  /** Quando caiu de fato. Ausente = a data da ocorrência. */
  paidDate: isoDateSchema.optional(),
  /** Confirmar numa conta diferente da do item. */
  accountId: uuidSchema.optional(),
  notes: z.string().trim().max(500).nullish(),
});
export type ConfirmOccurrenceInput = z.infer<typeof confirmOccurrenceSchema>;

/**
 * UC-142. Para quem pagou, lançou à mão e esqueceu de confirmar o previsto.
 *
 * `date` é a data ORIGINAL da ocorrência, como na confirmação. O valor e a data
 * do lançamento não vêm no corpo porque não mudam: o que se afirma é só "este
 * lançamento é aquela ocorrência".
 */
export const linkOccurrenceSchema = z.object({
  plannedItemId: uuidSchema,
  date: isoDateSchema,
  transactionId: uuidSchema,
});
export type LinkOccurrenceInput = z.infer<typeof linkOccurrenceSchema>;

/**
 * UC-143. As saídas previstas que passaram da data, com os lançamentos que
 * parecem ser cada uma. É o que a pergunta "já pagou?" precisa.
 *
 * `likelyTransactions` é SUGESTÃO: vem da mais parecida para a menos, pode vir
 * vazia, e o mesmo lançamento pode aparecer em duas ocorrências. Quem vincula é
 * a pessoa, por `linkOccurrenceSchema`.
 */
export const overdueOccurrenceSchema = occurrenceSchema.extend({
  accountName: z.string(),
  /** Dias desde a data em que ela aparece no calendário. */
  daysLate: z.number().int().positive(),
  likelyTransactions: z.array(transactionSchema),
});
export type OverdueOccurrence = z.infer<typeof overdueOccurrenceSchema>;

export const overdueOccurrencesResponseSchema = z.object({
  /** Da mais antiga para a mais recente. */
  occurrences: z.array(overdueOccurrenceSchema),
});
export type OverdueOccurrencesResponse = z.infer<typeof overdueOccurrencesResponseSchema>;

// -------------------------------------------------------------- overrides

/**
 * UC-078, UC-083, UC-084, UC-085 — uma rota só para as quatro ações, porque as
 * quatro são a mesma coisa no banco: uma exceção numa data.
 *
 * `amountCents: null` com status `ADJUSTED` apaga a exceção e devolve a
 * ocorrência ao valor do item. É o que a célula vazia da grade significa.
 */
export const overrideEntrySchema = z
  .object({
    occurrenceDate: isoDateSchema,
    status: PlannedOverrideStatus,
    amountCents: positiveCentsSchema.nullish(),
    newDate: isoDateSchema.nullish(),
    note: z.string().trim().max(200).nullish(),
  })
  .superRefine((value, ctx) => {
    if (value.status === 'POSTPONED' && !value.newDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['newDate'],
        message: 'Informe a nova data',
      });
    }
    if (value.status !== 'POSTPONED' && value.newDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['newDate'],
        message: 'Nova data só existe em adiamento',
      });
    }
    if (value.status === 'POSTPONED' && value.newDate === value.occurrenceDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['newDate'],
        message: 'A nova data é a mesma de antes',
      });
    }
  });
export type OverrideEntry = z.infer<typeof overrideEntrySchema>;

export const upsertOverridesSchema = z.object({
  /** Em lote: a grade salva uma linha inteira de uma vez (UC-078). */
  entries: z.array(overrideEntrySchema).min(1).max(120),
});
export type UpsertOverridesInput = z.infer<typeof upsertOverridesSchema>;

export const clearOverrideSchema = z.object({ occurrenceDate: isoDateSchema });
export type ClearOverrideInput = z.infer<typeof clearOverrideSchema>;

// ---------------------------------------------------- previsto × realizado

/** UC-088. Uma linha por item, mais os totais do mês. */
export const plannedVsActualRowSchema = z.object({
  plannedItemId: uuidSchema,
  itemName: z.string(),
  type: CategoryType,
  categoryId: uuidSchema,
  categoryName: z.string(),
  /** Todas as ocorrências do mês, inclusive as que não ocorreram. */
  plannedCents: centsSchema,
  /** Quanto estava previsto NAS ocorrências que se realizaram. */
  realizedPlannedCents: centsSchema,
  actualCents: centsSchema,
  /**
   * `actualCents − realizedPlannedCents`. Positivo = veio mais do que o
   * esperado. Compara só o que se realizou: medir contra o previsto do mês
   * inteiro faria uma ocorrência ainda pendente parecer uma diferença.
   */
  differenceCents: centsSchema,
  pendingCents: centsSchema,
  skippedCents: centsSchema,
  occurrences: z.number().int(),
  realized: z.number().int(),
  pending: z.number().int(),
  skipped: z.number().int(),
});
export type PlannedVsActualRow = z.infer<typeof plannedVsActualRowSchema>;

export const plannedVsActualSchema = z.object({
  month: monthSchema,
  from: isoDateSchema,
  to: isoDateSchema,
  rows: z.array(plannedVsActualRowSchema),
  totals: z.object({
    plannedIncomeCents: centsSchema,
    actualIncomeCents: centsSchema,
    plannedExpenseCents: centsSchema,
    actualExpenseCents: centsSchema,
    pendingIncomeCents: centsSchema,
    pendingExpenseCents: centsSchema,
  }),
});
export type PlannedVsActual = z.infer<typeof plannedVsActualSchema>;

export const plannedVsActualQuerySchema = z.object({ month: monthSchema });
export type PlannedVsActualQuery = z.infer<typeof plannedVsActualQuerySchema>;
