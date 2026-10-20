/**
 * Planejamento (§9.6, UC-074 a UC-088). Puro: recebe o item, as exceções e o
 * que já foi realizado, devolve as ocorrências do período.
 *
 * As ocorrências NÃO são gravadas. Um item mensal sem fim geraria linhas para
 * sempre, e cada edição precisaria reescrever o futuro. Elas são calculadas na
 * leitura, e o banco guarda apenas as EXCEÇÕES (`PlannedOverride`) e as
 * ocorrências que viraram transação. É a mesma escolha do saldo (§8.6).
 *
 * Três regras moram aqui, e nenhuma pode estar espalhada:
 *
 *   1. O DIA 31. O dia que não existe no mês vira o último dia dele, e o mês
 *      seguinte VOLTA ao dia nominal. O dia 31 é a âncora, não o resultado do
 *      mês anterior — somar um mês à data já ajustada produz 31/01 → 28/02 →
 *      28/03 e nunca mais volta.
 *
 *   2. A IDENTIDADE. `occurrenceDate` é sempre a data ORIGINAL, mesmo quando a
 *      ocorrência foi adiada. É ela que vai para `Transaction.plannedDate`, e é
 *      a unique parcial `(plannedItemId, plannedDate)` que impede confirmar a
 *      mesma ocorrência duas vezes — na tela ou pelo cron (UC-082, UC-086). A
 *      data nova é só onde a ocorrência APARECE.
 *
 *   3. O QUE SOME E O QUE FICA. `SKIPPED` continua sendo devolvido, com a
 *      situação. Quem monta a previsão descarta; quem monta o previsto ×
 *      realizado precisa dele para dizer "não ocorreu" (UC-085, UC-088).
 */

import {
  clampDayToMonth,
  compareDates,
  dayOfWeek,
  partsOf,
  toISODate,
  type ISODate,
} from '@fina/utils';
import type {
  PlannedAmountMode,
  PlannedCertainty,
  PlannedEstimateMode,
  PlannedFrequency,
  PlannedOverrideStatus,
} from '@fina/contracts';
import { assertNever, invariant } from './assert';
import { DomainError, RuleViolation } from './errors';

/**
 * A situação de uma ocorrência, derivada — não existe coluna para ela.
 *
 * `POSTPONED` não está aqui de propósito: adiar não é um destino, é um
 * deslocamento. A ocorrência adiada continua `PENDING` e diz `postponed: true`.
 * Misturar as duas coisas obrigaria toda contagem de "o que ainda vai
 * acontecer" a listar dois status em vez de um.
 */
export type OccurrenceStatus = 'PENDING' | 'SKIPPED' | 'REALIZED';

/** O que o domínio precisa saber de um `PlannedItem`. Nada de Prisma. */
export interface PlannedItemSpec {
  id: string;
  frequency: PlannedFrequency;
  /** A cada N períodos. Ignorado em `ONCE`. */
  interval: number;
  dayOfMonth: number | null;
  /** 0 = domingo. Só em `WEEKLY`. */
  dayOfWeek: number | null;
  startDate: ISODate;
  endDate: ISODate | null;
  amountMode: PlannedAmountMode;
  /** FIXED: o valor. VARIABLE: o padrão. RANGE: o esperado. */
  amountCents: number | null;
  minCents: number | null;
  maxCents: number | null;
  estimateFromLastN: number | null;
  /** Qual estatística resume as últimas N realizações (etapa 11). */
  estimateMode: PlannedEstimateMode;
  certainty: PlannedCertainty;
}

/** Uma exceção. `occurrenceDate` é sempre a data original. */
export interface PlannedOverrideSpec {
  occurrenceDate: ISODate;
  status: PlannedOverrideStatus;
  amountCents: number | null;
  newDate: ISODate | null;
}

export interface Occurrence {
  plannedItemId: string;
  /** A IDENTIDADE: data original, mesmo adiada. Vai para `plannedDate`. */
  occurrenceDate: ISODate;
  /** Onde a ocorrência aparece no calendário. Difere quando adiada. */
  date: ISODate;
  amountCents: number;
  /** Só em `RANGE`, para os cenários da previsão (etapa 5). */
  minCents: number | null;
  maxCents: number | null;
  certainty: PlannedCertainty;
  status: OccurrenceStatus;
  postponed: boolean;
  /** O valor veio de um override, não do item. */
  adjusted: boolean;
  /** `VARIABLE` sem valor digitado: o valor é uma estimativa (UC-075). */
  estimated: boolean;
}

export interface OccurrenceContext {
  /** Datas ORIGINAIS que já viraram transação. */
  realized?: readonly ISODate[];
  /** `VARIABLE`: o resultado de `estimateVariable`, que precisa do banco. */
  estimatedCents?: number | null;
}

