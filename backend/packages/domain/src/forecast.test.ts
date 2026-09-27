/**
 * Os casos de borda da previsão e do plano de poupança, escritos antes da
 * implementação (etapa 5).
 *
 * O que estes testes existem para travar: a ASSIMETRIA dos cenários. É muito
 * fácil escrever um "conservador" que filtra tudo que não é `CONFIRMED` e sai
 * mostrando MAIS dinheiro do que o esperado — porque jogou fora as despesas
 * incertas junto com as receitas incertas. Um pior caso que esconde risco é
 * pior que não ter cenário nenhum, e os testes abaixo não deixam isso passar.
 */

import { describe, expect, it } from 'vitest';
import { RuleViolation } from './errors';
import {
  computeForecast,
  savingsPlan,
  type ForecastOccurrence,
  type SavingsGoalSpec,
  type SavingsPlanSpec,
} from './forecast';

/** Uma ocorrência prevista, da qual cada teste muda só o que interessa. */
function occ(patch: Partial<ForecastOccurrence> = {}): ForecastOccurrence {
  return {
    date: '2026-01-10',
    type: 'EXPENSE',
    amountCents: 100_000,
    minCents: null,
    maxCents: null,
    certainty: 'CONFIRMED',
    ...patch,
  };
}

const base = { openingBalanceCents: 0, from: '2026-01', months: 1 } as const;

describe('computeForecast — a janela', () => {
  it('devolve exatamente os meses pedidos, em ordem', () => {
    const f = computeForecast({
      ...base,
      months: 3,
      scenario: 'expected',
      occurrences: [],
    });

    expect(f.months.map((m) => m.month)).toEqual(['2026-01', '2026-02', '2026-03']);
  });

  it('atravessa a virada do ano', () => {
    const f = computeForecast({
      ...base,
      from: '2026-11',
      months: 3,
      scenario: 'expected',
      occurrences: [],
    });

    expect(f.months.map((m) => m.month)).toEqual(['2026-11', '2026-12', '2027-01']);
  });

  it('recusa menos de 1 mês e mais de 24 (UC-089)', () => {
    const call = (months: number) =>
      computeForecast({ ...base, months, scenario: 'expected', occurrences: [] });

    expect(() => call(0)).toThrow(RuleViolation);
    expect(() => call(25)).toThrow(RuleViolation);
    expect(() => call(24)).not.toThrow();
    expect(() => call(1)).not.toThrow();
  });

  it('ignora ocorrência fora da janela, dos dois lados', () => {
    const f = computeForecast({
      ...base,
      months: 1,
      scenario: 'expected',
      occurrences: [
        occ({ date: '2025-12-31', amountCents: 500_000 }),
        occ({ date: '2026-02-01', amountCents: 500_000 }),
        occ({ date: '2026-01-15', amountCents: 1_000 }),
      ],
    });

    expect(f.months[0]!.expenseCents).toBe(1_000);
  });

  it('o saldo final de um mês é o saldo inicial do seguinte', () => {
    const f = computeForecast({
      openingBalanceCents: 100_000,
      from: '2026-01',
      months: 3,
      scenario: 'expected',
      occurrences: [
        occ({ date: '2026-01-10', type: 'INCOME', amountCents: 50_000 }),
        occ({ date: '2026-02-10', amountCents: 30_000 }),
      ],
    });

    expect(f.months[0]!.openingBalanceCents).toBe(100_000);
    expect(f.months[0]!.closingBalanceCents).toBe(150_000);
    expect(f.months[1]!.openingBalanceCents).toBe(150_000);
    expect(f.months[1]!.closingBalanceCents).toBe(120_000);
    expect(f.months[2]!.openingBalanceCents).toBe(120_000);
  });

  it('a sobra é entradas menos saídas, independente do saldo acumulado', () => {
    const f = computeForecast({
      openingBalanceCents: -500_000,
      from: '2026-01',
      months: 1,
      scenario: 'expected',
      occurrences: [
        occ({ date: '2026-01-05', type: 'INCOME', amountCents: 700_000 }),
        occ({ date: '2026-01-10', amountCents: 200_000 }),
      ],
    });

    expect(f.months[0]!.leftoverCents).toBe(500_000);
    expect(f.months[0]!.closingBalanceCents).toBe(0);
  });
});

