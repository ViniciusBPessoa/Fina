import type { Transaction } from '@fina/contracts';

export interface Day<T> {
  date: string;
  transactions: T[];
  /** O que entrou menos o que saiu. Nulo quando não há o que somar. */
  netCents: number | null;
}

type Entry = Pick<Transaction, 'date' | 'type' | 'amountCents'>;

/**
 * Os lançamentos de cada dia, na ordem em que vieram.
 *
 * O dia que a página corta ao meio fica sem soma: ela seria de uma parte, e
 * pareceria a do dia. Um lançamento só também não tem soma, porque ela repetiria
 * o valor dele. Transferência não entra: não é receita nem despesa (UC-048).
 */
export function groupByDay<T extends Entry>(
  transactions: readonly T[],
  cut: { start: boolean; end: boolean },
): Day<T>[] {
  const days: Array<{ date: string; transactions: T[] }> = [];
  for (const transaction of transactions) {
    const last = days.at(-1);
    if (last?.date === transaction.date) last.transactions.push(transaction);
    else days.push({ date: transaction.date, transactions: [transaction] });
  }

  return days.map((day, index) => {
    const partial = (cut.start && index === 0) || (cut.end && index === days.length - 1);
    const counted = day.transactions.filter((t) => t.type !== 'TRANSFER');
    return {
      ...day,
      netCents:
        partial || counted.length < 2
          ? null
          : counted.reduce((sum, t) => sum + (t.type === 'INCOME' ? 1 : -1) * t.amountCents, 0),
    };
  });
}
