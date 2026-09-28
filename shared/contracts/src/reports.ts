/**
 * Contratos de painel e relatórios (UC-117 a UC-122).
 *
 * Tudo aqui é **calculado na leitura**. Não existe read model, não existe
 * tabela de agregado, e isso é uma escolha registrada (§8.6): um lançamento
 * novo precisa aparecer no painel IMEDIATAMENTE, e qualquer cache seria um
 * segundo lugar onde o número pode ficar velho. Quando o volume justificar, o
 * corte está documentado na §9.5 — até lá, medir antes de otimizar.
 *
 * Todo recorte de mês respeita o `monthStartDay` do usuário: quem recebe no
 * dia 5 tem "março" indo de 5 de março a 4 de abril, e um relatório que
 * ignorasse isso cortaria o salário ao meio.
 */

import { z } from 'zod';
import { CategoryNature, TransactionType } from './enums';
import { centsSchema, isoDateSchema, monthSchema, uuidSchema } from './common';
import { forecastMonthSchema } from './forecast';
import { budgetSchema } from './budgets';
import { goalSchema } from './goals';
import { savingsMonthStatusSchema } from './forecast';

export const reportPeriodQuerySchema = z.object({
  /** Mês de competência. Omitido, é o mês corrente do usuário. */
  month: monthSchema.optional(),
});
export type ReportPeriodQuery = z.infer<typeof reportPeriodQuerySchema>;

/** Janela livre, para os relatórios que atravessam meses. */
export const reportRangeQuerySchema = z.object({
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  months: z.coerce.number().int().min(1).max(24).default(6),
});
export type ReportRangeQuery = z.infer<typeof reportRangeQuerySchema>;

// ------------------------------------------------------------------ resumo

export const categorySliceSchema = z.object({
  categoryId: uuidSchema,
  categoryName: z.string(),
  parentId: uuidSchema.nullable(),
  color: z.string().nullable(),
  amountCents: centsSchema,
  /** Fatia do total do período, em pontos percentuais. */
  percent: z.number().int(),
  transactionCount: z.number().int(),
});
export type CategorySlice = z.infer<typeof categorySliceSchema>;

export const upcomingItemSchema = z.object({
  plannedItemId: uuidSchema,
  name: z.string(),
  date: isoDateSchema,
  amountCents: centsSchema,
  type: TransactionType,
  certainty: z.string(),
});
export type UpcomingItem = z.infer<typeof upcomingItemSchema>;

/**
 * O painel inteiro numa resposta (UC-117).
 *
 * Uma chamada e não dez porque o painel mostra tudo junto: dez requisições
 * fariam a tela aparecer em pedaços, e cada pedaço repetiria a mesma expansão
 * de ocorrências no servidor.
 */
export const summaryResponseSchema = z.object({
  month: monthSchema,
  /** O recorte real, já com o `monthStartDay` aplicado. */
  period: z.object({ from: isoDateSchema, to: isoDateSchema }),

  netWorthCents: centsSchema,
  projectedNetWorthCents: centsSchema,

  incomeCents: centsSchema,
  expenseCents: centsSchema,
  leftoverCents: centsSchema,

  /** Previsto × realizado do mês, para o par de barras. */
  plannedIncomeCents: centsSchema,
  plannedExpenseCents: centsSchema,

  byCategory: z.array(categorySliceSchema),
  byNature: z.array(
    z.object({
      nature: CategoryNature.nullable(),
      amountCents: centsSchema,
      percent: z.number().int(),
    }),
  ),
  essentialCents: centsSchema,
  nonEssentialCents: centsSchema,

  upcoming: z.array(upcomingItemSchema),
  budgets: z.array(budgetSchema),
  goals: z.array(goalSchema),
  savingsMonths: z.array(savingsMonthStatusSchema),
  forecastMonths: z.array(forecastMonthSchema),
  firstNegativeMonth: monthSchema.nullable(),
});
export type SummaryResponse = z.infer<typeof summaryResponseSchema>;

// ------------------------------------------------------------- por categoria

