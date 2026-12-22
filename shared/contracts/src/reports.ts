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

/** Uma linha da conta do livre: um pendente ou um previsto não confirmado. */
export const freeEntrySchema = z.object({
  name: z.string(),
  date: isoDateSchema,
  /** `null` é previsto sem estimativa: fica fora da conta, e não vale zero. */
  amountCents: centsSchema.nullable(),
  estimated: z.boolean(),
  overdue: z.boolean(),
  /** Preenchidos quando é previsto. */
  plannedItemId: uuidSchema.nullable(),
  /** A data ORIGINAL da ocorrência, que é a identidade dela. */
  plannedDate: isoDateSchema.nullable(),
  /** Preenchido quando é lançamento pendente. */
  transactionId: uuidSchema.nullable(),
});
export type FreeEntry = z.infer<typeof freeEntrySchema>;

/**
 * "Livre até o fim do mês" (UC-141): quanto dá para gastar sem fazer conta.
 *
 * `freeCents` é o saldo menos as outras quatro parcelas de `components`, todas
 * positivas. As parcelas viajam junto para a tela poder mostrar de onde o
 * número veio sem refazer a conta.
 */
export const freeUntilMonthEndSchema = z.object({
  /** O mês financeiro que contém HOJE, e não o `month` pedido ao painel. */
  period: z.object({ from: isoDateSchema, to: isoDateSchema }),
  /** Pode ser negativo. */
  freeCents: centsSchema,
  components: z.object({
    /** Efetivado, só conta corrente e carteira. */
    balanceCents: centsSchema,
    /** Lançamentos pendentes até o fim do mês, inclusive atrasados. */
    pendingOutflowCents: centsSchema,
    /** Previstos não confirmados até o fim do mês, inclusive atrasados. */
    plannedOutflowCents: centsSchema,
    /** Faturas e compras já feitas. Parcelas de faturas futuras ficam fora. */
    cardDebtCents: centsSchema,
    /** O que o plano de poupança ainda pede neste mês. */
    savingsRemainingCents: centsSchema,
  }),
  /**
   * De que é feita cada parcela, para a tela abrir a conta. A soma de cada
   * lista é a parcela correspondente de `components`.
   */
  details: z.object({
    accounts: z.array(
      z.object({ accountId: uuidSchema, name: z.string(), balanceCents: centsSchema }),
    ),
    /** Pendentes e previstos juntos, por data. */
    outflows: z.array(freeEntrySchema),
    incomes: z.array(freeEntrySchema),
    cards: z.array(z.object({ accountId: uuidSchema, name: z.string(), debtCents: centsSchema })),
    /** Quanto o plano pede no mês. O que falta está em `components`. */
    savingsTargetCents: centsSchema,
  }),
  /** Quanto das saídas pendentes e previstas já venceu. Já está somado nelas. */
  overdueOutflowCents: centsSchema,
  /** Entradas pendentes e previstas até o fim do mês. NÃO estão no `freeCents`. */
  expectedIncomeCents: centsSchema,
  /** Previstos sem estimativa, que ficaram fora da conta em vez de valer zero. */
  unestimatedOutflowCount: z.number().int(),
  unestimatedIncomeCount: z.number().int(),
});
export type FreeUntilMonthEnd = z.infer<typeof freeUntilMonthEndSchema>;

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
  /** Saldo em contas, sem os cartões — a mesma base de `forecastMonths`. */
  cashCents: centsSchema,
  projectedCashCents: centsSchema,

  freeUntilMonthEnd: freeUntilMonthEndSchema,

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

// -------------------------------------------- o que mudou (etapa 11)

/**
 * Contra o que o mês é comparado.
 *
 * `previous` responde "o que mudou desde o mês passado"; `average3` responde
 * "o que está fora do normal", que é uma pergunta diferente e melhor quando o
 * mês anterior foi ele mesmo atípico — comparar dezembro com novembro faz
 * todo Natal parecer um descontrole.
 */
export const variationBaselineSchema = z.enum(['previous', 'average3']);
export type VariationBaseline = z.infer<typeof variationBaselineSchema>;

export const variationQuerySchema = reportPeriodQuerySchema.extend({
  type: reportableTypeSchema.default('EXPENSE'),
  baseline: variationBaselineSchema.default('previous'),
  /** Variação menor que isto é ruído e não entra na lista. */
  minDeltaCents: z.coerce.number().int().min(0).max(1_000_000).default(500),
});
export type VariationQuery = z.infer<typeof variationQuerySchema>;

export const variationKindSchema = z.enum(['NEW', 'GONE', 'UP', 'DOWN', 'FLAT']);
export type VariationKind = z.infer<typeof variationKindSchema>;

