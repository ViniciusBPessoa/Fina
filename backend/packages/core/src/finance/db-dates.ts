/**
 * A fronteira entre a data de negócio (`YYYY-MM-DD`, §8.1) e a coluna `DATE`.
 *
 * O Prisma representa `@db.Date` como `Date` do JavaScript, e um `Date` sempre
 * carrega hora e fuso. Se a conversão for feita com `new Date('2026-03-01')` em
 * um lado e `date.toLocaleDateString()` no outro, o lançamento do dia 1º de
 * março aparece como 28 de fevereiro para quem está a oeste de Greenwich — o
 * clássico erro de "um dia a menos" que só aparece em produção.
 *
 * As duas funções abaixo fixam a hora em meia-noite UTC nas duas direções. É a
 * única forma de ir e voltar sem depender do fuso do processo.
 */

import { assertISODate, type ISODate } from '@fina/utils';

/** `'2026-03-01'` → `Date` em 2026-03-01T00:00:00.000Z. */
export function toDbDate(date: ISODate): Date {
  assertISODate(date);
  return new Date(`${date}T00:00:00.000Z`);
}

/** `Date` vindo de uma coluna `DATE` → `'2026-03-01'`. */
export function fromDbDate(date: Date): ISODate {
  return date.toISOString().slice(0, 10);
}