describe('computeForecast — os cenários (UC-090)', () => {
  /** Receita e despesa em cada grau de certeza, para provar a assimetria. */
  const mistura: ForecastOccurrence[] = [
    occ({ date: '2026-01-05', type: 'INCOME', amountCents: 700_000, certainty: 'CONFIRMED' }),
    occ({ date: '2026-01-06', type: 'INCOME', amountCents: 200_000, certainty: 'PROBABLE' }),
    occ({ date: '2026-01-07', type: 'INCOME', amountCents: 100_000, certainty: 'UNCERTAIN' }),
    occ({ date: '2026-01-10', amountCents: 180_000, certainty: 'CONFIRMED' }),
    occ({ date: '2026-01-11', amountCents: 50_000, certainty: 'PROBABLE' }),
    occ({ date: '2026-01-12', amountCents: 300_000, certainty: 'UNCERTAIN' }),
  ];

  const cenario = (scenario: 'conservative' | 'expected' | 'optimistic') =>
    computeForecast({ ...base, scenario, occurrences: mistura }).months[0]!;

  it('conservador: só receita CONFIRMED, mas TODA despesa', () => {
    const m = cenario('conservative');

    expect(m.incomeCents).toBe(700_000);
    expect(m.expenseCents).toBe(180_000 + 50_000 + 300_000);
  });

  it('esperado: CONFIRMED e PROBABLE dos dois lados', () => {
    const m = cenario('expected');

    expect(m.incomeCents).toBe(700_000 + 200_000);
    expect(m.expenseCents).toBe(180_000 + 50_000);
  });

  it('otimista: toda receita, mas só despesa CONFIRMED', () => {
    const m = cenario('optimistic');

    expect(m.incomeCents).toBe(700_000 + 200_000 + 100_000);
    expect(m.expenseCents).toBe(180_000);
  });

  it('o conservador NUNCA sobra mais que o esperado, e o esperado nunca mais que o otimista', () => {
    expect(cenario('conservative').leftoverCents).toBeLessThan(cenario('expected').leftoverCents);
    expect(cenario('expected').leftoverCents).toBeLessThan(cenario('optimistic').leftoverCents);
  });

  it('despesa incerta APARECE no conservador — é o risco que o cenário existe para mostrar', () => {
    const semIncerta = computeForecast({
      ...base,
      scenario: 'conservative',
      occurrences: mistura.filter((o) => o.certainty !== 'UNCERTAIN'),
    }).months[0]!;

    expect(cenario('conservative').expenseCents).toBeGreaterThan(semIncerta.expenseCents);
  });
});

describe('computeForecast — faixa de valores (RANGE)', () => {
  const faixa = (type: 'INCOME' | 'EXPENSE') =>
    occ({ date: '2026-01-10', type, amountCents: 50_000, minCents: 40_000, maxCents: 60_000 });

  it('conservador usa o MÍNIMO da receita e o MÁXIMO da despesa', () => {
    const receita = computeForecast({
      ...base,
      scenario: 'conservative',
      occurrences: [faixa('INCOME')],
    }).months[0]!;
    const despesa = computeForecast({
      ...base,
      scenario: 'conservative',
      occurrences: [faixa('EXPENSE')],
    }).months[0]!;

    expect(receita.incomeCents).toBe(40_000);
    expect(despesa.expenseCents).toBe(60_000);
  });

  it('otimista usa o MÁXIMO da receita e o MÍNIMO da despesa', () => {
    const receita = computeForecast({
      ...base,
      scenario: 'optimistic',
      occurrences: [faixa('INCOME')],
    }).months[0]!;
    const despesa = computeForecast({
      ...base,
      scenario: 'optimistic',
      occurrences: [faixa('EXPENSE')],
    }).months[0]!;

    expect(receita.incomeCents).toBe(60_000);
    expect(despesa.expenseCents).toBe(40_000);
  });

  it('esperado usa o valor do meio, não as pontas', () => {
    const m = computeForecast({
      ...base,
      scenario: 'expected',
      occurrences: [faixa('EXPENSE')],
    }).months[0]!;

    expect(m.expenseCents).toBe(50_000);
  });

  it('sem min/max, a ponta cai no próprio valor', () => {
    const m = computeForecast({
      ...base,
      scenario: 'conservative',
      occurrences: [occ({ date: '2026-01-10', amountCents: 77_000 })],
    }).months[0]!;

    expect(m.expenseCents).toBe(77_000);
  });
});

