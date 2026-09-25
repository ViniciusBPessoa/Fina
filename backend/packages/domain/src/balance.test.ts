import { describe, expect, it } from 'vitest';
import {
  buildBalanceHistory,
  computeBalance,
  movementDelta,
  netWorth,
  type BalanceAccount,
  type BalanceMovement,
} from './balance';

const conta: BalanceAccount = {
  id: 'conta-1',
  initialBalanceCents: 100_000, // R$ 1.000,00
  initialBalanceDate: '2026-01-01',
};

const outra: BalanceAccount = {
  id: 'conta-2',
  initialBalanceCents: 0,
  initialBalanceDate: '2026-01-01',
};

function mov(partial: Partial<BalanceMovement>): BalanceMovement {
  return {
    type: 'EXPENSE',
    status: 'CLEARED',
    date: '2026-02-10',
    amountCents: 5_000,
    accountId: conta.id,
    ...partial,
  };
}

describe('computeBalance — o sinal (§8.6)', () => {
  it('receita soma e despesa subtrai', () => {
    const saldo = computeBalance(conta, [
      mov({ type: 'INCOME', amountCents: 30_000 }),
      mov({ type: 'EXPENSE', amountCents: 12_000 }),
    ]);
    expect(saldo).toBe(100_000 + 30_000 - 12_000);
  });

  it('transferência sai da origem e entra no destino — um registro, duas contas', () => {
    const transferencia = mov({
      type: 'TRANSFER',
      amountCents: 25_000,
      accountId: conta.id,
      toAccountId: outra.id,
    });

    expect(computeBalance(conta, [transferencia])).toBe(100_000 - 25_000);
    expect(computeBalance(outra, [transferencia])).toBe(25_000);
  });

  it('movimento de outra conta não mexe no saldo', () => {
    expect(movementDelta(mov({ accountId: 'conta-9' }), conta.id)).toBe(0);
  });
});

describe('computeBalance — o corte da initialBalanceDate (UC-030)', () => {
  it('ignora lançamento anterior à data do saldo inicial', () => {
    // O saldo inicial JÁ contém esse dinheiro: somar de novo o contaria duas vezes
    const saldo = computeBalance(conta, [
      mov({ type: 'EXPENSE', amountCents: 40_000, date: '2025-12-31' }),
    ]);
    expect(saldo).toBe(100_000);
  });

  it('conta o lançamento do próprio dia do saldo inicial', () => {
    const saldo = computeBalance(conta, [
      mov({ type: 'EXPENSE', amountCents: 40_000, date: '2026-01-01' }),
    ]);
    expect(saldo).toBe(60_000);
  });
});

describe('computeBalance — status (UC-050)', () => {
  const pendente = mov({ type: 'INCOME', amountCents: 70_000, status: 'PENDING' });

  it('PENDING fica de fora do saldo real', () => {
    expect(computeBalance(conta, [pendente])).toBe(100_000);
  });

  it('PENDING entra no saldo projetado', () => {
    expect(computeBalance(conta, [pendente], { includePending: true })).toBe(170_000);
  });
});

describe('computeBalance — saldo numa data (UC-037)', () => {
  it('ignora o que acontece depois da data pedida', () => {
    const movimentos = [
      mov({ type: 'EXPENSE', amountCents: 10_000, date: '2026-02-05' }),
      mov({ type: 'EXPENSE', amountCents: 90_000, date: '2026-03-01' }),
    ];
    expect(computeBalance(conta, movimentos, { until: '2026-02-28' })).toBe(90_000);
  });
});

describe('buildBalanceHistory (UC-036)', () => {
  const movimentos = [
    mov({ type: 'INCOME', amountCents: 50_000, date: '2026-01-10' }),
    mov({ type: 'EXPENSE', amountCents: 20_000, date: '2026-01-20' }),
    mov({ type: 'EXPENSE', amountCents: 5_000, date: '2026-01-20' }),
  ];

  it('abre e fecha nas bordas do intervalo', () => {
    const pontos = buildBalanceHistory(conta, movimentos, { from: '2026-01-01', to: '2026-01-31' });
    expect(pontos[0]).toEqual({ date: '2026-01-01', balanceCents: 100_000 });
    expect(pontos[pontos.length - 1]).toEqual({ date: '2026-01-31', balanceCents: 125_000 });
  });

  it('junta num ponto só o que aconteceu no mesmo dia', () => {
    const pontos = buildBalanceHistory(conta, movimentos, { from: '2026-01-01', to: '2026-01-31' });
    // 01 (borda), 10, 20 e 31 (borda) — os dois lançamentos do dia 20 são um ponto
    expect(pontos.map((p) => p.date)).toEqual([
      '2026-01-01',
      '2026-01-10',
      '2026-01-20',
      '2026-01-31',
    ]);
    expect(pontos[2]!.balanceCents).toBe(100_000 + 50_000 - 25_000);
  });

  it('começa do saldo acumulado quando o intervalo não pega o início', () => {
    const pontos = buildBalanceHistory(conta, movimentos, { from: '2026-01-15', to: '2026-01-31' });
    expect(pontos[0]).toEqual({ date: '2026-01-15', balanceCents: 150_000 });
  });

  it('não vaza lançamento posterior ao fim do intervalo', () => {
    const comFuturo = [
      ...movimentos,
      mov({ type: 'EXPENSE', amountCents: 99_000, date: '2026-02-15' }),
    ];
    const pontos = buildBalanceHistory(conta, comFuturo, { from: '2026-01-01', to: '2026-01-31' });
    expect(pontos[pontos.length - 1]!.balanceCents).toBe(125_000);
  });
});

describe('netWorth (UC-035)', () => {
  it('soma só as contas marcadas e deixa o cartão entrar negativo', () => {
    const total = netWorth([
      { balanceCents: 250_000, includeInTotal: true }, // corrente
      { balanceCents: -80_000, includeInTotal: true }, // cartão: a fatura é dívida
      { balanceCents: 999_000, includeInTotal: false }, // conta de terceiro, fora do total
    ]);
    expect(total).toBe(170_000);
  });
});
