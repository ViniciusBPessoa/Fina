/**
 * "Livre até o fim do mês" (UC-141), a conta pura.
 *
 * O que está em teste é a assimetria (saída esperada desconta, entrada
 * esperada não soma) e as duas portas em que o mesmo real poderia passar duas
 * vezes sem ninguém notar: o saldo anterior do cartão e o aporte previsto que
 * também é o plano de poupança.
 */

import { describe, expect, it } from 'vitest';
import {
  cardDebt,
  computeFreeUntilMonthEnd,
  type FreeUntilMonthEndInput,
  type PlannedEntry,
} from './free-until-month-end';

const base: FreeUntilMonthEndInput = {
  today: '2026-03-20',
  period: { from: '2026-03-01', to: '2026-03-31' },
  balanceCents: 100_000,
  pending: [],
  planned: [],
  cardDebtCents: 0,
  savings: { targetCents: 0, movedCents: 0, returnedCents: 0 },
};
const livre = (over: Partial<FreeUntilMonthEndInput> = {}) =>
  computeFreeUntilMonthEnd({ ...base, ...over });

const previsto = (date: string, amountCents: number, over: Partial<PlannedEntry> = {}) => ({
  date,
  amountCents,
  direction: 'OUT' as const,
  estimated: false,
  savesForGoal: false,
  ...over,
});

describe('computeFreeUntilMonthEnd — a conta', () => {
  it('sem nada comprometido, livre é o saldo', () => {
    expect(livre().freeCents).toBe(100_000);
  });

  it('desconta cada parcela, e as parcelas fecham com o total', () => {
    const r = livre({
      pending: [{ date: '2026-03-25', direction: 'OUT', amountCents: 10_000 }],
      planned: [previsto('2026-03-28', 20_000)],
      cardDebtCents: 30_000,
      savings: { targetCents: 15_000, movedCents: 0, returnedCents: 0 },
    });

    expect(r.components).toEqual({
      balanceCents: 100_000,
      pendingOutflowCents: 10_000,
      plannedOutflowCents: 20_000,
      cardDebtCents: 30_000,
      savingsRemainingCents: 15_000,
    });
    expect(r.freeCents).toBe(25_000);
  });

  it('pode ser negativo', () => {
    expect(livre({ cardDebtCents: 130_000 }).freeCents).toBe(-30_000);
  });

  it('saldo negativo continua descontando o resto', () => {
    const r = livre({ balanceCents: -5_000, planned: [previsto('2026-03-28', 20_000)] });
    expect(r.freeCents).toBe(-25_000);
  });
});

describe('computeFreeUntilMonthEnd — datas', () => {
  it('o último dia do mês entra; o primeiro do seguinte, não', () => {
    const r = livre({
      pending: [
        { date: '2026-03-31', direction: 'OUT', amountCents: 1_000 },
        { date: '2026-04-01', direction: 'OUT', amountCents: 7_000 },
      ],
      planned: [previsto('2026-03-31', 2_000), previsto('2026-04-01', 9_000)],
    });

    expect(r.components.pendingOutflowCents).toBe(1_000);
    expect(r.components.plannedOutflowCents).toBe(2_000);
  });

  it('atrasado desconta e é informado à parte; o de hoje não é atraso', () => {
    const r = livre({
      pending: [{ date: '2026-02-10', direction: 'OUT', amountCents: 3_000 }],
      planned: [previsto('2026-03-19', 4_000), previsto('2026-03-20', 5_000)],
    });

    expect(r.freeCents).toBe(100_000 - 12_000);
    expect(r.overdueOutflowCents).toBe(7_000);
  });
});

