/**
 * Simulação "e se" (etapa 11). Puro: recebe a previsão de base e a hipótese,
 * devolve as duas previsões lado a lado.
 *
 * POR QUE ISTO EXISTE. A §1 diz que o objetivo da Fina é controlar e
 * **prever**. Prever já está pronto: a tela de previsão mostra 24 meses em
 * três cenários. Mas a previsão responde "o que vai acontecer se nada mudar",
 * e nenhuma decisão financeira tem essa forma. As decisões têm a forma "e se
 * eu fizer isto?" — e para essa pergunta não havia tela nenhuma.
 *
 * A diferença entre as duas é a diferença entre um extrato do futuro e uma
 * ferramenta de decisão.
 *
 * ---
 *
 * AS DECISÕES QUE ORGANIZAM O ARQUIVO.
 *
 *   1. A HIPÓTESE NÃO É GRAVADA. Nenhuma função aqui escreve nada, e a API
 *      recebe a hipótese no corpo da requisição em vez de criar um
 *      `PlannedItem` "de teste". Um previsto de teste que alguém esquecesse de
 *      apagar passaria a contar na previsão de verdade, nos alertas e no plano
 *      de poupança — e o erro apareceria como um aviso de saldo negativo que
 *      ninguém entenderia. Simulação que deixa resíduo é pior que não ter
 *      simulação.
 *
 *   2. A HIPÓTESE É `CONFIRMED` NOS TRÊS CENÁRIOS. Quem simula uma compra
 *      está decidindo fazê-la; ela não é uma aposta sobre o mundo, é uma
 *      aposta sobre a própria vontade. Marcá-la como incerta a faria sumir do
 *      cenário otimista — e a pergunta "no melhor caso eu consigo?" passaria a
 *      ser respondida por uma previsão onde a compra não acontece, o que é
 *      uma resposta inútil e enganosa ao mesmo tempo.
 *
 *   3. O RESULTADO É UMA COMPARAÇÃO, NÃO UMA PREVISÃO. Devolver só a previsão
 *      simulada deixaria para a tela o trabalho de guardar a anterior e
 *      subtrair — e a tela erraria, porque as duas precisam ter sido
 *      calculadas com o MESMO cenário, a mesma janela e o mesmo saldo
 *      inicial. A comparação é calculada aqui, onde isso é garantido.
 *
 *   4. O IMPACTO NA META É O QUE A PESSOA QUER SABER. "Seu saldo em
 *      dezembro cai R$ 4.200" exige que quem lê traduza o número para a
 *      própria vida. "Isto atrasa a sua meta Viagem em 5 meses" já é a
 *      tradução. É a mesma informação, e só a segunda é uma resposta.
 */

import { dayOfWeek, daysInMonth, toISODate, type ISODate } from '@fina/utils';
import type { PlannedFrequency } from '@fina/contracts';
import {
  addMonthsToKey,
  computeForecast,
  orderSavingsGoals,
  type Forecast,
  type ForecastInput,
  type ForecastOccurrence,
  type MonthKey,
  type SavingsGoalSpec,
  type SavingsPlanSpec,
} from './forecast';
import { installmentDates, splitInstallments } from './invoices';
import { expandOccurrences, type PlannedItemSpec } from './planned';
import { RuleViolation } from './errors';

/** Um lançamento que não existe: o que se está pensando em assumir. */
export interface HypotheticalItem {
  label: string;
  type: 'INCOME' | 'EXPENSE';
  amountCents: number;
  frequency: PlannedFrequency;
  startDate: ISODate;
  /** `null` = sem fim dentro da janela. Ignorado em `ONCE`. */
  endDate: ISODate | null;
}

/** Uma compra parcelada hipotética: o caso que mais se simula. */
export interface HypotheticalPurchase {
  label: string;
  totalCents: number;
  installments: number;
  firstDate: ISODate;
}

export interface SimulationSpec {
  items?: readonly HypotheticalItem[];
  purchases?: readonly HypotheticalPurchase[];
  /**
   * Mudança na renda, em pontos percentuais: `-20` simula perder um quinto do
   * que entra. Aplicado a TODA receita prevista da janela.
   */
  incomeDeltaPercent?: number;
}

export interface SimulationMonth {
  month: MonthKey;
  baselineClosingCents: number;
  simulatedClosingCents: number;
  /** Simulado − base. Negativo é o que a hipótese custa. */
  deltaCents: number;
}

export interface SimulationGoalImpact {
  goalId: string;
  baselineReachMonth: MonthKey | null;
  simulatedReachMonth: MonthKey | null;
  /**
   * Meses de atraso. Negativo antecipa. `null` quando a comparação não pode
   * ser feita — a meta não fecha dentro da janela num dos dois lados, e
   * inventar um número ali seria afirmar o que não se sabe.
   */
  delayMonths: number | null;
  /** Fechava dentro da janela e deixou de fechar. O pior resultado possível. */
  lostInWindow: boolean;
}