/**
 * Rede contra laço infinito. Não é um limite de produto: a janela pedida é que
 * limita o resultado. Se este número for alcançado, há bug no passo.
 */
const MAX_STEPS = 10_000;

const monthIndex = (date: ISODate): number => {
  const { year, month } = partsOf(date);
  return year * 12 + (month - 1);
};

const daysBetween = (a: ISODate, b: ISODate): number => {
  const pa = partsOf(a);
  const pb = partsOf(b);
  const ms = Date.UTC(pb.year, pb.month - 1, pb.day) - Date.UTC(pa.year, pa.month - 1, pa.day);
  return Math.round(ms / 86_400_000);
};

const addDaysTo = (date: ISODate, days: number): ISODate => {
  const { year, month, day } = partsOf(date);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return toISODate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
};

/** A primeira data `>= startDate` que cai no dia da semana pedido. */
function firstWeekly(item: PlannedItemSpec): ISODate {
  if (item.dayOfWeek === null) return item.startDate;
  const shift = (item.dayOfWeek - dayOfWeek(item.startDate) + 7) % 7;
  return shift === 0 ? item.startDate : addDaysTo(item.startDate, shift);
}

/**
 * As datas da série dentro de `[from, to]`, sem olhar overrides.
 *
 * Exportada porque a regra do dia 31 merece teste próprio: é o critério de
 * aceite UC-081 e o erro mais fácil de cometer do projeto.
 */
export function plannedDates(item: PlannedItemSpec, from: ISODate, to: ISODate): ISODate[] {
  if (compareDates(from, to) > 0) return [];
  invariant(item.interval >= 1, 'interval de item previsto precisa ser >= 1');

  // O fim efetivo: o que o usuário pediu ou o fim do item, o que vier primeiro.
  const limit = item.endDate && compareDates(item.endDate, to) < 0 ? item.endDate : to;
  if (compareDates(item.startDate, limit) > 0) return [];

  if (item.frequency === 'ONCE') {
    // `interval`, `dayOfMonth` e `dayOfWeek` são ignorados (§8.4 e UC-081).
    return compareDates(item.startDate, from) >= 0 ? [item.startDate] : [];
  }

  const dates: ISODate[] = [];
  const start = partsOf(item.startDate);

  // Onde começar a iterar. Pular direto para perto de `from` evita andar semana
  // por semana desde um item que começou há dez anos. O passo é recuado de
  // propósito: a ocorrência do próprio mês de `from` pode cair antes dele.
  const skip = (() => {
    switch (item.frequency) {
      case 'WEEKLY': {
        const gap = daysBetween(firstWeekly(item), from);
        return Math.max(0, Math.floor(gap / (7 * item.interval)));
      }
      case 'MONTHLY': {
        const gap = monthIndex(from) - monthIndex(item.startDate);
        return Math.max(0, Math.floor(gap / item.interval));
      }
      case 'YEARLY': {
        const gap = partsOf(from).year - start.year;
        return Math.max(0, Math.floor(gap / item.interval));
      }
      default:
        return assertNever(item.frequency, 'frequência de item previsto');
    }
  })();

  for (let step = skip; step - skip < MAX_STEPS; step++) {
    const date = dateAtStep(item, start, step);

    if (compareDates(date, limit) > 0) return dates;
    if (compareDates(date, from) >= 0 && compareDates(date, item.startDate) >= 0) {
      dates.push(date);
    }
  }

  throw new DomainError(
    `expansão de ocorrências não terminou para o item ${item.id}`,
    'EXPANSION_DID_NOT_TERMINATE',
  );
}

/** A data da enésima repetição. Sempre a partir do dia NOMINAL, nunca do ajustado. */
function dateAtStep(
  item: PlannedItemSpec,
  start: { year: number; month: number; day: number },
  step: number,
): ISODate {
  switch (item.frequency) {
    case 'WEEKLY':
      return addDaysTo(firstWeekly(item), step * 7 * item.interval);

    case 'MONTHLY': {
      const total = monthIndex(item.startDate) + step * item.interval;
      const year = Math.floor(total / 12);
      const month = (total % 12) + 1;
      const nominal = item.dayOfMonth ?? start.day;
      return toISODate(year, month, clampDayToMonth(year, month, nominal));
    }

    case 'YEARLY': {
      const year = start.year + step * item.interval;
      const nominal = item.dayOfMonth ?? start.day;
      return toISODate(year, start.month, clampDayToMonth(year, start.month, nominal));
    }

    case 'ONCE':
      return item.startDate;

    default:
      return assertNever(item.frequency, 'frequência de item previsto');
  }
}

