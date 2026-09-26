/**
 * Datas de negócio na Fina são strings `YYYY-MM-DD`, sem hora e sem fuso.
 *
 * Tudo aqui trabalha em UTC por dentro. É o que impede o clássico "lancei dia
 * 1º e apareceu dia 31 do mês passado" quando o servidor e o usuário estão em
 * fusos diferentes. Timestamps de sistema (createdAt, etc.) são outra história
 * e continuam sendo `TIMESTAMPTZ` no banco (§8.1).
 */

/** Data de negócio: `YYYY-MM-DD`. */
export type ISODate = string;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export class DateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DateError';
  }
}

export function assertISODate(value: string): asserts value is ISODate {
  if (!ISO_DATE.test(value)) throw new DateError(`Data inválida: "${value}" (esperado YYYY-MM-DD)`);
}

/** Quebra `YYYY-MM-DD` em números. `month` é 1–12, como o usuário lê. */
export function partsOf(date: ISODate): { year: number; month: number; day: number } {
  assertISODate(date);
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8, 10)),
  };
}

export function toISODate(year: number, month: number, day: number): ISODate {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${String(year).padStart(4, '0')}-${mm}-${dd}`;
}

/** Hoje, no fuso da aplicação (TZ do processo). */
export function today(now: Date = new Date()): ISODate {
  return toISODate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Quantos dias tem o mês. `month` é 1–12. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * A regra do dia 31 (§9.6): um dia que não existe no mês vira o último dia dele.
 * Dia 31 em fevereiro = 28 (ou 29). Vale para fechamento de cartão e para
 * recorrência mensal, e por isso mora aqui, num lugar só.
 */
export function clampDayToMonth(year: number, month: number, day: number): number {
  return Math.min(Math.max(day, 1), daysInMonth(year, month));
}

/** Soma meses preservando o dia quando possível, com o clamp acima. */
export function addMonths(date: ISODate, months: number): ISODate {
  const { year, month, day } = partsOf(date);
  const total = year * 12 + (month - 1) + months;
  const newYear = Math.floor(total / 12);
  const newMonth = (total % 12) + 1;
  return toISODate(newYear, newMonth, clampDayToMonth(newYear, newMonth, day));
}

export function addDays(date: ISODate, days: number): ISODate {
  const { year, month, day } = partsOf(date);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return toISODate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function compareDates(a: ISODate, b: ISODate): number {
  assertISODate(a);
  assertISODate(b);
  return a < b ? -1 : a > b ? 1 : 0;
}

export function isBefore(a: ISODate, b: ISODate): boolean {
  return compareDates(a, b) < 0;
}

export function isAfter(a: ISODate, b: ISODate): boolean {
  return compareDates(a, b) > 0;
}

/** Dia da semana: 0 = domingo. */
export function dayOfWeek(date: ISODate): number {
  const { year, month, day } = partsOf(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Chave de mês `YYYY-MM`, usada em orçamento, fatura e previsão. */
export function monthKey(date: ISODate): string {
  assertISODate(date);
  return date.slice(0, 7);
}

/** Primeiro dia do mês de referência — como `Invoice.referenceMonth` é gravado. */
export function firstDayOfMonth(date: ISODate): ISODate {
  const { year, month } = partsOf(date);
  return toISODate(year, month, 1);
}

export function lastDayOfMonth(date: ISODate): ISODate {
  const { year, month } = partsOf(date);
  return toISODate(year, month, daysInMonth(year, month));
}

/**
 * Mês financeiro do usuário (§7.2, UC-011): quem recebe dia 5 pode preferir que
 * o mês comece no dia 5. Com `monthStartDay = 1` isto é o mês do calendário.
 *
 * Devolve o intervalo fechado [início, fim] que contém `date`.
 */
export function financialMonthRange(
  date: ISODate,
  monthStartDay = 1,
): { start: ISODate; end: ISODate } {
  const { year, month, day } = partsOf(date);
  const startDay = clampDayToMonth(year, month, monthStartDay);

  const start =
    day >= startDay
      ? toISODate(year, month, startDay)
      : addMonths(toISODate(year, month, monthStartDay), -1);

  const startParts = partsOf(start);
  const nextStart = addMonths(toISODate(startParts.year, startParts.month, monthStartDay), 1);
  return { start, end: addDays(nextStart, -1) };
}
