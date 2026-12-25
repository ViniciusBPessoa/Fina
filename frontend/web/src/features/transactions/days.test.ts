import { describe, expect, it } from 'vitest';
import { groupByDay } from './days';

const tx = (
  date: string,
  amountCents: number,
  type: 'INCOME' | 'EXPENSE' | 'TRANSFER' = 'EXPENSE',
) => ({
  date,
  amountCents,
  type,
});
const inteira = { start: false, end: false };

describe('groupByDay', () => {
  it('junta por dia, na ordem da lista, e soma com sinal', () => {
    const dias = groupByDay(
      [tx('2026-12-14', 54_000), tx('2026-12-14', 10_000, 'INCOME'), tx('2026-12-12', 5_590)],
      inteira,
    );
    expect(dias.map((d) => [d.date, d.transactions.length, d.netCents])).toEqual([
      ['2026-12-14', 2, -44_000],
      ['2026-12-12', 1, null],
    ]);
  });

  it('transferência não entra na soma', () => {
    const [dia] = groupByDay(
      [tx('2026-12-10', 278_297, 'TRANSFER'), tx('2026-12-10', 48_000), tx('2026-12-10', 210_000)],
      inteira,
    );
    expect(dia!.netCents).toBe(-258_000);
  });

  it('o dia cortado pela página não afirma uma soma', () => {
    const lista = ['2026-12-10', '2026-12-09', '2026-12-08'].flatMap((d) => [
      tx(d, 100),
      tx(d, 200),
    ]);
    expect(groupByDay(lista, { start: true, end: true }).map((d) => d.netCents)).toEqual([
      null,
      -300,
      null,
    ]);
  });
});