/**
 * O valor previsto de UMA ocorrência: o override quando existe, senão o do
 * modo. Exportada porque a confirmação (UC-082) precisa saber quanto ESTAVA
 * previsto para relatar a diferença, e expandir a janela inteira só para ler um
 * número seria caro e, pior, uma segunda versão da mesma regra.
 */
export function occurrenceAmount(
  item: PlannedItemSpec,
  override: PlannedOverrideSpec | null | undefined,
  estimatedCents?: number | null,
): number {
  if (override?.amountCents !== null && override?.amountCents !== undefined) {
    return override.amountCents;
  }
  return amountForMode(item, estimatedCents);
}

/** O valor esperado do modo, antes de qualquer override. */
function amountForMode(item: PlannedItemSpec, estimatedCents: number | null | undefined): number {
  switch (item.amountMode) {
    case 'FIXED':
      return item.amountCents ?? 0;

    case 'VARIABLE':
      return estimatedCents ?? item.amountCents ?? 0;

    case 'RANGE': {
      if (item.amountCents !== null) return item.amountCents;
      if (item.minCents === null || item.maxCents === null) return 0;
      // Sem esperado declarado, o meio da faixa. Centavo ímpar arredonda.
      return Math.round((item.minCents + item.maxCents) / 2);
    }

    default:
      return assertNever(item.amountMode, 'modo de valor de item previsto');
  }
}

/**
 * UC-081. As ocorrências do período, com valor e situação.
 *
 * A janela é filtrada pela data em que a ocorrência APARECE, não pela original.
 * Sem isso, adiar de 31/01 para 02/02 faria a ocorrência sumir de fevereiro e
 * continuar em janeiro — o contrário do que o usuário pediu. Para achar as que
 * entram na janela vindas de fora, a geração é alargada até a data original das
 * ocorrências adiadas para dentro dela.
 */
export function expandOccurrences(
  item: PlannedItemSpec,
  overrides: readonly PlannedOverrideSpec[],
  from: ISODate,
  to: ISODate,
  context: OccurrenceContext = {},
): Occurrence[] {
  if (compareDates(from, to) > 0) return [];

  const byDate = new Map(overrides.map((o) => [o.occurrenceDate, o]));
  const realized = new Set(context.realized ?? []);

  let genFrom = from;
  let genTo = to;
  for (const override of overrides) {
    if (override.status !== 'POSTPONED' || !override.newDate) continue;
    const landsInside =
      compareDates(override.newDate, from) >= 0 && compareDates(override.newDate, to) <= 0;
    if (!landsInside) continue;

    if (compareDates(override.occurrenceDate, genFrom) < 0) genFrom = override.occurrenceDate;
    if (compareDates(override.occurrenceDate, genTo) > 0) genTo = override.occurrenceDate;
  }

  const base = amountForMode(item, context.estimatedCents);

  const occurrences: Occurrence[] = [];
  for (const occurrenceDate of plannedDates(item, genFrom, genTo)) {
    const override = byDate.get(occurrenceDate);
    const postponed = override?.status === 'POSTPONED' && override.newDate !== null;
    const date = postponed ? (override?.newDate ?? occurrenceDate) : occurrenceDate;

    if (compareDates(date, from) < 0 || compareDates(date, to) > 0) continue;

    const adjusted = override?.amountCents !== null && override?.amountCents !== undefined;

    occurrences.push({
      plannedItemId: item.id,
      occurrenceDate,
      date,
      amountCents: adjusted ? (override?.amountCents ?? base) : base,
      minCents: item.amountMode === 'RANGE' ? item.minCents : null,
      maxCents: item.amountMode === 'RANGE' ? item.maxCents : null,
      certainty: item.certainty,
      // Existir transação vence o "não vai acontecer": se aconteceu, aconteceu.
      status: realized.has(occurrenceDate)
        ? 'REALIZED'
        : override?.status === 'SKIPPED'
          ? 'SKIPPED'
          : 'PENDING',
      postponed,
      adjusted,
      estimated: item.amountMode === 'VARIABLE' && !adjusted,
    });
  }

  return occurrences.sort(
    (a, b) => compareDates(a.date, b.date) || compareDates(a.occurrenceDate, b.occurrenceDate),
  );
}

/**
 * A forma do item previsto, sem ir ao banco.
 *
 * O Zod já checa o que chega pela API. Esta função checa o registro FINAL —
 * depois de um `PATCH` parcial ser mesclado com o que já existia, que é o
 * caminho em que a validação da borda não serve para nada (o mesmo motivo de
 * `assertTransactionShape` existir).
 */
