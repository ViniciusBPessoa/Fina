/**
 * A simulação "e se" (etapa 11).
 *
 * O que estes testes protegem, acima de tudo, é a COMPARABILIDADE: as duas
 * previsões têm de sair do mesmo saldo, da mesma janela e do mesmo cenário,
 * porque a tela vai subtrair uma da outra e chamar o resultado de "custo da
 * decisão". Se os dois lados divergirem em qualquer premissa, a subtração
 * produz um número que parece o custo e não é.
 */

import { describe, expect, it } from 'vitest';
import { projectGoalReach, simulate } from './simulation';
import type { ForecastInput, SavingsGoalSpec, SavingsPlanSpec } from './forecast';

const base = (overrides: Partial<ForecastInput> = {}): ForecastInput => ({
  openingBalanceCents: 500_000,
  from: '2026-01',
  months: 12,
  scenario: 'expected',
  occurrences: [
    // Salário e aluguel, todo mês, para a sobra ser previsível: +2.000.
    ...Array.from({ length: 12 }, (_, i) => ({
      date: `2026-${String(i + 1).padStart(2, '0')}-05`,
      type: 'INCOME' as const,
      amountCents: 500_000,
      minCents: null,
      maxCents: null,
      certainty: 'CONFIRMED' as const,
    })),
    ...Array.from({ length: 12 }, (_, i) => ({
      date: `2026-${String(i + 1).padStart(2, '0')}-10`,
      type: 'EXPENSE' as const,
      amountCents: 300_000,
      minCents: null,
      maxCents: null,
      certainty: 'CONFIRMED' as const,
    })),
  ],
  ...overrides,
});

describe('simulate — a comparação', () => {
  it('sem hipótese nenhuma, os dois lados são idênticos', () => {
    const result = simulate(base(), {});

    expect(result.endBalanceDeltaCents).toBe(0);
    expect(result.months.every((m) => m.deltaCents === 0)).toBe(true);
    expect(result.simulated.months).toEqual(result.baseline.months);
  });

  it('compra parcelada: as parcelas somam o total e o caixa cai exatamente isso', () => {
    const result = simulate(base(), {
      purchases: [
        { label: 'Geladeira', totalCents: 420_000, installments: 12, firstDate: '2026-01-20' },
      ],
    });

    expect(result.endBalanceDeltaCents).toBe(-420_000);
    // A primeira parcela carrega o resto (ver `splitInstallments`), então o
    // mês 1 cai um pouco mais que os outros.
    expect(result.months[0]!.deltaCents).toBe(-35_000);
  });

  it('o parcelamento que estoura a janela só cobra as parcelas que caem nela', () => {
    const result = simulate(base({ months: 6 }), {
      purchases: [
        { label: 'Notebook', totalCents: 1_200_000, installments: 24, firstDate: '2026-01-15' },
      ],
    });

    // 6 parcelas de 50.000 dentro da janela, e a primeira leva o resto (0).
    expect(result.endBalanceDeltaCents).toBe(-300_000);
  });

  it('despesa mensal hipotética entra em todos os meses a partir do início', () => {
    const result = simulate(base(), {
      items: [
        {
          label: 'Academia',
          type: 'EXPENSE',
          amountCents: 15_000,
          frequency: 'MONTHLY',
          startDate: '2026-03-10',
          endDate: null,
        },
      ],
    });

    expect(result.months[0]!.deltaCents).toBe(0);
    expect(result.months[1]!.deltaCents).toBe(0);
    expect(result.months[2]!.deltaCents).toBe(-15_000);
    // Março a dezembro: dez meses.
    expect(result.endBalanceDeltaCents).toBe(-150_000);
  });

  it('receita hipotética melhora o caixa', () => {
    const result = simulate(base(), {
      items: [
        {
          label: 'Aluguel de um quarto',
          type: 'INCOME',
          amountCents: 80_000,
          frequency: 'MONTHLY',
          startDate: '2026-01-05',
          endDate: null,
        },
      ],
    });

    expect(result.endBalanceDeltaCents).toBe(80_000 * 12);
  });

  it('a hipótese conta no cenário OTIMISTA também (decisão 2)', () => {
    const result = simulate(base({ scenario: 'optimistic' }), {
      items: [
        {
          label: 'Financiamento',
          type: 'EXPENSE',
          amountCents: 100_000,
          frequency: 'MONTHLY',
          startDate: '2026-01-15',
          endDate: null,
        },
      ],
    });

    expect(result.endBalanceDeltaCents).toBe(-1_200_000);
  });

  it('queda de renda: escala só a receita', () => {
    const result = simulate(base(), { incomeDeltaPercent: -20 });

    // 20% de 5.000, doze vezes.
    expect(result.endBalanceDeltaCents).toBe(-100_000 * 12);
  });

  it('mostra o mês em que a hipótese joga o caixa no vermelho', () => {
    const result = simulate(base(), {
      items: [
        {
          label: 'Caro demais',
          type: 'EXPENSE',
          amountCents: 250_000,
          frequency: 'MONTHLY',
          startDate: '2026-01-15',
          endDate: null,
        },
      ],
    });

    expect(result.firstNegativeBaseline).toBeNull();
    expect(result.firstNegativeSimulated).not.toBeNull();
  });

  it('recusa mais hipóteses do que a conta aceita', () => {
    const purchase = {
      label: 'x',
      totalCents: 10_000,
      installments: 2,
      firstDate: '2026-01-10',
    };

    expect(() =>
      simulate(base(), { purchases: Array.from({ length: 11 }, () => purchase) }),
    ).toThrow(/até 10 hipóteses/);
  });

  it('a ocorrência do dia 31 do último mês da janela NÃO é perdida', () => {
    // Janela de um mês, item no dia 31. Fechar a janela no dia 28 — o erro
    // fácil — daria delta zero aqui.
    const result = simulate(base({ months: 1 }), {
      items: [
        {
          label: 'Último dia',
          type: 'EXPENSE',
          amountCents: 10_000,
          frequency: 'MONTHLY',
          startDate: '2026-01-31',
          endDate: null,
        },
      ],
    });

    expect(result.endBalanceDeltaCents).toBe(-10_000);
  });
});

