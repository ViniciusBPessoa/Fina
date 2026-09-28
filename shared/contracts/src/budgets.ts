/**
 * Contratos de orçamento (UC-096 a UC-099).
 *
 * A decisão que atravessa o arquivo: **o gasto não é gravado**. `spentCents`
 * vem da soma das transações da categoria no mês, na leitura, como o saldo
 * (§8.6). Uma coluna de gasto precisaria ser corrigida a cada lançamento
 * editado, apagado ou restaurado, e a primeira correção esquecida deixaria o
 * orçamento mentindo para sempre.
 *
 * A segunda: **gasto de categoria filha soma na mãe** (UC-098). Um orçamento
 * em "Alimentação" cobre "Supermercado", "Restaurantes" e "Delivery" — é o que
 * a pessoa espera ao definir um teto para comida.
 */

import { z } from 'zod';
import { centsSchema, monthSchema, positiveCentsSchema, uuidSchema } from './common';

/** Os dois limiares que geram aviso (UC-099). Não são configuráveis. */
export const BUDGET_THRESHOLDS = [80, 100] as const;

export const budgetEntrySchema = z.object({
  categoryId: uuidSchema,
  /** Zero remove o orçamento daquela categoria no mês. */
  limitCents: centsSchema.min(0),
});
export type BudgetEntry = z.infer<typeof budgetEntrySchema>;

/**
 * Gravação em LOTE, numa chamada só (UC-096).
 *
 * A tela de orçamentos é uma grade: a pessoa ajusta cinco categorias e salva.
 * Um `PUT` por linha faria cinco requisições, cinco transações e cinco chances
 * de metade salvar.
 */
export const upsertBudgetsSchema = z.object({
  month: monthSchema,
  budgets: z.array(budgetEntrySchema).min(1).max(200),
});
export type UpsertBudgetsInput = z.infer<typeof upsertBudgetsSchema>;

/** UC-097. Os limites que já existem no mês destino são preservados. */
export const copyBudgetsSchema = z.object({
  from: monthSchema,
  to: monthSchema,
});
export type CopyBudgetsInput = z.infer<typeof copyBudgetsSchema>;

export const budgetSchema = z.object({
  id: uuidSchema,
  categoryId: uuidSchema,
  categoryName: z.string(),
  /** `null` na categoria raiz; o id da mãe nas filhas. */
  parentId: uuidSchema.nullable(),
  month: monthSchema,
  limitCents: centsSchema,
  /** Somado na leitura, já incluindo o gasto das categorias filhas. */
  spentCents: centsSchema,
  /** `spentCents / limitCents` em pontos percentuais, sem teto em 100. */
  percent: z.number().int(),
  /** O que ainda cabe. Nunca negativo: estourou, é zero. */
  remainingCents: centsSchema,
});
export type Budget = z.infer<typeof budgetSchema>;

export const budgetsQuerySchema = z.object({
  month: monthSchema.optional(),
});
export type BudgetsQuery = z.infer<typeof budgetsQuerySchema>;

export const budgetsResponseSchema = z.object({
  month: monthSchema,
  budgets: z.array(budgetSchema),
  totals: z.object({
    limitCents: centsSchema,
    spentCents: centsSchema,
  }),
});
export type BudgetsResponse = z.infer<typeof budgetsResponseSchema>;

export const copyBudgetsResultSchema = z.object({
  copied: z.number().int(),
  /** Quantos foram pulados por já existirem no destino (UC-097). */
  skipped: z.number().int(),
});
export type CopyBudgetsResult = z.infer<typeof copyBudgetsResultSchema>;

/** Só para a validação do lote: o limite precisa caber num Int do Postgres. */
export const budgetLimitSchema = positiveCentsSchema;