export interface SimulationResult {
  baseline: Forecast;
  simulated: Forecast;
  months: SimulationMonth[];
  /** O primeiro mês que fecha no vermelho, de cada lado. */
  firstNegativeBaseline: MonthKey | null;
  firstNegativeSimulated: MonthKey | null;
  /** Quanto o caixa do ÚLTIMO mês da janela muda. O custo total da hipótese. */
  endBalanceDeltaCents: number;
  goals: SimulationGoalImpact[];
}

/** Teto por chamada. Mais que isso não é simulação, é outro orçamento. */
const MAX_HYPOTHETICALS = 10;

/**
 * Quando cada meta fecha, gastando a sobra prevista mês a mês.
 *
 * Isto responde a uma pergunta que nem `projectGoal` nem `savingsPlan`
 * respondiam. O `projectGoal` projeta pelo RITMO PASSADO dos aportes — bom
 * para "no ritmo atual, quando fecha?". O `savingsPlan` olha só o PRIMEIRO mês
 * — bom para "quem recebe este mês". Nenhum dos dois atravessa a janela, e é
 * exatamente isso que a comparação do simulador precisa: se a sobra dos
 * próximos doze meses mudar, em que mês cada meta passa a fechar.
 *
 * Sem plano de poupança, o que se guarda é a SOBRA do mês. É a suposição
 * generosa, e é a certa: quem não escreveu um plano não está guardando zero,
 * está guardando o que sobra. Supor zero faria toda meta parecer inalcançável
 * para quem nunca abriu a tela de plano.
 *
 * A fila é a de `orderSavingsGoals`, a mesma do plano de poupança — ver o
 * comentário de lá para o motivo.
 */
export function projectGoalReach(
  forecast: Forecast,
  plan: SavingsPlanSpec | null,
  goals: readonly SavingsGoalSpec[],
): Map<string, MonthKey | null> {
  const ordered = orderSavingsGoals(goals);
  const accumulated = new Map(ordered.map((g) => [g.id, g.accumulatedCents]));
  const reached = new Map<string, MonthKey | null>(ordered.map((g) => [g.id, null]));

  // Meta já alcançada antes da janela: fecha "agora", não "nunca".
  const firstMonth = forecast.months[0]?.month ?? null;
  for (const goal of ordered) {
    if (goal.accumulatedCents >= goal.targetCents) reached.set(goal.id, firstMonth);
  }

  for (const month of forecast.months) {
    const leftover = Math.max(0, month.leftoverCents);

    // COM plano: guarda o que o plano manda, limitado pelo que sobrou — é a
    // mesma conta do `savingsPlan` (`coveredCents`), e tem que ser a mesma,
    // senão as duas telas discordam sobre quanto se guarda num mês.
    //
    // SEM plano: guarda a sobra. Supor zero aqui faria toda meta parecer
    // inalcançável para quem nunca abriu a tela de plano de poupança — e
    // quem não escreveu um plano não está guardando zero, está guardando o
    // que sobra.
    const savable = plan?.active
      ? Math.min(
          leftover,
          Math.max(
            0,
            plan.mode === 'FIXED'
              ? (plan.amountCents ?? 0)
              : Math.round((month.incomeCents * (plan.percent ?? 0)) / 100),
          ),
        )
      : leftover;

    if (savable <= 0) continue;

    let available = savable;
    for (const goal of ordered) {
      if (available <= 0) break;
      if (reached.get(goal.id)) continue;

      const have = accumulated.get(goal.id) ?? 0;
      const missing = goal.targetCents - have;
      if (missing <= 0) {
        reached.set(goal.id, month.month);
        continue;
      }

      const put = Math.min(available, missing);
      accumulated.set(goal.id, have + put);
      available -= put;

      if (have + put >= goal.targetCents) reached.set(goal.id, month.month);
    }
  }

  return reached;
}

/**
 * As ocorrências que um lançamento hipotético gera na janela.
 *
 * Reusa `expandOccurrences` montando um `PlannedItemSpec` descartável, em vez
 * de reimplementar o calendário. Isso não é economia de linhas: é o que faz a
 * hipótese cair no dia 28 de fevereiro pelas MESMAS regras do previsto de
 * verdade — a regra do dia 31, que é a parte do projeto onde errar é mais
 * fácil (ver o topo de `planned.ts`).
 */
function occurrencesOf(item: HypotheticalItem, from: ISODate, to: ISODate): ForecastOccurrence[] {
  const spec: PlannedItemSpec = {
    id: 'hipotese',
    frequency: item.frequency,
    interval: 1,
    dayOfMonth: item.frequency === 'WEEKLY' ? null : Number(item.startDate.slice(8, 10)),
    dayOfWeek: item.frequency === 'WEEKLY' ? dayOfWeek(item.startDate) : null,
    startDate: item.startDate,
    endDate: item.endDate,
    amountMode: 'FIXED',
    amountCents: item.amountCents,
    minCents: null,
    maxCents: null,
    estimateFromLastN: null,
    estimateMode: 'MEDIAN',
    // Decisão 2: a hipótese conta nos três cenários.
    certainty: 'CONFIRMED',
  };

  return expandOccurrences(spec, [], from, to, {}).map((occurrence) => ({
    date: occurrence.date,
    type: item.type,
    amountCents: occurrence.amountCents,
    minCents: null,
    maxCents: null,
    certainty: 'CONFIRMED' as const,
  }));
}