describe('computeForecast — o primeiro mês negativo (UC-091)', () => {
  it('aponta o primeiro mês em que o saldo final fica negativo', () => {
    const f = computeForecast({
      openingBalanceCents: 250_000,
      from: '2026-01',
      months: 4,
      scenario: 'expected',
      occurrences: [
        occ({ date: '2026-01-10', amountCents: 100_000 }),
        occ({ date: '2026-02-10', amountCents: 100_000 }),
        occ({ date: '2026-03-10', amountCents: 100_000 }),
        occ({ date: '2026-04-10', amountCents: 100_000 }),
      ],
    });

    expect(f.months.map((m) => m.closingBalanceCents)).toEqual([
      150_000, 50_000, -50_000, -150_000,
    ]);
    expect(f.firstNegativeMonth).toBe('2026-03');
  });

  it('é null quando nenhum mês fecha negativo', () => {
    const f = computeForecast({
      openingBalanceCents: 1_000_000,
      from: '2026-01',
      months: 2,
      scenario: 'expected',
      occurrences: [occ({ date: '2026-01-10', amountCents: 100_000 })],
    });

    expect(f.firstNegativeMonth).toBeNull();
  });

  it('saldo exatamente zero NÃO é negativo', () => {
    const f = computeForecast({
      openingBalanceCents: 100_000,
      from: '2026-01',
      months: 1,
      scenario: 'expected',
      occurrences: [occ({ date: '2026-01-10', amountCents: 100_000 })],
    });

    expect(f.months[0]!.closingBalanceCents).toBe(0);
    expect(f.firstNegativeMonth).toBeNull();
  });

  it('o mês negativo pode mudar conforme o cenário — é esse o ponto', () => {
    const occurrences = [
      occ({ date: '2026-01-10', amountCents: 150_000, certainty: 'UNCERTAIN' }),
      occ({ date: '2026-02-10', amountCents: 150_000, certainty: 'UNCERTAIN' }),
    ];
    const comum = {
      openingBalanceCents: 100_000,
      from: '2026-01',
      months: 2,
      occurrences,
    } as const;

    expect(computeForecast({ ...comum, scenario: 'conservative' }).firstNegativeMonth).toBe(
      '2026-01',
    );
    expect(computeForecast({ ...comum, scenario: 'optimistic' }).firstNegativeMonth).toBeNull();
  });
});