export function assertPlannedItemShape(item: PlannedItemSpec): void {
  if (!Number.isInteger(item.interval) || item.interval < 1) {
    throw new RuleViolation('A cada quantos períodos precisa ser 1 ou mais', 'INTERVAL_INVALID');
  }

  if (item.endDate && compareDates(item.endDate, item.startDate) < 0) {
    throw new RuleViolation('O fim não pode ser antes do início', 'PERIOD_REVERSED');
  }

  // `ONCE` ignora interval, dayOfMonth e dayOfWeek (§8.4): não são erro, são
  // campos sem uso. Exigir que estejam nulos obrigaria a tela a limpá-los ao
  // trocar a frequência, e perder o que a pessoa já havia digitado.
  if (item.frequency === 'WEEKLY') {
    if (item.dayOfWeek === null || item.dayOfWeek < 0 || item.dayOfWeek > 6) {
      throw new RuleViolation('Item semanal precisa do dia da semana', 'DAY_OF_WEEK_REQUIRED');
    }
  }

  if (item.dayOfMonth !== null && (item.dayOfMonth < 1 || item.dayOfMonth > 31)) {
    throw new RuleViolation('O dia do mês precisa estar entre 1 e 31', 'DAY_OF_MONTH_INVALID');
  }

  switch (item.amountMode) {
    case 'FIXED':
      if (item.amountCents === null || item.amountCents <= 0) {
        throw new RuleViolation('Item de valor fixo precisa do valor', 'AMOUNT_REQUIRED');
      }
      break;

    case 'RANGE':
      if (item.minCents === null || item.maxCents === null) {
        throw new RuleViolation('Faixa precisa de mínimo e máximo', 'RANGE_INCOMPLETE');
      }
      if (item.minCents > item.maxCents) {
        throw new RuleViolation('O máximo não pode ser menor que o mínimo', 'RANGE_REVERSED');
      }
      break;

    case 'VARIABLE':
      // Valor nulo é legítimo aqui: é o item cujo valor se digita mês a mês.
      if (item.estimateFromLastN !== null && item.estimateFromLastN < 1) {
        throw new RuleViolation(
          'A média precisa considerar pelo menos uma realização',
          'ESTIMATE_N_INVALID',
        );
      }
      break;

    default:
      assertNever(item.amountMode, 'modo de valor de item previsto');
  }
}

/**
 * A mediana de uma amostra, em centavos.
 *
 * Par: a média dos dois centrais, arredondada. É a definição padrão, e o
 * arredondamento mantém a promessa do projeto de que dinheiro é `Int` (§8.1).
 */
function medianOf(sample: readonly number[]): number {
  const sorted = sample.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 1
    ? sorted[middle]!
    : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

/**
 * UC-075 — quanto esperar de um item `VARIABLE` que não teve valor digitado.
 *
 * `realizedCents` chega da mais recente para a mais antiga, que é a ordem em
 * que o `core` lê as transações. Sem histórico, o valor padrão do item — e é
 * por isso que `amountCents` continua existindo em `VARIABLE`.
 *
 * ETAPA 11 — POR QUE A MEDIANA PASSOU A SER O PADRÃO.
 *
 * Isto era uma média, e a média tem um defeito que aparece justamente no caso
 * mais comum: o mês atípico contamina a previsão pelos N meses seguintes.
 * Mercado a R$ 800 por seis meses, mais um mês de R$ 3.000 — a festa, o
 * estoque, o churrasco — e a estimativa vira R$ 1.114. A previsão passa a
 * reservar por meio ano um dinheiro que não vai ser gasto, e o pior é que ela
 * fica MENOS confiável quanto mais incomum foi o mês, que é o oposto do que
 * se espera de um estimador.
 *
 * A mediana devolve R$ 800 e ignora o outlier. Não é melhor sempre: para o
 * gasto que de fato oscila em torno de um centro — luz no verão e no inverno
 * — o mês alto não é acidente, é metade do ano, e aí a média é a resposta
 * certa. Por isso o modo é do item (`estimateMode`), com `MEDIAN` no padrão:
 * o acidente é mais frequente que a oscilação, e errar para o lado da mediana
 * erra menos.
 */
export function estimateVariable(item: PlannedItemSpec, realizedCents: readonly number[]): number {
  const fallback = item.amountCents ?? 0;
  if (item.amountMode !== 'VARIABLE') return fallback;

  const n = item.estimateFromLastN;
  if (n === null || n < 1) return fallback;

  const sample = realizedCents.slice(0, n);
  if (sample.length === 0) return fallback;

  // `MEAN` só quando pedido: ver o bloco acima para o motivo do padrão.
  if (item.estimateMode === 'MEAN') {
    return Math.round(sample.reduce((total, value) => total + value, 0) / sample.length);
  }

  return medianOf(sample);
}