// ---------------------------------------------------------------------------

const goal = (id: string, targetCents: number, overrides: Partial<SavingsGoalSpec> = {}) => ({
  id,
  targetCents,
  deadline: null,
  priority: 0,
  accumulatedCents: 0,
  completed: false,
  ...overrides,
});

describe('projectGoalReach', () => {
  it('sem plano, a sobra do mês vai para a meta', () => {
    const forecast = simulate(base(), {}).baseline;
    // Sobra de 2.000/mês; meta de 6.000 fecha no terceiro mês.
    const reach = projectGoalReach(forecast, null, [goal('viagem', 600_000)]);

    expect(reach.get('viagem')).toBe('2026-03');
  });

  it('com plano, guarda o que o plano manda e a meta demora mais', () => {
    const forecast = simulate(base(), {}).baseline;
    const plan: SavingsPlanSpec = {
      mode: 'FIXED',
      amountCents: 100_000,
      percent: null,
      startMonth: '2026-01',
      active: true,
    };

    // 1.000/mês em vez de 2.000: seis meses em vez de três.
    expect(projectGoalReach(forecast, plan, [goal('viagem', 600_000)]).get('viagem')).toBe(
      '2026-06',
    );
  });

  it('a prioridade decide quem fecha primeiro', () => {
    const forecast = simulate(base(), {}).baseline;
    const reach = projectGoalReach(forecast, null, [
      goal('segunda', 400_000, { priority: 2 }),
      goal('primeira', 400_000, { priority: 1 }),
    ]);

    expect(reach.get('primeira')).toBe('2026-02');
    expect(reach.get('segunda')).toBe('2026-04');
  });

  it('meta que não cabe na janela devolve null em vez de um mês inventado', () => {
    const forecast = simulate(base(), {}).baseline;

    expect(projectGoalReach(forecast, null, [goal('casa', 90_000_000)]).get('casa')).toBeNull();
  });

  it('meta já alcançada fecha no primeiro mês, não "nunca"', () => {
    const forecast = simulate(base(), {}).baseline;
    const reach = projectGoalReach(forecast, null, [
      goal('pronta', 100_000, { accumulatedCents: 100_000 }),
    ]);

    expect(reach.get('pronta')).toBe('2026-01');
  });
});

describe('simulate — impacto na meta', () => {
  const goals = [goal('viagem', 600_000)];

  it('diz em quantos meses a compra atrasa a meta', () => {
    const result = simulate(
      base(),
      {
        purchases: [
          { label: 'Geladeira', totalCents: 240_000, installments: 12, firstDate: '2026-01-20' },
        ],
      },
      { plan: null, goals },
    );

    const impact = result.goals[0]!;
    expect(impact.baselineReachMonth).toBe('2026-03');
    // Sobra cai de 2.000 para 1.800: a meta de 6.000 passa para o quarto mês.
    expect(impact.simulatedReachMonth).toBe('2026-04');
    expect(impact.delayMonths).toBe(1);
    expect(impact.lostInWindow).toBe(false);
  });

  it('marca a meta que deixou de fechar dentro da janela', () => {
    const result = simulate(
      base(),
      {
        items: [
          {
            label: 'Financiamento',
            type: 'EXPENSE',
            amountCents: 200_000,
            frequency: 'MONTHLY',
            startDate: '2026-01-15',
            endDate: null,
          },
        ],
      },
      { plan: null, goals },
    );

    const impact = result.goals[0]!;
    expect(impact.baselineReachMonth).toBe('2026-03');
    expect(impact.simulatedReachMonth).toBeNull();
    expect(impact.lostInWindow).toBe(true);
    expect(impact.delayMonths).toBeNull();
  });

  it('sem metas informadas, não inventa impacto', () => {
    expect(simulate(base(), {}).goals).toEqual([]);
  });
});
