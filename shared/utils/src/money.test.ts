import { describe, expect, it } from 'vitest';
import {
  MAX_CENTS,
  MoneyError,
  assertPositiveAmount,
  formatCents,
  parseAmountToCents,
  percentOf,
  sumCents,
} from './money';

describe('parseAmountToCents', () => {
  it('lê o formato brasileiro com milhar e decimal', () => {
    expect(parseAmountToCents('1.234,56')).toBe(123456);
    expect(parseAmountToCents('R$ 1.234,56')).toBe(123456);
    expect(parseAmountToCents('1234,56')).toBe(123456);
  });

  it('lê o formato com ponto decimal', () => {
    expect(parseAmountToCents('1234.56')).toBe(123456);
    expect(parseAmountToCents('0.07')).toBe(7);
  });

  it('trata valor sem casas decimais', () => {
    expect(parseAmountToCents('1234')).toBe(123400);
    expect(parseAmountToCents('0')).toBe(0);
  });

  it('entende separador de milhar sem decimal', () => {
    // 3 dígitos depois do separador não podem ser centavos
    expect(parseAmountToCents('1.234')).toBe(123400);
    expect(parseAmountToCents('1.234.567')).toBe(123456700);
  });

  it('completa uma casa decimal só', () => {
    expect(parseAmountToCents('12,5')).toBe(1250);
  });

  it('preserva o sinal negativo', () => {
    expect(parseAmountToCents('-45,90')).toBe(-4590);
  });

  it('não perde centavo por erro de ponto flutuante', () => {
    // 0.1 + 0.2 em float dá 0.30000000000000004; aqui tem que dar 70 exato
    expect(parseAmountToCents('0,70')).toBe(70);
    expect(parseAmountToCents('1999,99')).toBe(199999);
    expect(parseAmountToCents('8,15')).toBe(815);
  });

  it('recusa texto que não é valor', () => {
    expect(() => parseAmountToCents('')).toThrow(MoneyError);
    expect(() => parseAmountToCents('abc')).toThrow(MoneyError);
    expect(() => parseAmountToCents('-')).toThrow(MoneyError);
  });
});

describe('formatCents', () => {
  it('formata em real brasileiro', () => {
    // O Intl usa espaço não separável depois do R$
    expect(formatCents(123456).replace(/ /g, ' ')).toBe('R$ 1.234,56');
    expect(formatCents(0).replace(/ /g, ' ')).toBe('R$ 0,00');
  });

  it('ida e volta com o parser', () => {
    for (const cents of [0, 7, 100, 123456, 199999, MAX_CENTS]) {
      expect(parseAmountToCents(formatCents(cents))).toBe(cents);
    }
  });
});

describe('limites', () => {
  it('recusa valor acima do que cabe no Int do Postgres', () => {
    expect(() => formatCents(MAX_CENTS + 1)).toThrow(MoneyError);
  });

  it('recusa centavo fracionado', () => {
    expect(() => assertPositiveAmount(10.5)).toThrow(MoneyError);
  });

  it('exige valor positivo: a direção vem do tipo do lançamento', () => {
    expect(() => assertPositiveAmount(0)).toThrow(MoneyError);
    expect(() => assertPositiveAmount(-100)).toThrow(MoneyError);
    expect(() => assertPositiveAmount(100)).not.toThrow();
  });

  it('soma estoura cedo em vez de gravar número errado', () => {
    expect(sumCents([100, 200, 300])).toBe(600);
    expect(() => sumCents([MAX_CENTS, 1])).toThrow(MoneyError);
  });
});

describe('percentOf', () => {
  it('calcula o progresso do orçamento', () => {
    expect(percentOf(8000, 10000)).toBe(80);
    expect(percentOf(10000, 10000)).toBe(100);
    expect(percentOf(12500, 10000)).toBe(125);
  });

  it('não divide por zero', () => {
    expect(percentOf(500, 0)).toBe(0);
  });
});
