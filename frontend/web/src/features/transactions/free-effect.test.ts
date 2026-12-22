import { describe, expect, it } from 'vitest';
import type { FreeEntry, FreeUntilMonthEnd } from '@fina/contracts';
import { freeAfter, freeAfterTransfer, plannedLookalike } from './free-effect';

const previsto = (over: Partial<FreeEntry>): FreeEntry => ({
  name: 'Condomínio',
  date: '2026-12-08',
  amountCents: 48_000,
  estimated: false,
  overdue: true,
  plannedItemId: 'item',
  plannedDate: '2026-12-08',
  transactionId: null,
  ...over,
});

const livre: FreeUntilMonthEnd = {
  period: { from: '2026-12-01', to: '2026-12-31' },
  freeCents: 124_000,
  components: {
    balanceCents: 431_000,
    pendingOutflowCents: 0,
    plannedOutflowCents: 87_000,
    cardDebtCents: 100_000,
    savingsRemainingCents: 120_000,
  },
  details: {
    accounts: [{ accountId: 'corrente', name: 'Conta', balanceCents: 431_000 }],
    outflows: [
      previsto({}),
      previsto({ name: 'Energia', amountCents: null, estimated: true, overdue: false }),
      previsto({
        name: 'Boleto avulso',
        amountCents: 7_700,
        plannedItemId: null,
        plannedDate: null,
        transactionId: 'tx',
      }),
    ],
    incomes: [previsto({ name: 'Salário', amountCents: 780_000 })],
    cards: [{ accountId: 'cartao', name: 'Cartão', debtCents: 100_000 }],
    savingsTargetCents: 120_000,
  },
  overdueOutflowCents: 48_000,
  expectedIncomeCents: 780_000,
  unestimatedOutflowCount: 1,
  unestimatedIncomeCount: 0,
};

const conta = { initialBalanceDate: '2026-07-01' };
const gasto = {
  type: 'EXPENSE' as const,
  amountCents: 8_640,
  date: '2026-12-21',
  accountId: 'corrente',
  installments: 1,
};

describe('freeAfter — a prévia do livre', () => {
  it('gasto na conta ou no cartão desconta; entrada na conta soma', () => {
    expect(freeAfter(livre, gasto, conta)).toMatchObject({ freeCents: 115_360 });
    expect(freeAfter(livre, { ...gasto, accountId: 'cartao' }, undefined)).toMatchObject({
      freeCents: 115_360,
      laterCents: 0,
    });
    expect(freeAfter(livre, { ...gasto, type: 'INCOME' }, conta)).toMatchObject({
      freeCents: 132_640,
    });
  });

  it('pode passar a faltar', () => {
    expect(freeAfter(livre, { ...gasto, amountCents: 200_000 }, conta)).toMatchObject({
      freeCents: -76_000,
    });
  });

  it('parcelado no cartão, só a primeira pesa, com a sobra dos centavos', () => {
    const efeito = freeAfter(
      livre,
      { ...gasto, accountId: 'cartao', amountCents: 10_000, installments: 3 },
      undefined,
    );
    expect(efeito).toEqual({
      kind: 'changes',
      freeCents: 124_000 - 3_334,
      deltaCents: -3_334,
      laterCents: 6_666,
    });
  });

  it('parcela não existe fora do cartão', () => {
    expect(freeAfter(livre, { ...gasto, installments: 3 }, conta)).toMatchObject({
      deltaCents: -8_640,
    });
  });

  it('não muda o que está livre: poupança, antes do saldo inicial, mês que vem', () => {
    expect(freeAfter(livre, { ...gasto, accountId: 'poupanca' }, conta)).toEqual({
      kind: 'outside',
      reason: 'account',
    });
    expect(freeAfter(livre, { ...gasto, date: '2026-06-30' }, conta)).toEqual({
      kind: 'outside',
      reason: 'before-balance',
    });
    expect(freeAfter(livre, { ...gasto, date: '2027-01-02' }, conta)).toEqual({
      kind: 'outside',
      reason: 'next-month',
    });
  });
});