export const categoryVariationSchema = z.object({
  categoryId: uuidSchema,
  categoryName: z.string(),
  parentId: uuidSchema.nullable(),
  color: z.string().nullable(),
  currentCents: centsSchema,
  baselineCents: centsSchema,
  deltaCents: centsSchema,
  /**
   * Pontos percentuais sobre a base, ou `null` quando a base é zero.
   *
   * `null` e não `100`: categoria que não existia e passou a existir não
   * "subiu cem por cento", ela é NOVA — e um percentual ali seria o número
   * mais chamativo da tela sem significar nada.
   */
  percent: z.number().int().nullable(),
  kind: variationKindSchema,
  currentCount: z.number().int(),
  baselineCount: z.number().int(),
  /** Os lançamentos que explicam a variação desta categoria. */
  drivers: z.array(
    z.object({
      id: uuidSchema,
      date: isoDateSchema,
      description: z.string(),
      amountCents: centsSchema,
    }),
  ),
});
export type CategoryVariationDto = z.infer<typeof categoryVariationSchema>;

export const variationResponseSchema = z.object({
  month: monthSchema,
  baseline: variationBaselineSchema,
  /** O recorte comparado, para a tela poder nomeá-lo. */
  baselineLabel: z.string(),
  currentTotalCents: centsSchema,
  baselineTotalCents: centsSchema,
  deltaCents: centsSchema,
  percent: z.number().int().nullable(),
  categories: z.array(categoryVariationSchema),
});
export type VariationResponse = z.infer<typeof variationResponseSchema>;

// ------------------------------------------------ fecho do mês (etapa 11)

/**
 * Um passo do fecho. Cada um é uma pendência CONTÁVEL do mês.
 *
 * `count` é o que faz o passo existir ou não: passo com zero pendências é
 * mostrado como FEITO, não escondido — ver riscado é o que dá a sensação de
 * ter terminado, e é ela que faz a pessoa voltar no mês seguinte.
 *
 * NÃO há `href` aqui, e a ausência é deliberada: rota de tela é conhecimento
 * do front-end. A API devolve `key`, e o front decide que "pending" leva para
 * os lançamentos filtrados por situação. Mandar a URL daqui colocaria o
 * desenho da navegação dentro do contrato, e trocar uma rota passaria a exigir
 * deploy do back.
 *
 * `pending` está no lugar onde "conciliar as contas" estaria. Conciliar não é
 * mensurável na Fina — a conciliação gera uma transação de ajuste e não
 * deixa marca na conta (UC-037) —, então um passo "você não conciliou" seria
 * um palpite. Lançamento `PENDING` com data já vencida é o mesmo problema de
 * verdade e com número exato: dinheiro que devia ter caído e não caiu.
 */
export const closeStepSchema = z.object({
  key: z.enum(['occurrences', 'uncategorized', 'pending', 'invoices']),
  count: z.number().int(),
  /**
   * O dinheiro envolvido no passo, em centavos, ou `null` quando o passo não
   * tem valor a mostrar.
   *
   * CENTAVOS, e não a frase pronta. A primeira versão mandava texto daqui e
   * saiu na tela como "2.529,00 previstos e não confirmados" — sem o "R$",
   * porque o `core` não sabe a moeda do espaço, e repetindo palavras que a
   * tela já escrevia. Formatar dinheiro é trabalho de quem conhece a moeda, e
   * quem conhece é o front.
   */
  amountCents: centsSchema.nullable(),
});
export type CloseStepDto = z.infer<typeof closeStepSchema>;

export const monthCloseResponseSchema = z.object({
  month: monthSchema,
  period: z.object({ from: isoDateSchema, to: isoDateSchema }),
  /** O mês já acabou? Fechar um mês em curso é prematuro, e a tela avisa. */
  closed: z.boolean(),
  steps: z.array(closeStepSchema),
  /** Quantos passos ainda têm pendência. Zero é o fecho completo. */
  pendingSteps: z.number().int(),

  // --- o veredito
  incomeCents: centsSchema,
  expenseCents: centsSchema,
  leftoverCents: centsSchema,
  /** `(renda − despesa) ÷ renda`. `null` quando não entrou nada. */
  savingsPercent: z.number().int().nullable(),
  /** O que o plano de poupança mandava guardar no mês, se houver plano. */
  savingsTargetCents: centsSchema.nullable(),
  /** A sobra do mês anterior, para o veredito ter com o que se comparar. */
  previousLeftoverCents: centsSchema.nullable(),
});
export type MonthCloseResponse = z.infer<typeof monthCloseResponseSchema>;