/**
 * `TRANSFER` fica de fora: transferência NÃO tem categoria (§8.4), então um
 * relatório por categoria dela seria sempre vazio. Recusar no contrato é
 * melhor que devolver zero e deixar quem pediu achando que não gastou nada.
 */
export const reportableTypeSchema = z.enum(['INCOME', 'EXPENSE']);
export type ReportableType = z.infer<typeof reportableTypeSchema>;

export const byCategoryQuerySchema = reportPeriodQuerySchema.extend({
  type: reportableTypeSchema.default('EXPENSE'),
  /** Abre as filhas de uma categoria em vez de listar as raízes (UC-118). */
  parentId: uuidSchema.optional(),
});
export type ByCategoryQuery = z.infer<typeof byCategoryQuerySchema>;

export const byCategoryResponseSchema = z.object({
  month: monthSchema,
  totalCents: centsSchema,
  slices: z.array(categorySliceSchema),
  /** As maiores despesas individuais do período. */
  topTransactions: z.array(
    z.object({
      id: uuidSchema,
      date: isoDateSchema,
      description: z.string(),
      categoryName: z.string().nullable(),
      amountCents: centsSchema,
    }),
  ),
});
export type ByCategoryResponse = z.infer<typeof byCategoryResponseSchema>;

// ------------------------------------------------------------- por natureza

export const byNatureResponseSchema = z.object({
  month: monthSchema,
  totalCents: centsSchema,
  byNature: z.array(
    z.object({
      nature: CategoryNature.nullable(),
      amountCents: centsSchema,
      percent: z.number().int(),
    }),
  ),
  essential: z.object({ amountCents: centsSchema, percent: z.number().int() }),
  nonEssential: z.object({ amountCents: centsSchema, percent: z.number().int() }),
});
export type ByNatureResponse = z.infer<typeof byNatureResponseSchema>;

// ---------------------------------------------------------------- patrimônio

export const netWorthPointSchema = z.object({
  month: monthSchema,
  netWorthCents: centsSchema,
});
export type NetWorthPoint = z.infer<typeof netWorthPointSchema>;

export const netWorthResponseSchema = z.object({
  points: z.array(netWorthPointSchema),
  changeCents: centsSchema,
});
export type NetWorthResponse = z.infer<typeof netWorthResponseSchema>;

// ------------------------------------------------------- taxa de poupança

export const savingsRatePointSchema = z.object({
  month: monthSchema,
  incomeCents: centsSchema,
  expenseCents: centsSchema,
  savedCents: centsSchema,
  /**
   * `(renda − despesa) ÷ renda`, em pontos percentuais. `null` quando não
   * entrou nada: dividir por zero daria infinito, e "poupou 0% de nada" é uma
   * afirmação diferente de "não dá para dizer".
   */
  percent: z.number().int().nullable(),
});
export type SavingsRatePoint = z.infer<typeof savingsRatePointSchema>;

export const savingsRateResponseSchema = z.object({
  points: z.array(savingsRatePointSchema),
  averagePercent: z.number().int().nullable(),
});
export type SavingsRateResponse = z.infer<typeof savingsRateResponseSchema>;

// ----------------------------------------------------------------- fluxo

export const cashflowPointSchema = z.object({
  month: monthSchema,
  incomeCents: centsSchema,
  expenseCents: centsSchema,
  netCents: centsSchema,
});
export type CashflowPoint = z.infer<typeof cashflowPointSchema>;

export const cashflowResponseSchema = z.object({
  points: z.array(cashflowPointSchema),
});
export type CashflowResponse = z.infer<typeof cashflowResponseSchema>;

// ------------------------------------------------------------------- export

export const exportQuerySchema = z.object({
  /** Qual relatório levar para a planilha (UC-122). */
  report: z.enum(['transactions', 'by-category', 'by-nature', 'net-worth', 'savings-rate']),
  month: monthSchema.optional(),
  months: z.coerce.number().int().min(1).max(24).default(6),
  type: reportableTypeSchema.optional(),
  accountId: uuidSchema.optional(),
  categoryId: uuidSchema.optional(),
  search: z.string().max(200).optional(),
});
export type ExportQuery = z.infer<typeof exportQuerySchema>;