describe('computeForecast — o que a etapa 8 e a 7 vão preencher', () => {
  it('parcelas futuras de cartão entram como despesa do mês em que caem', () => {
    const f = computeForecast({
      ...base,
      months: 2,
      scenario: 'expected',
      occurrences: [],
      installments: [
        { date: '2026-01-15', amountCents: 33_334 },
        { date: '2026-02-15', amountCents: 33_333 },
      ],
    });

    expect(f.months[0]!.expenseCents).toBe(33_334);
    expect(f.months[1]!.expenseCents).toBe(33_333);
  });

  it('fatura em aberto entra como despesa do mês do vencimento', () => {
    const f = computeForecast({
      ...base,
      scenario: 'expected',
      occurrences: [],
      openInvoices: [{ dueDate: '2026-01-20', amountCents: 450_000 }],
    });

    expect(f.months[0]!.expenseCents).toBe(450_000);
  });

  it('orçamento de categoria variável entra pelo que ainda NÃO foi consumido', () => {
    const f = computeForecast({
      ...base,
      scenario: 'expected',
      occurrences: [],
      variableBudgets: [{ month: '2026-01', remainingCents: 120_000 }],
    });

    expect(f.months[0]!.expenseCents).toBe(120_000);
  });

  it('as três fontes somam com os previstos, não substituem', () => {
    const f = computeForecast({
      ...base,
      scenario: 'expected',
      occurrences: [occ({ date: '2026-01-10', amountCents: 10_000 })],
      installments: [{ date: '2026-01-15', amountCents: 20_000 }],
      openInvoices: [{ dueDate: '2026-01-20', amountCents: 30_000 }],
      variableBudgets: [{ month: '2026-01', remainingCents: 40_000 }],
    });

    expect(f.months[0]!.expenseCents).toBe(100_000);
  });

  it('nenhuma delas é afetada pelo cenário: são valores já conhecidos', () => {
    const comum = {
      ...base,
      occurrences: [],
      installments: [{ date: '2026-01-15', amountCents: 20_000 }],
      openInvoices: [{ dueDate: '2026-01-20', amountCents: 30_000 }],
    } as const;

    const conservador = computeForecast({ ...comum, scenario: 'conservative' }).months[0]!;
    const otimista = computeForecast({ ...comum, scenario: 'optimistic' }).months[0]!;

    expect(conservador.expenseCents).toBe(50_000);
    expect(otimista.expenseCents).toBe(50_000);
  });
});

// ------------------------------------------------------------ savingsPlan

function plano(patch: Partial<SavingsPlanSpec> = {}): SavingsPlanSpec {
  return {
    mode: 'FIXED',
    amountCents: 100_000,
    percent: null,
    startMonth: '2026-01',
    active: true,
    ...patch,
  };
}

function meta(patch: Partial<SavingsGoalSpec> = {}): SavingsGoalSpec {
  return {
    id: 'meta-1',
    targetCents: 1_200_000,
    deadline: '2026-12-31',
    priority: 0,
    accumulatedCents: 0,
    completed: false,
    ...patch,
  };
}

/** Uma previsão com a sobra que o teste quiser, sem montar ocorrências. */
function previsaoComSobra(...sobras: number[]) {
  return computeForecast({
    openingBalanceCents: 0,
    from: '2026-01',
    months: sobras.length,
    scenario: 'expected',
    occurrences: sobras.flatMap((valor, i) => {
      const mes = `2026-${String(i + 1).padStart(2, '0')}`;
      return valor >= 0
        ? [occ({ date: `${mes}-05`, type: 'INCOME' as const, amountCents: valor })]
        : [occ({ date: `${mes}-05`, type: 'EXPENSE' as const, amountCents: -valor })];
    }),
  });
}

describe('savingsPlan — quanto deveria guardar (UC-093)', () => {
  it('sem plano, o alvo é zero em todo mês', () => {
    const s = savingsPlan(previsaoComSobra(500_000), null, []);

    expect(s.months[0]!.targetCents).toBe(0);
    expect(s.months[0]!.shortfallCents).toBe(0);
  });

  it('plano inativo não cobra nada', () => {
    const s = savingsPlan(previsaoComSobra(500_000), plano({ active: false }), []);

    expect(s.months[0]!.targetCents).toBe(0);
  });

  it('FIXED cobra o mesmo valor todo mês', () => {
    const s = savingsPlan(previsaoComSobra(500_000, 500_000), plano(), []);

    expect(s.months.map((m) => m.targetCents)).toEqual([100_000, 100_000]);
  });

  it('PERCENT_OF_INCOME cobra o percentual da RECEITA prevista daquele mês', () => {
    const s = savingsPlan(
      previsaoComSobra(1_000_000, 500_000),
      plano({ mode: 'PERCENT_OF_INCOME', amountCents: null, percent: 20 }),
      [],
    );

    expect(s.months.map((m) => m.targetCents)).toEqual([200_000, 100_000]);
  });

  it('mês anterior ao startMonth não cobra nada', () => {
    const s = savingsPlan(previsaoComSobra(500_000, 500_000), plano({ startMonth: '2026-02' }), []);

    expect(s.months.map((m) => m.targetCents)).toEqual([0, 100_000]);
  });

  it('a sobra cobre o alvo: falta zero', () => {
    const s = savingsPlan(previsaoComSobra(500_000), plano(), []);

    expect(s.months[0]!.coveredCents).toBe(100_000);
    expect(s.months[0]!.shortfallCents).toBe(0);
  });

  it('a sobra cobre em parte: falta o resto', () => {
    const s = savingsPlan(previsaoComSobra(30_000), plano(), []);

    expect(s.months[0]!.coveredCents).toBe(30_000);
    expect(s.months[0]!.shortfallCents).toBe(70_000);
  });

  it('sobra negativa não vira cobertura negativa: cobre zero e falta tudo', () => {
    const s = savingsPlan(previsaoComSobra(-200_000), plano(), []);

    expect(s.months[0]!.leftoverCents).toBe(-200_000);
    expect(s.months[0]!.coveredCents).toBe(0);
    expect(s.months[0]!.shortfallCents).toBe(100_000);
  });
});