describe('computeFreeUntilMonthEnd — entradas e estimativas', () => {
  it('entrada esperada não soma: volta à parte', () => {
    const r = livre({
      pending: [{ date: '2026-03-25', direction: 'IN', amountCents: 40_000 }],
      planned: [previsto('2026-03-30', 60_000, { direction: 'IN' })],
    });

    expect(r.freeCents).toBe(100_000);
    expect(r.expectedIncomeCents).toBe(100_000);
  });

  it('sem estimativa não vira zero: é contado, separado por direção', () => {
    const r = livre({
      planned: [
        previsto('2026-03-22', 0, { estimated: true }),
        previsto('2026-02-22', 0, { estimated: true }),
        previsto('2026-03-25', 0, { estimated: true, direction: 'IN' }),
      ],
    });

    expect(r.freeCents).toBe(100_000);
    expect(r.unestimatedOutflowCount).toBe(2);
    expect(r.unestimatedIncomeCount).toBe(1);
  });

  it('estimado COM valor desconta; zero digitado à mão não é falta de estimativa', () => {
    const r = livre({
      planned: [previsto('2026-03-22', 8_000, { estimated: true }), previsto('2026-03-23', 0)],
    });

    expect(r.components.plannedOutflowCents).toBe(8_000);
    expect(r.unestimatedOutflowCount).toBe(0);
  });
});

describe('computeFreeUntilMonthEnd — o que falta guardar', () => {
  const falta = (over: Partial<FreeUntilMonthEndInput>) =>
    livre(over).components.savingsRemainingCents;

  it('desconta o plano menos o que já saiu para a poupança', () => {
    expect(falta({ savings: { targetCents: 50_000, movedCents: 20_000, returnedCents: 0 } })).toBe(
      30_000,
    );
  });

  it('guardar além do plano não devolve dinheiro', () => {
    expect(falta({ savings: { targetCents: 50_000, movedCents: 80_000, returnedCents: 0 } })).toBe(
      0,
    );
  });

  it('o que voltou da poupança volta a faltar, sem passar do plano', () => {
    expect(
      falta({ savings: { targetCents: 50_000, movedCents: 50_000, returnedCents: 20_000 } }),
    ).toBe(20_000);
    expect(falta({ savings: { targetCents: 50_000, movedCents: 0, returnedCents: 90_000 } })).toBe(
      50_000,
    );
  });

  it('o aporte previsto é o próprio plano: desconta uma vez só', () => {
    const r = livre({
      planned: [previsto('2026-03-28', 30_000, { savesForGoal: true })],
      savings: { targetCents: 50_000, movedCents: 0, returnedCents: 0 },
    });

    expect(r.components.plannedOutflowCents).toBe(30_000);
    expect(r.components.savingsRemainingCents).toBe(20_000);
    expect(r.freeCents).toBe(50_000);
  });

  it('aporte atrasado do mês passado não cumpre o plano deste', () => {
    const r = livre({
      planned: [previsto('2026-02-28', 30_000, { savesForGoal: true })],
      savings: { targetCents: 50_000, movedCents: 0, returnedCents: 0 },
    });

    expect(r.components.savingsRemainingCents).toBe(50_000);
    expect(r.freeCents).toBe(20_000);
  });
});

describe('cardDebt', () => {
  const f = (purchasesCents: number, paymentsCents = 0) => ({ purchasesCents, paymentsCents });

  it('soma as faturas não pagas', () => {
    expect(cardDebt([f(10_000), f(5_000)])).toBe(15_000);
  });

  it('pagar na fatura seguinte quita também o saldo anterior', () => {
    expect(cardDebt([f(10_000), f(5_000, 15_000)])).toBe(0);
  });

  it('pagar a mais não vira crédito na próxima', () => {
    expect(cardDebt([f(10_000, 12_000), f(5_000)])).toBe(5_000);
  });

  it('estorno maior que as compras não deixa dívida negativa', () => {
    expect(cardDebt([f(-3_000)])).toBe(0);
  });

  it('transferência sem fatura abate a dívida e para em zero', () => {
    expect(cardDebt([f(10_000)], 4_000)).toBe(6_000);
    expect(cardDebt([f(10_000)], 14_000)).toBe(0);
  });
});
