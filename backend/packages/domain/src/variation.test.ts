/**
 * A comparação entre períodos (etapa 11).
 *
 * Quase todo teste aqui é sobre HONESTIDADE do número, não sobre a subtração:
 * subtrair é trivial, e o que estraga um relatório de variação é afirmar
 * percentual onde não existe base, ordenar pelo valor em vez de pela mudança,
 * ou encher a lista de centavos.
 */

import { describe, expect, it } from 'vitest';
import { averageSlices, computeVariations, type PeriodSlice } from './variation';

const slice = (
  categoryId: string,
  amountCents: number,
  transactionCount = 1,
  name = categoryId,
): PeriodSlice => ({
  categoryId,
  categoryName: name,
  parentId: null,
  color: null,
  amountCents,
  transactionCount,
});

describe('computeVariations', () => {
  it('a subida e a queda aparecem com sinal', () => {
    const { categories } = computeVariations(
      [slice('mercado', 143_000), slice('transporte', 42_000)],
      [slice('mercado', 100_000), slice('transporte', 54_000)],
    );

    expect(categories.map((c) => [c.categoryId, c.deltaCents, c.percent])).toEqual([
      ['mercado', 43_000, 43],
      ['transporte', -12_000, -22],
    ]);
  });

  it('ordena pelo MÓDULO da variação, não pelo valor do período', () => {
    const { categories } = computeVariations(
      // Aluguel é o maior gasto e não mudou nada; mercado mudou pouco em
      // valor absoluto mas é a única notícia.
      [slice('aluguel', 200_000), slice('mercado', 143_000)],
      [slice('aluguel', 200_000), slice('mercado', 100_000)],
    );

    expect(categories.map((c) => c.categoryId)).toEqual(['mercado']);
  });

  it('uma queda grande vence uma alta pequena na ordenação', () => {
    const { categories } = computeVariations(
      [slice('transporte', 10_000), slice('mercado', 110_000)],
      [slice('transporte', 90_000), slice('mercado', 100_000)],
    );

    expect(categories.map((c) => c.categoryId)).toEqual(['transporte', 'mercado']);
  });

  it('categoria sem base NÃO ganha percentual inventado', () => {
    const { categories } = computeVariations([slice('assinaturas', 30_000)], []);

    expect(categories[0]!.kind).toBe('NEW');
    expect(categories[0]!.percent).toBeNull();
    expect(categories[0]!.baselineCents).toBe(0);
  });

  it('categoria que sumiu é notícia, com o valor que deixou de sair', () => {
    const { categories } = computeVariations([], [slice('academia', 15_000)]);

    expect(categories[0]!.kind).toBe('GONE');
    expect(categories[0]!.deltaCents).toBe(-15_000);
    expect(categories[0]!.percent).toBe(-100);
  });

  it('variação abaixo do piso é ruído e não entra', () => {
    const { categories } = computeVariations(
      [slice('padaria', 10_230)],
      [slice('padaria', 10_000)],
    );

    expect(categories).toEqual([]);
  });

  it('o piso é parâmetro de quem chama', () => {
    const { categories } = computeVariations(
      [slice('padaria', 10_230)],
      [slice('padaria', 10_000)],
      { minDeltaCents: 100 },
    );

    expect(categories).toHaveLength(1);
  });

  it('o total e o percentual do total vêm juntos', () => {
    const summary = computeVariations(
      [slice('a', 60_000), slice('b', 40_000)],
      [slice('a', 50_000), slice('b', 30_000)],
    );

    expect(summary.currentTotalCents).toBe(100_000);
    expect(summary.baselineTotalCents).toBe(80_000);
    expect(summary.deltaCents).toBe(20_000);
    expect(summary.percent).toBe(25);
  });

  it('base zero no total também não inventa percentual', () => {
    const summary = computeVariations([slice('a', 60_000)], []);

    expect(summary.percent).toBeNull();
  });

  it('usa o nome ATUAL da categoria, não o do período de base', () => {
    const { categories } = computeVariations(
      [slice('cat', 50_000, 1, 'Mercado e feira')],
      [slice('cat', 20_000, 1, 'Mercado')],
    );

    expect(categories[0]!.categoryName).toBe('Mercado e feira');
  });

  it('o limite corta depois de ordenar', () => {
    const { categories } = computeVariations(
      [slice('a', 100_000), slice('b', 50_000)],
      [slice('a', 10_000), slice('b', 45_000)],
      { limit: 1 },
    );

    expect(categories.map((c) => c.categoryId)).toEqual(['a']);
  });

  it('valor igual nos dois lados não aparece', () => {
    const { categories } = computeVariations([slice('a', 50_000)], [slice('a', 50_000)]);

    expect(categories).toEqual([]);
  });
});

describe('averageSlices', () => {
  it('divide pelo NÚMERO DE PERÍODOS, não pelos períodos em que apareceu', () => {
    const average = averageSlices([[slice('eventual', 90_000)], [], []]);

    expect(average[0]!.amountCents).toBe(30_000);
  });

  it('soma as categorias de todos os períodos', () => {
    const average = averageSlices([
      [slice('mercado', 100_000), slice('luz', 20_000)],
      [slice('mercado', 140_000)],
    ]);

    const byId = new Map(average.map((s) => [s.categoryId, s.amountCents]));
    expect(byId.get('mercado')).toBe(120_000);
    expect(byId.get('luz')).toBe(10_000);
  });

  it('sem período nenhum, lista vazia', () => {
    expect(averageSlices([])).toEqual([]);
  });
});