describe('freeAfterTransfer — dinheiro mudando de conta', () => {
  const desde = '2026-07-01';
  const corrente = { id: 'corrente', type: 'CHECKING' as const, initialBalanceDate: desde };
  const carteira = { id: 'carteira', type: 'CASH' as const, initialBalanceDate: desde };
  const poupanca = { id: 'poupanca', type: 'SAVINGS' as const, initialBalanceDate: desde };
  const fora = { id: 'fora', type: 'CHECKING' as const, initialBalanceDate: desde };
  const comCarteira: FreeUntilMonthEnd = {
    ...livre,
    details: {
      ...livre.details,
      accounts: [
        ...livre.details.accounts,
        { accountId: 'carteira', name: 'Carteira', balanceCents: 0 },
      ],
    },
  };
  const mover = (amountCents: number, date = '2026-12-21') => ({ amountCents, date });

  it('guardar o que o plano pedia não muda o livre; o que passa dele sai', () => {
    // O plano ainda pede 1.200,00.
    expect(freeAfterTransfer(livre, mover(30_000), corrente, poupanca)).toMatchObject({
      freeCents: 124_000,
      deltaCents: 0,
    });
    expect(freeAfterTransfer(livre, mover(150_000), corrente, poupanca)).toMatchObject({
      freeCents: 94_000,
      deltaCents: -30_000,
    });
  });

  it('guardado no mês passado não cumpre o plano deste', () => {
    expect(freeAfterTransfer(livre, mover(30_000, '2026-11-28'), corrente, poupanca)).toMatchObject(
      { deltaCents: -30_000 },
    );
  });

  it('para uma conta que não conta no livre, sai inteiro', () => {
    expect(freeAfterTransfer(livre, mover(30_000), corrente, fora)).toMatchObject({
      deltaCents: -30_000,
    });
  });

  it('entre a corrente e a carteira nada muda', () => {
    expect(freeAfterTransfer(comCarteira, mover(5_000), corrente, carteira)).toEqual({
      kind: 'outside',
      reason: 'between',
    });
  });

  it('resgate: com plano não chuta; sem plano, soma', () => {
    expect(freeAfterTransfer(livre, mover(5_000), poupanca, corrente)).toEqual({
      kind: 'outside',
      reason: 'savings-back',
    });
    const semPlano = { ...livre, details: { ...livre.details, savingsTargetCents: 0 } };
    expect(freeAfterTransfer(semPlano, mover(5_000), poupanca, corrente)).toMatchObject({
      deltaCents: 5_000,
    });
  });

  it('mês que vem e antes do saldo inicial ficam fora', () => {
    expect(freeAfterTransfer(livre, mover(5_000, '2027-01-02'), corrente, poupanca)).toEqual({
      kind: 'outside',
      reason: 'next-month',
    });
    expect(freeAfterTransfer(livre, mover(5_000, '2026-06-30'), corrente, poupanca)).toEqual({
      kind: 'outside',
      reason: 'before-balance',
    });
  });
});

describe('plannedLookalike — "é o condomínio que venceu?"', () => {
  const parece = (
    description: string,
    amountCents: number,
    type: 'INCOME' | 'EXPENSE' = 'EXPENSE',
  ) => plannedLookalike(livre, { description, amountCents, type })?.name ?? null;

  it('pelo nome, com ou sem acento, e pelo valor igual', () => {
    expect(parece('condominio dezembro', 50_100)).toBe('Condomínio');
    expect(parece('Pix Residencial Aurora', 48_000)).toBe('Condomínio');
    expect(parece('energia', 18_810)).toBe('Energia');
    expect(parece('Salário', 780_000, 'INCOME')).toBe('Salário');
  });

  it('não pergunta à toa', () => {
    expect(parece('Hortifruti', 8_640)).toBeNull();
    expect(parece('', 8_640)).toBeNull();
    // Lançamento pendente não é previsto: não há o que confirmar.
    expect(parece('Boleto avulso', 7_700)).toBeNull();
    // Um previsto de saída não é uma entrada do mesmo valor.
    expect(parece('Reembolso', 48_000, 'INCOME')).toBeNull();
  });
});