/**
 * Roda a previsão duas vezes — sem a hipótese e com ela — e compara.
 *
 * `baseline` é o `ForecastInput` que a tela de previsão já usa, montado pelo
 * `core`. Receber o input inteiro, e não os pedaços, é o que garante a decisão
 * 3: as duas previsões saem do mesmo saldo inicial, da mesma janela e do mesmo
 * cenário por construção, porque a segunda é a primeira com acréscimos.
 */
export function simulate(
  baselineInput: ForecastInput,
  spec: SimulationSpec,
  goalContext?: { plan: SavingsPlanSpec | null; goals: readonly SavingsGoalSpec[] },
): SimulationResult {
  const items = spec.items ?? [];
  const purchases = spec.purchases ?? [];

  if (items.length + purchases.length > MAX_HYPOTHETICALS) {
    throw new RuleViolation(
      `A simulação aceita até ${MAX_HYPOTHETICALS} hipóteses por vez`,
      'SIMULATION_TOO_MANY',
    );
  }

  // A janela em datas, a partir da janela em meses. O fim é o ÚLTIMO DIA do
  // último mês: fechar em 28 cortaria silenciosamente as ocorrências dos dias
  // 29, 30 e 31 — e o aluguel do dia 30 desapareceria só do último mês da
  // previsão, que é o tipo de erro que ninguém vê.
  const from = `${baselineInput.from}-01` as ISODate;
  const lastMonth = addMonthsToKey(baselineInput.from, baselineInput.months - 1);
  const to = lastDayOf(lastMonth);

  const extraOccurrences: ForecastOccurrence[] = items.flatMap((item) =>
    occurrencesOf(item, from, to),
  );

  // A compra parcelada entra como PARCELA, não como ocorrência: é assim que a
  // previsão de verdade trata parcela de cartão, e as duas precisam somar no
  // mesmo lugar para que o total do mês não dependa de como a despesa nasceu.
  const extraInstallments = purchases.flatMap((purchase) => {
    const values = splitInstallments(purchase.totalCents, purchase.installments);
    const dates = installmentDates(purchase.firstDate, purchase.installments);
    return values.map((amountCents, i) => ({ date: dates[i]!, amountCents }));
  });

  const delta = spec.incomeDeltaPercent ?? 0;
  const scaled =
    delta === 0
      ? baselineInput.occurrences
      : baselineInput.occurrences.map((occurrence) =>
          occurrence.type === 'INCOME'
            ? {
                ...occurrence,
                amountCents: Math.round((occurrence.amountCents * (100 + delta)) / 100),
                minCents:
                  occurrence.minCents === null
                    ? null
                    : Math.round((occurrence.minCents * (100 + delta)) / 100),
                maxCents:
                  occurrence.maxCents === null
                    ? null
                    : Math.round((occurrence.maxCents * (100 + delta)) / 100),
              }
            : occurrence,
        );

  const baseline = computeForecast(baselineInput);
  const simulated = computeForecast({
    ...baselineInput,
    occurrences: [...scaled, ...extraOccurrences],
    installments: [...(baselineInput.installments ?? []), ...extraInstallments],
  });

  const months: SimulationMonth[] = baseline.months.map((month, i) => {
    const after = simulated.months[i];
    return {
      month: month.month,
      baselineClosingCents: month.closingBalanceCents,
      simulatedClosingCents: after?.closingBalanceCents ?? month.closingBalanceCents,
      deltaCents:
        (after?.closingBalanceCents ?? month.closingBalanceCents) - month.closingBalanceCents,
    };
  });

  const goals: SimulationGoalImpact[] = [];
  if (goalContext) {
    const before = projectGoalReach(baseline, goalContext.plan, goalContext.goals);
    const after = projectGoalReach(simulated, goalContext.plan, goalContext.goals);

    for (const goal of orderSavingsGoals(goalContext.goals)) {
      const baselineReachMonth = before.get(goal.id) ?? null;
      const simulatedReachMonth = after.get(goal.id) ?? null;

      goals.push({
        goalId: goal.id,
        baselineReachMonth,
        simulatedReachMonth,
        delayMonths:
          baselineReachMonth && simulatedReachMonth
            ? monthDistance(baselineReachMonth, simulatedReachMonth)
            : null,
        lostInWindow: Boolean(baselineReachMonth) && !simulatedReachMonth,
      });
    }
  }

  return {
    baseline,
    simulated,
    months,
    firstNegativeBaseline: baseline.firstNegativeMonth,
    firstNegativeSimulated: simulated.firstNegativeMonth,
    endBalanceDeltaCents: months[months.length - 1]?.deltaCents ?? 0,
    goals,
  };
}

const monthDistance = (from: MonthKey, to: MonthKey): number =>
  Number(to.slice(0, 4)) * 12 +
  Number(to.slice(5, 7)) -
  (Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)));

/** O último dia de um mês `YYYY-MM`, como data. */
function lastDayOf(month: MonthKey): ISODate {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  return toISODate(year, monthNumber, daysInMonth(year, monthNumber));
}
