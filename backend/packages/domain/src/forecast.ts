/**
 * Previsão de fluxo de caixa e plano de poupança (§9.6, UC-089 a UC-095,
 * UC-105). Puro: recebe saldo, ocorrências e metas, devolve os meses.
 *
 * A decisão que organiza este arquivo é a ASSIMETRIA DOS CENÁRIOS.
 *
 * A especificação diz "conservador = só CONFIRMED e os valores mínimos". Lido
 * ao pé da letra, o conservador jogaria fora as despesas incertas junto com as
 * receitas incertas — e mostraria MAIS dinheiro sobrando que o esperado. Quem
 * tem R$ 3.000 de conserto de carro marcado como incerto veria exatamente esse
 * risco sumir justo no cenário que existe para mostrá-lo. O título do UC-090 é
 * "ver o melhor e o PIOR caso", e é esse o sentido implementado aqui:
 *
 *   conservador   pior caso:  receita só CONFIRMED e no mínimo
 *                             despesa TODA e no máximo
 *   esperado      CONFIRMED + PROBABLE dos dois lados, pelo valor do meio
 *   otimista      melhor caso: receita TODA e no máximo
 *                              despesa só CONFIRMED e no mínimo
 *
 * O que NÃO varia por cenário: parcela de cartão, fatura em aberto e orçamento
 * já consumido. Esses valores não são uma aposta sobre o futuro — já estão
 * contratados —, então entram iguais nos três cenários.
 */

import { compareDates, monthKey, type ISODate } from '@fina/utils';
import type { ForecastScenario, PlannedCertainty } from '@fina/contracts';
import { assertNever } from './assert';
import { RuleViolation } from './errors';

/** Chave de mês, `YYYY-MM`. É o eixo de toda a previsão. */
export type MonthKey = string;

export type { ForecastScenario };

/** O teto de UC-089. Mais que isso é chute com cara de número. */
export const MAX_FORECAST_MONTHS = 24;

/**
 * Uma ocorrência prevista, já expandida e já filtrada por quem chamou.
 *
 * Não tem `status`: ocorrência `SKIPPED` ou já realizada não chega aqui. Quem
 * monta a lista (o `core`) descarta antes, porque é ele que sabe o que virou
 * transação.
 */
export interface ForecastOccurrence {
  date: ISODate;
  type: 'INCOME' | 'EXPENSE';
  amountCents: number;
  minCents: number | null;
  maxCents: number | null;
  certainty: PlannedCertainty;
}

/** Parcela futura de cartão. Vazio até a etapa 8 preencher. */
export interface ForecastInstallment {
  date: ISODate;
  amountCents: number;
}

/** Fatura em aberto. Vazio até a etapa 8 preencher. */
export interface ForecastInvoice {
  dueDate: ISODate;
  amountCents: number;
}

/** Orçamento de categoria variável ainda não consumido. Etapa 7 preenche. */
export interface ForecastBudget {
  month: MonthKey;
  remainingCents: number;
}

export interface ForecastInput {
  /** Saldo somado das contas no início da janela. */
  openingBalanceCents: number;
  from: MonthKey;
  months: number;
  scenario: ForecastScenario;
  occurrences: readonly ForecastOccurrence[];
  installments?: readonly ForecastInstallment[];
  openInvoices?: readonly ForecastInvoice[];
  variableBudgets?: readonly ForecastBudget[];
}

export interface ForecastMonth {
  month: MonthKey;
  openingBalanceCents: number;
  incomeCents: number;
  expenseCents: number;
  /** Entradas − saídas do mês. Não confundir com o saldo final. */
  leftoverCents: number;
  closingBalanceCents: number;
}

export interface Forecast {
  scenario: ForecastScenario;
  months: ForecastMonth[];
  /** O primeiro mês que FECHA negativo, ou `null` (UC-091). */
  firstNegativeMonth: MonthKey | null;
}

const monthIndexOf = (month: MonthKey): number =>
  Number(month.slice(0, 4)) * 12 + (Number(month.slice(5, 7)) - 1);

