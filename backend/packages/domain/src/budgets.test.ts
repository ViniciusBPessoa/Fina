/**
 * Os casos de borda do orçamento (etapa 7).
 *
 * O teste que sustenta o UC-099 é o de `thresholdsCovered`: sem ele, quem pula
 * de zero direto para 150% receberia o aviso de "passou de 80%" depois, na
 * primeira vez que um estorno derrubasse o gasto para 90% — e o aviso chegaria
 * dizendo uma boa notícia com cara de má.
 */

import { describe, expect, it } from 'vitest';
import {
  budgetStatus,
  rollUpByCategory,
  savingsRate,
  thresholdReached,
  thresholdsCovered,
} from './budgets';

describe('budgetStatus', () => {
  it('calcula percentual, resto e estouro', () => {
    const s = budgetStatus(100_000, 75_000);

    expect(s.percent).toBe(75);
    expect(s.remainingCents).toBe(25_000);
    expect(s.exceeded).toBe(false);
  });

  it('gasto igual ao limite NÃO é estouro', () => {
    const s = budgetStatus(100_000, 100_000);

    expect(s.percent).toBe(100);
    expect(s.remainingCents).toBe(0);
    expect(s.exceeded).toBe(false);
  });

  it('estourado mostra o percentual REAL, sem teto em 100', () => {
    const s = budgetStatus(100_000, 140_000);

    expect(s.percent).toBe(140);
    expect(s.exceeded).toBe(true);
  });

  it('o resto nunca é negativo', () => {
    expect(budgetStatus(100_000, 140_000).remainingCents).toBe(0);
  });

  it('limite zero não divide por zero', () => {
    const s = budgetStatus(0, 50_000);

    expect(s.percent).toBe(0);
    expect(s.exceeded).toBe(false);
  });

  it('sem gasto nenhum', () => {
    const s = budgetStatus(100_000, 0);

    expect(s.percent).toBe(0);
    expect(s.remainingCents).toBe(100_000);
  });
});

describe('thresholdReached — o limiar alcançado (UC-099)', () => {
  it('abaixo de 80% não alcança nada', () => {
    expect(thresholdReached(100_000, 79_999)).toBeNull();
  });

  it('exatamente 80% alcança 80', () => {
    expect(thresholdReached(100_000, 80_000)).toBe(80);
  });

  it('entre 80 e 100 continua sendo 80', () => {
    expect(thresholdReached(100_000, 99_999)).toBe(80);
  });

  it('exatamente 100% alcança 100', () => {
    expect(thresholdReached(100_000, 100_000)).toBe(100);
  });

  it('acima de 100% devolve 100, não 150', () => {
    expect(thresholdReached(100_000, 150_000)).toBe(100);
  });

  it('devolve UM limiar, nunca dois: quem estoura direto recebe só o de 100', () => {
    expect(thresholdReached(100_000, 150_000)).toBe(100);
  });

  it('limite zero nunca alcança limiar', () => {
    expect(thresholdReached(0, 999_999)).toBeNull();
  });
});

describe('thresholdsCovered — o que passa a contar como já avisado', () => {
  it('nada abaixo de 80%', () => {
    expect(thresholdsCovered(100_000, 50_000)).toEqual([]);
  });

  it('em 85% cobre só o de 80', () => {
    expect(thresholdsCovered(100_000, 85_000)).toEqual([80]);
  });

  it('pular direto para 150% cobre os DOIS', () => {
    // Sem isto, um estorno que derrubasse o gasto para 90% faria o aviso de
    // 80% chegar depois do de 100%.
    expect(thresholdsCovered(100_000, 150_000)).toEqual([80, 100]);
  });
});

describe('rollUpByCategory — a árvore (UC-098)', () => {
  const arvore = [
    { id: 'alimentacao', parentId: null },
    { id: 'supermercado', parentId: 'alimentacao' },
    { id: 'delivery', parentId: 'alimentacao' },
    { id: 'moradia', parentId: null },
  ];

  it('o gasto da filha soma na mãe', () => {
    const total = rollUpByCategory(
      arvore,
      new Map([
        ['supermercado', 50_000],
        ['delivery', 20_000],
      ]),
    );

    expect(total.get('alimentacao')).toBe(70_000);
    expect(total.get('supermercado')).toBe(50_000);
  });

  it('o gasto lançado DIRETO na mãe soma com o das filhas', () => {
    const total = rollUpByCategory(
      arvore,
      new Map([
        ['alimentacao', 10_000],
        ['supermercado', 50_000],
      ]),
    );

    expect(total.get('alimentacao')).toBe(60_000);
  });

  it('não vaza para outra raiz', () => {
    const total = rollUpByCategory(arvore, new Map([['supermercado', 50_000]]));

    expect(total.get('moradia')).toBeUndefined();
  });

  it('sobe a árvore INTEIRA, não um nível só', () => {
    const tresNiveis = [
      { id: 'avo', parentId: null },
      { id: 'mae', parentId: 'avo' },
      { id: 'neta', parentId: 'mae' },
    ];

    const total = rollUpByCategory(tresNiveis, new Map([['neta', 30_000]]));

    expect(total.get('neta')).toBe(30_000);
    expect(total.get('mae')).toBe(30_000);
    expect(total.get('avo')).toBe(30_000);
  });

  it('um ciclo no banco não trava o servidor', () => {
    const ciclo = [
      { id: 'a', parentId: 'b' },
      { id: 'b', parentId: 'a' },
    ];

    const total = rollUpByCategory(ciclo, new Map([['a', 10_000]]));

    expect(total.get('a')).toBe(10_000);
    expect(total.get('b')).toBe(10_000);
  });

  it('categoria desconhecida não quebra: soma só nela mesma', () => {
    const total = rollUpByCategory(arvore, new Map([['sumiu', 1_000]]));

    expect(total.get('sumiu')).toBe(1_000);
  });
});

describe('savingsRate — a taxa de poupança (UC-121)', () => {
  it('(renda − despesa) ÷ renda', () => {
    expect(savingsRate(500_000, 400_000)).toBe(20);
  });

  it('gastar tudo é zero por cento', () => {
    expect(savingsRate(500_000, 500_000)).toBe(0);
  });

  it('gastar mais do que entrou é negativo', () => {
    expect(savingsRate(500_000, 600_000)).toBe(-20);
  });

  it('mês sem renda devolve null, não zero', () => {
    // "Poupei 0% de nada" e "não dá para dizer" são afirmações diferentes.
    expect(savingsRate(0, 100_000)).toBeNull();
  });
});
