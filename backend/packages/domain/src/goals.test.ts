/**
 * A projeção de meta (UC-102), escrita antes da implementação (etapa 5).
 *
 * O ponto delicado aqui é o RITMO. "Média dos aportes" tem três respostas
 * diferentes e todas parecem certas: média por aporte, média pelos meses em
 * que houve aporte, e média pelos meses corridos. Só a última responde à
 * pergunta que a tela faz — "no ritmo atual, quando fecha?" — porque um mês
 * sem guardar nada é justamente o que atrasa a meta, e os outros dois jeitos
 * fazem esse mês sumir da conta.
 */

import { describe, expect, it } from 'vitest';
import { projectGoal, type GoalContributionSpec } from './goals';

const aporte = (date: string, amountCents: number): GoalContributionSpec => ({ date, amountCents });

describe('projectGoal — acumulado e alcance', () => {
  it('soma os aportes', () => {
    const p = projectGoal(
      [aporte('2026-01-10', 30_000), aporte('2026-02-10', 20_000)],
      100_000,
      null,
      '2026-02',
    );

    expect(p.accumulatedCents).toBe(50_000);
    expect(p.remainingCents).toBe(50_000);
    expect(p.reached).toBe(false);
  });

  it('sem aporte nenhum: acumulado zero e falta tudo', () => {
    const p = projectGoal([], 100_000, null, '2026-02');

    expect(p.accumulatedCents).toBe(0);
    expect(p.remainingCents).toBe(100_000);
    expect(p.monthlyPaceCents).toBe(0);
  });

  it('atingir exatamente o alvo já conta como alcançada', () => {
    const p = projectGoal([aporte('2026-01-10', 100_000)], 100_000, null, '2026-01');

    expect(p.reached).toBe(true);
    expect(p.remainingCents).toBe(0);
  });

  it('passar do alvo não devolve falta negativa', () => {
    const p = projectGoal([aporte('2026-01-10', 150_000)], 100_000, null, '2026-01');

    expect(p.remainingCents).toBe(0);
  });

  it('a conclusão é o mês do aporte que ATINGIU o alvo, não o do último aporte', () => {
    const p = projectGoal(
      [
        aporte('2026-01-10', 60_000),
        aporte('2026-02-10', 40_000), // aqui fechou
        aporte('2026-03-10', 10_000),
      ],
      100_000,
      null,
      '2026-03',
    );

    expect(p.reached).toBe(true);
    expect(p.estimatedCompletionMonth).toBe('2026-02');
  });
});

describe('projectGoal — o ritmo', () => {
  it('conta os meses CORRIDOS, não só os meses com aporte', () => {
    // Guardou 60.000 em janeiro e nada em fevereiro e março.
    const p = projectGoal([aporte('2026-01-10', 60_000)], 1_000_000, null, '2026-03');

    expect(p.monthlyPaceCents).toBe(20_000);
  });

  it('vários aportes no mesmo mês somam', () => {
    const p = projectGoal(
      [aporte('2026-01-05', 10_000), aporte('2026-01-20', 20_000)],
      1_000_000,
      null,
      '2026-01',
    );

    expect(p.monthlyPaceCents).toBe(30_000);
  });

  it('a janela não passa do lookback: parar de guardar derruba o ritmo', () => {
    const antigos = [aporte('2025-01-10', 1_000_000)];
    const p = projectGoal(antigos, 5_000_000, null, '2026-06', 6);

    expect(p.monthlyPaceCents).toBe(0);
  });

  it('a janela não começa antes do primeiro aporte', () => {
    // Primeiro aporte em maio, referência em junho: 2 meses, não 6.
    const p = projectGoal(
      [aporte('2026-05-10', 50_000), aporte('2026-06-10', 50_000)],
      1_000_000,
      null,
      '2026-06',
      6,
    );

    expect(p.monthlyPaceCents).toBe(50_000);
  });

  it('aporte depois do mês de referência não entra no ritmo', () => {
    const p = projectGoal(
      [aporte('2026-01-10', 50_000), aporte('2026-09-10', 900_000)],
      1_000_000,
      null,
      '2026-01',
    );

    expect(p.monthlyPaceCents).toBe(50_000);
    expect(p.accumulatedCents).toBe(950_000);
  });
});