const monthAt = (index: number): MonthKey =>
  `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;

/**
 * Soma meses a uma chave `YYYY-MM`.
 *
 * Não se chama `addMonths` porque `@fina/utils` já exporta um com esse nome
 * que opera sobre data completa. Os dois saem do mesmo `index.ts` do domínio,
 * e um colidiria com o outro silenciosamente.
 */
export function addMonthsToKey(month: MonthKey, delta: number): MonthKey {
  return monthAt(monthIndexOf(month) + delta);
}

/**
 * Quantos meses de `from` até `to`, contando os dois. Nunca menos que 1.
 *
 * O piso de 1 é o que impede divisão por zero quando o prazo é o próprio mês,
 * e resposta negativa quando o prazo já passou — nos dois casos a resposta
 * honesta é "você precisa disso agora".
 */
export function monthsUntil(from: MonthKey, to: MonthKey): number {
  return Math.max(1, monthIndexOf(to) - monthIndexOf(from) + 1);
}

/** Qual ponta da faixa este cenário usa para este tipo de lançamento. */
function amountFor(occurrence: ForecastOccurrence, scenario: ForecastScenario): number | null {
  const { type, amountCents, minCents, maxCents, certainty } = occurrence;
  const low = minCents ?? amountCents;
  const high = maxCents ?? amountCents;

  switch (scenario) {
    case 'conservative':
      // Pior caso: a receita que não é certa não vem; a despesa vem inteira.
      if (type === 'INCOME') return certainty === 'CONFIRMED' ? low : null;
      return high;
    case 'expected':
      return certainty === 'UNCERTAIN' ? null : amountCents;
    case 'optimistic':
      // Melhor caso: toda receita vem; só a despesa certa acontece.
      if (type === 'INCOME') return high;
      return certainty === 'CONFIRMED' ? low : null;
    default:
      return assertNever(scenario, 'cenário de previsão');
  }
}

export function computeForecast(input: ForecastInput): Forecast {
  const { openingBalanceCents, from, months, scenario } = input;

  if (!Number.isInteger(months) || months < 1 || months > MAX_FORECAST_MONTHS) {
    throw new RuleViolation(
      `A previsão vai de 1 a ${MAX_FORECAST_MONTHS} meses`,
      'FORECAST_RANGE_INVALID',
    );
  }

  const first = monthIndexOf(from);
  const keys = Array.from({ length: months }, (_, i) => monthAt(first + i));
  const income = new Map<MonthKey, number>(keys.map((k) => [k, 0]));
  const expense = new Map<MonthKey, number>(keys.map((k) => [k, 0]));

  const add = (into: Map<MonthKey, number>, month: MonthKey, cents: number): void => {
    const current = into.get(month);
    if (current === undefined) return; // fora da janela
    into.set(month, current + cents);
  };

  for (const occurrence of input.occurrences) {
    const value = amountFor(occurrence, scenario);
    if (value === null) continue;
    add(occurrence.type === 'INCOME' ? income : expense, monthKey(occurrence.date), value);
  }

  // Já contratados: entram iguais nos três cenários.
  for (const installment of input.installments ?? []) {
    add(expense, monthKey(installment.date), installment.amountCents);
  }
  for (const invoice of input.openInvoices ?? []) {
    add(expense, monthKey(invoice.dueDate), invoice.amountCents);
  }
  for (const budget of input.variableBudgets ?? []) {
    add(expense, budget.month, budget.remainingCents);
  }

  let balance = openingBalanceCents;
  let firstNegativeMonth: MonthKey | null = null;
  const result: ForecastMonth[] = [];

  for (const month of keys) {
    const incomeCents = income.get(month) ?? 0;
    const expenseCents = expense.get(month) ?? 0;
    const leftoverCents = incomeCents - expenseCents;
    const opening = balance;
    balance = opening + leftoverCents;

    if (balance < 0 && firstNegativeMonth === null) firstNegativeMonth = month;

    result.push({
      month,
      openingBalanceCents: opening,
      incomeCents,
      expenseCents,
      leftoverCents,
      closingBalanceCents: balance,
    });
  }

  return { scenario, months: result, firstNegativeMonth };
}

// ------------------------------------------------------------ poupança

export interface SavingsPlanSpec {
  mode: 'FIXED' | 'PERCENT_OF_INCOME';
  amountCents: number | null;
  percent: number | null;
  startMonth: MonthKey;
  active: boolean;
}

export interface SavingsGoalSpec {
  id: string;
  targetCents: number;
  deadline: ISODate | null;
  /** Menor vem primeiro quando a sobra não cobre todas (UC-105). */
  priority: number;
  accumulatedCents: number;
  completed: boolean;
}

export interface SavingsMonthStatus {
  month: MonthKey;
  /** Quanto o plano manda guardar neste mês. */
  targetCents: number;
  /** A sobra prevista do mês, que pode ser negativa. */
  leftoverCents: number;
  coveredCents: number;
  shortfallCents: number;
}

export interface GoalAllocation {
  goalId: string;
  /** (alvo − acumulado) ÷ meses até o prazo. Sem prazo, zero. */
  requiredMonthlyCents: number;
  /** O que a sobra do primeiro mês alcança, respeitada a prioridade. */
  allocatedCents: number;
  covered: boolean;
}

export interface SavingsStatus {
  months: SavingsMonthStatus[];
  /** Na ordem em que disputam a sobra. */
  goals: GoalAllocation[];
  uncoveredGoalIds: string[];
}

/**
 * O que o plano manda guardar num mês.
 *
 * `PERCENT_OF_INCOME` usa a receita PREVISTA daquele mês, não a do mês
 * passado: o plano é sobre o que vai entrar, e é isso que muda o valor entre
 * um mês com décimo terceiro e um mês comum.
 */
export function savingsTargetFor(
  plan: SavingsPlanSpec | null,
  month: SavingsMonthStatus['month'],
  incomeCents: number,
): number {
  if (!plan || !plan.active) return 0;
  if (monthIndexOf(month) < monthIndexOf(plan.startMonth)) return 0;

  switch (plan.mode) {
    case 'FIXED':
      return plan.amountCents ?? 0;
    case 'PERCENT_OF_INCOME':
      return Math.round((incomeCents * (plan.percent ?? 0)) / 100);
    default:
      return assertNever(plan.mode, 'modo do plano de poupança');
  }
}

/**
 * A ordem em que as metas disputam a sobra (UC-105).
 *
 * Exportada porque DUAS telas respondem perguntas sobre essa fila — o plano de
 * poupança ("quem recebe este mês") e o simulador ("esta compra atrasa qual
 * meta") — e duas implementações da mesma fila acabariam dando respostas
 * diferentes sobre quem vem primeiro. Isso é pior que a duplicação de código:
 * é a aplicação se contradizendo em duas telas que a pessoa olha em sequência.
 *
 * Metas concluídas saem da fila: não disputam o que já conquistaram.
 */
export function orderSavingsGoals(goals: readonly SavingsGoalSpec[]): SavingsGoalSpec[] {
  return goals
    .filter((g) => !g.completed)
    .slice()
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      // Empate: quem vence antes disputa primeiro. Sem prazo vai para o fim.
      if (a.deadline && b.deadline) return compareDates(a.deadline, b.deadline);
      if (a.deadline) return -1;
      if (b.deadline) return 1;
      return a.id.localeCompare(b.id);
    });
}

/**
 * O status do plano e a disputa das metas pela sobra (UC-093, UC-105).
 *
 * A distribuição olha a sobra do PRIMEIRO mês da previsão, não a soma da
 * janela: a pergunta que a tela faz é "o que eu consigo guardar este mês, e
 * para quem vai". Somar doze meses diria que tudo cabe, o que é verdade e
 * inútil.
 */
export function savingsPlan(
  forecast: Forecast,
  plan: SavingsPlanSpec | null,
  goals: readonly SavingsGoalSpec[],
): SavingsStatus {
  const months: SavingsMonthStatus[] = forecast.months.map((m) => {
    const targetCents = savingsTargetFor(plan, m.month, m.incomeCents);
    const available = Math.max(0, m.leftoverCents);
    const coveredCents = Math.min(targetCents, available);

    return {
      month: m.month,
      targetCents,
      leftoverCents: m.leftoverCents,
      coveredCents,
      shortfallCents: targetCents - coveredCents,
    };
  });

  const firstMonth = forecast.months[0]?.month ?? null;

  const ordered = orderSavingsGoals(goals);

  let available = Math.max(0, forecast.months[0]?.leftoverCents ?? 0);
  const allocations: GoalAllocation[] = ordered.map((goal) => {
    const missing = Math.max(0, goal.targetCents - goal.accumulatedCents);
    const requiredMonthlyCents =
      goal.deadline && firstMonth
        ? Math.ceil(missing / monthsUntil(firstMonth, monthKey(goal.deadline)))
        : 0;

    const allocatedCents = Math.min(available, requiredMonthlyCents);
    available -= allocatedCents;

    return {
      goalId: goal.id,
      requiredMonthlyCents,
      allocatedCents,
      covered: allocatedCents >= requiredMonthlyCents,
    };
  });

  return {
    months,
    goals: allocations,
    uncoveredGoalIds: allocations.filter((a) => !a.covered).map((a) => a.goalId),
  };
}
