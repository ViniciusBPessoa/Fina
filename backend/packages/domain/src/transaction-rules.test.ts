import { describe, expect, it } from 'vitest';
import { RuleViolation } from './errors';
import {
  assertCategoryMatchesType,
  assertTransactionShape,
  assertTransferAccounts,
  descriptionKey,
  normalizeDescription,
} from './transaction-rules';

describe('assertTransactionShape (§8.4)', () => {
  const base = { type: 'EXPENSE' as const, accountId: 'a', amountCents: 1_000 };

  it('aceita uma despesa comum', () => {
    expect(() => assertTransactionShape(base)).not.toThrow();
  });

  it('recusa valor zero ou negativo — o sinal vem do tipo', () => {
    expect(() => assertTransactionShape({ ...base, amountCents: 0 })).toThrow(RuleViolation);
    expect(() => assertTransactionShape({ ...base, amountCents: -500 })).toThrow(RuleViolation);
  });

  it('recusa valor fracionário: dinheiro é inteiro em centavos', () => {
    expect(() => assertTransactionShape({ ...base, amountCents: 10.5 })).toThrow(RuleViolation);
  });

  it('exige destino na transferência e recusa destino igual à origem', () => {
    expect(() => assertTransactionShape({ ...base, type: 'TRANSFER' })).toThrow(
      /conta de destino/i,
    );
    expect(() => assertTransactionShape({ ...base, type: 'TRANSFER', toAccountId: 'a' })).toThrow(
      /diferente/i,
    );
  });

  it('recusa categoria em transferência (UC-048)', () => {
    expect(() =>
      assertTransactionShape({ ...base, type: 'TRANSFER', toAccountId: 'b', categoryId: 'c' }),
    ).toThrow(/não tem categoria/i);
  });

  it('recusa destino em receita ou despesa', () => {
    expect(() => assertTransactionShape({ ...base, toAccountId: 'b' })).toThrow(
      /só transferência/i,
    );
  });
});

describe('assertTransferAccounts (UC-048)', () => {
  it('recusa moedas diferentes', () => {
    expect(() =>
      assertTransferAccounts({ id: 'a', currency: 'BRL' }, { id: 'b', currency: 'USD' }),
    ).toThrow(/moedas diferentes/i);
  });

  it('aceita a mesma moeda', () => {
    expect(() =>
      assertTransferAccounts({ id: 'a', currency: 'BRL' }, { id: 'b', currency: 'BRL' }),
    ).not.toThrow();
  });
});

describe('assertCategoryMatchesType', () => {
  it('recusa categoria de despesa em receita', () => {
    expect(() => assertCategoryMatchesType('INCOME', 'EXPENSE')).toThrow(RuleViolation);
  });

  it('aceita quando a direção bate', () => {
    expect(() => assertCategoryMatchesType('EXPENSE', 'EXPENSE')).not.toThrow();
  });
});

describe('normalizeDescription (§9.6)', () => {
  it('colapsa espaço e corta as pontas', () => {
    expect(normalizeDescription('  PAG*MERCADO    CENTRAL  ')).toBe('PAG*MERCADO CENTRAL');
  });

  it('tira caracteres de controle que vêm de extrato', () => {
    expect(normalizeDescription('SUPER\tMERCADO\n01')).toBe('SUPER MERCADO 01');
  });

  it('a chave de comparação ignora acento, caixa e pontuação', () => {
    expect(descriptionKey('Farmácia São João - 12/03')).toBe('farmacia sao joao 1203');
    expect(descriptionKey('FARMACIA SAO JOAO 1203')).toBe(
      descriptionKey('Farmácia São João - 12/03'),
    );
  });
});