describe('savingsPlan — aporte necessário por meta', () => {
  it('(alvo − acumulado) ÷ meses até o prazo', () => {
    const s = savingsPlan(previsaoComSobra(10_000_000), null, [
      meta({ targetCents: 1_200_000, accumulatedCents: 0, deadline: '2026-12-31' }),
    ]);

    // Janeiro a dezembro, inclusive, são 12 meses.
    expect(s.goals[0]!.requiredMonthlyCents).toBe(100_000);
  });

  it('desconta o que já foi acumulado', () => {
    const s = savingsPlan(previsaoComSobra(10_000_000), null, [
      meta({ targetCents: 1_200_000, accumulatedCents: 600_000, deadline: '2026-12-31' }),
    ]);

    expect(s.goals[0]!.requiredMonthlyCents).toBe(50_000);
  });

  it('meta sem prazo não tem ritmo exigido', () => {
    const s = savingsPlan(previsaoComSobra(10_000_000), null, [meta({ deadline: null })]);

    expect(s.goals[0]!.requiredMonthlyCents).toBe(0);
  });

  it('PRAZO VENCIDO não divide por zero nem devolve aporte negativo', () => {
    const s = savingsPlan(previsaoComSobra(10_000_000), null, [
      meta({ targetCents: 500_000, accumulatedCents: 100_000, deadline: '2025-06-30' }),
    ]);

    expect(Number.isFinite(s.goals[0]!.requiredMonthlyCents)).toBe(true);
    expect(s.goals[0]!.requiredMonthlyCents).toBe(400_000);
  });

  it('prazo no próprio mês da previsão exige tudo de uma vez', () => {
    const s = savingsPlan(previsaoComSobra(10_000_000), null, [
      meta({ targetCents: 300_000, accumulatedCents: 0, deadline: '2026-01-31' }),
    ]);

    expect(s.goals[0]!.requiredMonthlyCents).toBe(300_000);
  });

  it('já acumulou mais que o alvo: exige zero, nunca negativo', () => {
    const s = savingsPlan(previsaoComSobra(10_000_000), null, [
      meta({ targetCents: 100_000, accumulatedCents: 150_000 }),
    ]);

    expect(s.goals[0]!.requiredMonthlyCents).toBe(0);
  });

  it('meta concluída sai da conta', () => {
    const s = savingsPlan(previsaoComSobra(10_000_000), null, [
      meta({ id: 'feita', completed: true }),
      meta({ id: 'aberta' }),
    ]);

    expect(s.goals.map((g) => g.goalId)).toEqual(['aberta']);
  });

  it('arredonda para cima: faltar um centavo é não fechar no prazo', () => {
    const s = savingsPlan(previsaoComSobra(10_000_000), null, [
      meta({ targetCents: 100_000, accumulatedCents: 0, deadline: '2026-03-31' }),
    ]);

    // 100.000 / 3 = 33.333,33 → 33.334, senão a soma não alcança o alvo.
    expect(s.goals[0]!.requiredMonthlyCents).toBe(33_334);
  });
});