describe('projectGoal — quando fecha', () => {
  it('projeta pelo ritmo atual', () => {
    // 50.000 por mês, faltam 200.000 → 4 meses depois de fevereiro.
    const p = projectGoal(
      [aporte('2026-01-10', 50_000), aporte('2026-02-10', 50_000)],
      300_000,
      null,
      '2026-02',
    );

    expect(p.monthlyPaceCents).toBe(50_000);
    expect(p.estimatedCompletionMonth).toBe('2026-06');
  });

  it('arredonda para cima: sobrar troco ainda é mais um mês', () => {
    const p = projectGoal([aporte('2026-01-10', 30_000)], 100_000, null, '2026-01');

    // Faltam 70.000 a 30.000/mês = 2,33 → 3 meses.
    expect(p.estimatedCompletionMonth).toBe('2026-04');
  });

  it('ritmo zero não projeta data nenhuma — e não divide por zero', () => {
    const p = projectGoal([], 100_000, null, '2026-01');

    expect(p.monthlyPaceCents).toBe(0);
    expect(p.estimatedCompletionMonth).toBeNull();
  });
});

describe('projectGoal — o prazo', () => {
  it('sem prazo não há aporte exigido', () => {
    const p = projectGoal([], 100_000, null, '2026-01');

    expect(p.requiredMonthlyCents).toBeNull();
  });

  it('com prazo, exige (falta ÷ meses restantes)', () => {
    const p = projectGoal([], 1_200_000, '2026-12-31', '2026-01');

    expect(p.requiredMonthlyCents).toBe(100_000);
  });

  it('prazo vencido exige o que falta de uma vez, sem dividir por zero', () => {
    const p = projectGoal([aporte('2025-01-10', 20_000)], 100_000, '2025-06-30', '2026-01');

    expect(Number.isFinite(p.requiredMonthlyCents!)).toBe(true);
    expect(p.requiredMonthlyCents).toBe(80_000);
  });

  it('meta já alcançada não exige mais nada, mesmo com prazo', () => {
    const p = projectGoal([aporte('2026-01-10', 100_000)], 100_000, '2026-12-31', '2026-01');

    expect(p.requiredMonthlyCents).toBe(0);
  });

  it('adiantar-se BAIXA o exigido: o cálculo é sobre o que falta, não sobre o alvo', () => {
    const p = projectGoal(
      [aporte('2026-01-10', 100_000), aporte('2026-02-10', 100_000)],
      1_200_000,
      '2026-12-31',
      '2026-02',
    );

    // Faltam 1.000.000 e restam 11 meses (fev a dez), não 12 meses de 1.200.000.
    expect(p.monthlyPaceCents).toBe(100_000);
    expect(p.requiredMonthlyCents).toBe(90_910);
    expect(p.onTrack).toBe(true);
  });

  it('fora do ritmo: guarda menos do que precisaria', () => {
    const p = projectGoal(
      [aporte('2026-01-10', 10_000), aporte('2026-02-10', 10_000)],
      1_200_000,
      '2026-12-31',
      '2026-02',
    );

    expect(p.onTrack).toBe(false);
  });

  it('meta alcançada está sempre no ritmo', () => {
    const p = projectGoal([aporte('2026-01-10', 100_000)], 100_000, '2026-02-28', '2026-01');

    expect(p.onTrack).toBe(true);
  });

  it('sem prazo, estar no ritmo é apenas estar guardando algo', () => {
    const guardando = projectGoal([aporte('2026-01-10', 1_000)], 100_000, null, '2026-01');
    const parado = projectGoal([], 100_000, null, '2026-01');

    expect(guardando.onTrack).toBe(true);
    expect(parado.onTrack).toBe(false);
  });
});
