/**
 * Contratos de previsão e plano de poupança (UC-089 a UC-095, UC-105).
 *
 * Nada aqui é gravado: a previsão inteira é derivada da leitura, como o saldo
 * (§8.6) e as ocorrências previstas. O único registro que existe do lado da
 * poupança é o `SavingsPlan`, que guarda a INTENÇÃO ("quero guardar 20% da
 * renda a partir de março"), nunca o resultado.
 */

import { z } from 'zod';
import { ForecastScenario, SavingsPlanMode } from './enums';
import { centsSchema, isoDateSchema, monthSchema, positiveCentsSchema, uuidSchema } from './common';

export const MAX_FORECAST_MONTHS = 24;

/**
 * Os três cenários (UC-090).
 *
 * `conservative` é o PIOR caso e `optimistic` o melhor — não são apenas
 * filtros de certeza. O conservador mantém a despesa incerta e descarta a
 * receita incerta; o otimista faz o contrário. A regra mora em `@fina/domain`,
 * e o comentário lá explica por que a leitura literal da especificação (só
 * `CONFIRMED` dos dois lados) produziria um "pior caso" que esconde risco.
 */
export const forecastScenarioSchema = ForecastScenario;

export const forecastQuerySchema = z.object({
  months: z.coerce.number().int().min(1).max(MAX_FORECAST_MONTHS).default(6),
  scenario: forecastScenarioSchema.default('expected'),
  /** Mês inicial. Omitido, é o mês corrente do usuário. */
  from: monthSchema.optional(),
});
export type ForecastQuery = z.infer<typeof forecastQuerySchema>;

export const forecastMonthSchema = z.object({
  month: monthSchema,
  openingBalanceCents: centsSchema,
  incomeCents: centsSchema,
  expenseCents: centsSchema,
  /** Entradas − saídas do mês, que pode ser negativa. */
  leftoverCents: centsSchema,
  closingBalanceCents: centsSchema,
});
export type ForecastMonth = z.infer<typeof forecastMonthSchema>;

export const forecastResponseSchema = z.object({
  scenario: forecastScenarioSchema,
  months: z.array(forecastMonthSchema),
  /** O primeiro mês que fecha negativo, se houver (UC-091). */
  firstNegativeMonth: monthSchema.nullable(),
});
export type ForecastResponse = z.infer<typeof forecastResponseSchema>;

/**
 * Os três cenários de uma vez, que é como o gráfico desenha (UC-090).
 *
 * Existe como resposta própria porque pedir três vezes a mesma janela faria a
 * tela montar três requisições que só diferem num parâmetro — e o servidor
 * expande as ocorrências uma vez só para os três.
 */
export const forecastComparisonSchema = z.object({
  months: z.array(monthSchema),
  conservative: forecastResponseSchema,
  expected: forecastResponseSchema,
  optimistic: forecastResponseSchema,
});
export type ForecastComparison = z.infer<typeof forecastComparisonSchema>;

// ------------------------------------------------------------ poupança

/**
 * O plano é um por workspace — por isso `PUT`, não `POST` (UC-092).
 *
 * `superRefine` em vez de união discriminada porque a mensagem precisa apontar
 * o campo que falta: quem escolhe `FIXED` e não digita valor tem que ver o
 * erro no campo do valor, não um "formato inválido" no formulário inteiro.
 */
export const upsertSavingsPlanSchema = z
  .object({
    mode: SavingsPlanMode,
    amountCents: positiveCentsSchema.nullish(),
    percent: z.number().int().min(1).max(100).nullish(),
    startMonth: monthSchema,
    active: z.boolean().default(true),
  })
  .superRefine((value, ctx) => {
    if (value.mode === 'FIXED' && (value.amountCents ?? null) === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amountCents'],
        message: 'Diga quanto quer guardar por mês',
      });
    }
    if (value.mode === 'PERCENT_OF_INCOME' && (value.percent ?? null) === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['percent'],
        message: 'Diga qual percentual da renda quer guardar',
      });
    }
  });
export type UpsertSavingsPlanInput = z.infer<typeof upsertSavingsPlanSchema>;

export const savingsPlanSchema = z.object({
  workspaceId: uuidSchema,
  mode: SavingsPlanMode,
  amountCents: centsSchema.nullable(),
  percent: z.number().int().nullable(),
  startMonth: monthSchema,
  active: z.boolean(),
});
export type SavingsPlan = z.infer<typeof savingsPlanSchema>;

export const savingsMonthStatusSchema = z.object({
  month: monthSchema,
  targetCents: centsSchema,
  leftoverCents: centsSchema,
  coveredCents: centsSchema,
  shortfallCents: centsSchema,
});
export type SavingsMonthStatus = z.infer<typeof savingsMonthStatusSchema>;

export const goalAllocationSchema = z.object({
  goalId: uuidSchema,
  goalName: z.string(),
  requiredMonthlyCents: centsSchema,
  allocatedCents: centsSchema,
  covered: z.boolean(),
});
export type GoalAllocation = z.infer<typeof goalAllocationSchema>;

