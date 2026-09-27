/**
 * Projeção de meta (§9.6, UC-102). Puro: recebe os aportes, devolve a conta.
 *
 * A decisão que importa aqui é COMO SE MEDE O RITMO. Três definições de "média
 * dos aportes" competem e todas parecem razoáveis:
 *
 *   por aporte          soma ÷ quantidade de aportes
 *   por mês com aporte  soma ÷ meses em que houve aporte
 *   por mês corrido     soma ÷ meses decorridos          ← esta
 *
 * As duas primeiras fazem o mês em que a pessoa não guardou nada desaparecer
 * da conta, e é exatamente esse mês que atrasa a meta. Quem guardou R$ 600 em
 * janeiro e nada em fevereiro e março tem ritmo de R$ 200, não de R$ 600 — e
 * é a resposta de R$ 200 que faz a data projetada bater com a realidade.
 *
 * A janela é limitada (`lookbackMonths`) para que parar de guardar apareça: um
 * aporte único há dois anos não deve sustentar um ritmo para sempre.
 */

import { compareDates, monthKey, type ISODate } from '@fina/utils';
import { addMonthsToKey, monthsUntil, type MonthKey } from './forecast';

export interface GoalContributionSpec {
  date: ISODate;
  amountCents: number;
}

export interface GoalProjection {
  accumulatedCents: number;
  /** Quanto ainda falta. Nunca negativo. */
  remainingCents: number;
  /** Média mensal na janela recente, por meses CORRIDOS. */
  monthlyPaceCents: number;
  /**
   * Quando a meta fecha. Já alcançada: o mês em que foi alcançada. Ritmo zero
   * e ainda aberta: `null`, porque no ritmo atual ela não fecha nunca.
   */
  estimatedCompletionMonth: MonthKey | null;
  /** Para fechar no prazo. `null` quando a meta não tem prazo. */
  requiredMonthlyCents: number | null;
  reached: boolean;
  /** O ritmo atual dá conta do que o prazo exige. */
  onTrack: boolean;
}

const DEFAULT_LOOKBACK_MONTHS = 6;

const monthIndexOf = (month: MonthKey): number =>
  Number(month.slice(0, 4)) * 12 + (Number(month.slice(5, 7)) - 1);

export function projectGoal(
  contributions: readonly GoalContributionSpec[],
  targetCents: number,
  deadline: ISODate | null,
  referenceMonth: MonthKey,
  lookbackMonths: number = DEFAULT_LOOKBACK_MONTHS,
): GoalProjection {
  const accumulatedCents = contributions.reduce((acc, c) => acc + c.amountCents, 0);
  const remainingCents = Math.max(0, targetCents - accumulatedCents);
  const reached = accumulatedCents >= targetCents;

  // --- ritmo: só o que já aconteceu até o mês de referência conta.
  const untilReference = contributions.filter(
    (c) => monthIndexOf(monthKey(c.date)) <= monthIndexOf(referenceMonth),
  );

  let monthlyPaceCents = 0;
  if (untilReference.length > 0) {
    const firstMonth = untilReference.reduce(
      (earliest, c) => (compareDates(c.date, earliest) < 0 ? c.date : earliest),
      untilReference[0]!.date,
    );
    const decorridos = monthsUntil(monthKey(firstMonth), referenceMonth);
    const window = Math.max(1, Math.min(lookbackMonths, decorridos));
    const windowStart = monthIndexOf(referenceMonth) - window + 1;

    const inWindow = untilReference
      .filter((c) => monthIndexOf(monthKey(c.date)) >= windowStart)
      .reduce((acc, c) => acc + c.amountCents, 0);

    monthlyPaceCents = Math.round(inWindow / window);
  }

  // --- quando fecha
  let estimatedCompletionMonth: MonthKey | null = null;
  if (reached) {
    // O mês do aporte que ATINGIU o alvo, não o do último aporte.
    const ordered = contributions.slice().sort((a, b) => compareDates(a.date, b.date));
    let running = 0;
    for (const c of ordered) {
      running += c.amountCents;
      if (running >= targetCents) {
        estimatedCompletionMonth = monthKey(c.date);
        break;
      }
    }
  } else if (monthlyPaceCents > 0) {
    estimatedCompletionMonth = addMonthsToKey(
      referenceMonth,
      Math.ceil(remainingCents / monthlyPaceCents),
    );
  }

  // --- o prazo
  const requiredMonthlyCents = deadline
    ? Math.ceil(remainingCents / monthsUntil(referenceMonth, monthKey(deadline)))
    : null;

  const onTrack = reached
    ? true
    : requiredMonthlyCents === null
      ? monthlyPaceCents > 0
      : monthlyPaceCents >= requiredMonthlyCents;

  return {
    accumulatedCents,
    remainingCents,
    monthlyPaceCents,
    estimatedCompletionMonth,
    requiredMonthlyCents,
    reached,
    onTrack,
  };
}