describe('savingsPlan — distribuição por prioridade (UC-105)', () => {
  it('a sobra cobre todas: ninguém fica descoberto', () => {
    const s = savingsPlan(previsaoComSobra(500_000), null, [
      meta({ id: 'a', targetCents: 1_200_000, deadline: '2026-12-31', priority: 0 }),
      meta({ id: 'b', targetCents: 1_200_000, deadline: '2026-12-31', priority: 1 }),
    ]);

    expect(s.goals.map((g) => g.allocatedCents)).toEqual([100_000, 100_000]);
    expect(s.uncoveredGoalIds).toEqual([]);
  });

  it('a sobra não cobre todas: quem tem prioridade menor recebe primeiro', () => {
    const s = savingsPlan(previsaoComSobra(150_000), null, [
      meta({ id: 'urgente', targetCents: 1_200_000, deadline: '2026-12-31', priority: 0 }),
      meta({ id: 'pode-esperar', targetCents: 1_200_000, deadline: '2026-12-31', priority: 5 }),
    ]);

    const porId = Object.fromEntries(s.goals.map((g) => [g.goalId, g]));
    expect(porId['urgente']!.allocatedCents).toBe(100_000);
    expect(porId['pode-esperar']!.allocatedCents).toBe(50_000);
    expect(porId['pode-esperar']!.covered).toBe(false);
    expect(s.uncoveredGoalIds).toEqual(['pode-esperar']);
  });

  it('a sobra acaba no meio: a próxima meta recebe zero e é listada', () => {
    const s = savingsPlan(previsaoComSobra(100_000), null, [
      meta({ id: 'primeira', targetCents: 1_200_000, deadline: '2026-12-31', priority: 0 }),
      meta({ id: 'segunda', targetCents: 1_200_000, deadline: '2026-12-31', priority: 1 }),
    ]);

    const porId = Object.fromEntries(s.goals.map((g) => [g.goalId, g]));
    expect(porId['primeira']!.allocatedCents).toBe(100_000);
    expect(porId['segunda']!.allocatedCents).toBe(0);
    expect(s.uncoveredGoalIds).toEqual(['segunda']);
  });

  it('sobra negativa não distribui nada, e ninguém recebe valor negativo', () => {
    const s = savingsPlan(previsaoComSobra(-100_000), null, [
      meta({ id: 'a', deadline: '2026-12-31' }),
    ]);

    expect(s.goals[0]!.allocatedCents).toBe(0);
    expect(s.uncoveredGoalIds).toEqual(['a']);
  });

  it('empate de prioridade desempata pelo prazo mais próximo', () => {
    const s = savingsPlan(previsaoComSobra(100_000), null, [
      meta({ id: 'longe', targetCents: 1_200_000, deadline: '2026-12-31', priority: 0 }),
      meta({ id: 'perto', targetCents: 600_000, deadline: '2026-06-30', priority: 0 }),
    ]);

    expect(s.goals[0]!.goalId).toBe('perto');
  });

  it('meta sem ritmo exigido não consome a sobra dos outros', () => {
    const s = savingsPlan(previsaoComSobra(100_000), null, [
      meta({ id: 'sem-prazo', deadline: null, priority: 0 }),
      meta({ id: 'com-prazo', targetCents: 1_200_000, deadline: '2026-12-31', priority: 1 }),
    ]);

    const porId = Object.fromEntries(s.goals.map((g) => [g.goalId, g]));
    expect(porId['sem-prazo']!.allocatedCents).toBe(0);
    expect(porId['com-prazo']!.allocatedCents).toBe(100_000);
  });

  it('a soma distribuída nunca passa da sobra do mês', () => {
    const sobra = 137_000;
    const s = savingsPlan(previsaoComSobra(sobra), null, [
      meta({ id: 'a', targetCents: 1_200_000, deadline: '2026-12-31', priority: 0 }),
      meta({ id: 'b', targetCents: 1_200_000, deadline: '2026-12-31', priority: 1 }),
      meta({ id: 'c', targetCents: 1_200_000, deadline: '2026-12-31', priority: 2 }),
    ]);

    const total = s.goals.reduce((acc, g) => acc + g.allocatedCents, 0);
    expect(total).toBeLessThanOrEqual(sobra);
    expect(total).toBe(sobra);
  });
});