export const savingsPlanStatusSchema = z.object({
  plan: savingsPlanSchema.nullable(),
  months: z.array(savingsMonthStatusSchema),
  /** Na ordem em que disputam a sobra do mês. */
  goals: z.array(goalAllocationSchema),
  /** Quais metas ficam descobertas, explicitamente (UC-105). */
  uncoveredGoalIds: z.array(uuidSchema),
});
export type SavingsPlanStatus = z.infer<typeof savingsPlanStatusSchema>;

export const savingsStatusQuerySchema = z.object({
  months: z.coerce.number().int().min(1).max(MAX_FORECAST_MONTHS).default(6),
  from: monthSchema.optional(),
});
export type SavingsStatusQuery = z.infer<typeof savingsStatusQuerySchema>;

// --------------------------------------------- simulação "e se" (etapa 11)

/**
 * A hipótese que se quer testar contra a previsão.
 *
 * NADA DISTO É GRAVADO. A hipótese viaja no corpo da requisição, é usada para
 * calcular, e morre com a resposta — ver o topo de `simulation.ts` em
 * @fina/domain para o motivo (um previsto "de teste" esquecido no banco
 * passaria a contar na previsão de verdade e nos alertas).
 *
 * É por isso que o endpoint é `POST` sem criar nada, o que parece errado e
 * não é: o que justifica o POST aqui é o tamanho e a forma do corpo, não a
 * escrita. A requisição não leva `Idempotency-Key` porque não há o que
 * duplicar.
 */
export const hypotheticalItemSchema = z.object({
  label: z.string().min(1).max(120),
  type: z.enum(['INCOME', 'EXPENSE']),
  amountCents: positiveCentsSchema,
  frequency: z.enum(['ONCE', 'WEEKLY', 'MONTHLY', 'YEARLY']),
  startDate: isoDateSchema,
  endDate: isoDateSchema.nullish(),
});
export type HypotheticalItemInput = z.infer<typeof hypotheticalItemSchema>;

/** Uma compra parcelada hipotética: o caso que mais se simula. */
export const hypotheticalPurchaseSchema = z.object({
  label: z.string().min(1).max(120),
  totalCents: positiveCentsSchema,
  installments: z.number().int().min(2).max(48),
  firstDate: isoDateSchema,
});
export type HypotheticalPurchaseInput = z.infer<typeof hypotheticalPurchaseSchema>;

export const simulationInputSchema = z
  .object({
    scenario: forecastScenarioSchema.default('expected'),
    months: z.number().int().min(1).max(MAX_FORECAST_MONTHS).default(12),
    items: z.array(hypotheticalItemSchema).max(10).default([]),
    purchases: z.array(hypotheticalPurchaseSchema).max(10).default([]),
    /** `-20` simula perder um quinto da renda. Zero é "não mexer". */
    incomeDeltaPercent: z.number().int().min(-100).max(500).default(0),
  })
  .refine(
    (input) =>
      input.items.length > 0 || input.purchases.length > 0 || input.incomeDeltaPercent !== 0,
    {
      // Sem hipótese nenhuma a resposta seria a previsão atual comparada com
      // ela mesma: zero em toda linha. Recusar é melhor que devolver uma tela
      // de zeros que parece defeito.
      message: 'Informe ao menos uma hipótese para simular',
      path: ['items'],
    },
  );
export type SimulationInput = z.infer<typeof simulationInputSchema>;

export const simulationMonthSchema = z.object({
  month: monthSchema,
  baselineClosingCents: centsSchema,
  simulatedClosingCents: centsSchema,
  /** Simulado − base. Negativo é o que a hipótese custa. */
  deltaCents: centsSchema,
});
export type SimulationMonthDto = z.infer<typeof simulationMonthSchema>;

export const simulationGoalImpactSchema = z.object({
  goalId: uuidSchema,
  goalName: z.string(),
  baselineReachMonth: monthSchema.nullable(),
  simulatedReachMonth: monthSchema.nullable(),
  /** Meses de atraso; negativo antecipa. `null` = não dá para comparar. */
  delayMonths: z.number().int().nullable(),
  /** Fechava dentro da janela e deixou de fechar. */
  lostInWindow: z.boolean(),
});
export type SimulationGoalImpactDto = z.infer<typeof simulationGoalImpactSchema>;

export const simulationResponseSchema = z.object({
  scenario: forecastScenarioSchema,
  months: z.array(simulationMonthSchema),
  firstNegativeBaseline: monthSchema.nullable(),
  firstNegativeSimulated: monthSchema.nullable(),
  /** O custo total da hipótese: quanto muda o caixa no fim da janela. */
  endBalanceDeltaCents: centsSchema,
  goals: z.array(simulationGoalImpactSchema),
});
export type SimulationResponse = z.infer<typeof simulationResponseSchema>;
