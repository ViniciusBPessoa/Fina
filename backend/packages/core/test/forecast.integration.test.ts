/**
 * Testes de integração da etapa 5 — os critérios de aceite, executáveis.
 *
 * O que só um Postgres de verdade prova aqui: que a previsão enxerga
 * exatamente as mesmas ocorrências que a grade do planejamento (porque as duas
 * passam por `expand`), que o aporte que fecha a meta grava `completedAt` e
 * publica o evento na MESMA transação — inclusive quando quem confirmou foi o
 * cron —, e que o alerta diário não repete dentro do mesmo mês.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  SYSTEM_ACTOR_ID,
  addGoalContribution,
  autoConfirmDue,
  categoryTree,
  computeWorkspaceForecast,
  confirmOccurrence,
  createAccount,
  createGoal,
  createPlannedItem,
  createWorkspace,
  deleteGoal,
  deleteGoalContribution,
  forecastComparison,
  getSavingsPlan,
  goalProjection,
  listGoals,
  publishForecastAlerts,
  registerUser,
  savingsPlanStatus,
  updateGoal,
  upsertSavingsPlan,
  workspacesWithForecast,
} from '../src';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

beforeEach(resetDatabase);
afterAll(closeDatabase);

async function scenario() {
  const { userId } = await registerUser(
    anonCtx,
    { name: 'Dona do espaço', email: 'dona@exemplo.com', password: 'senha-de-teste-123' },
    { allowRegistration: true },
  );

  const { id: workspaceId } = await createWorkspace(ctxFor(userId), userId, {
    name: 'Casa',
    currency: 'BRL',
  });

  const ctx = ctxFor(userId, workspaceId);

  const { id: accountId } = await createAccount(ctx, {
    name: 'Conta corrente',
    type: 'CHECKING',
    initialBalanceCents: 1_000_000,
    initialBalanceDate: '2026-01-01',
    currency: 'BRL',
    includeInTotal: true,
  });

  const tree = await categoryTree(prisma, workspaceId);
  const expenseCategoryId = tree.expense.find((c) => !c.isSystem)!.id;
  const incomeCategoryId = tree.income.find((c) => !c.isSystem)!.id;

  return { userId, workspaceId, ctx, accountId, expenseCategoryId, incomeCategoryId };
}

type Scenario = Awaited<ReturnType<typeof scenario>>;

async function previsto(s: Scenario, patch: Record<string, unknown>) {
  return createPlannedItem(s.ctx, {
    name: 'Aluguel',
    type: 'EXPENSE',
    accountId: s.accountId,
    categoryId: s.expenseCategoryId,
    frequency: 'MONTHLY',
    interval: 1,
    dayOfMonth: 10,
    startDate: '2026-02-10',
    amountMode: 'FIXED',
    amountCents: 100_000,
    certainty: 'CONFIRMED',
    autoConfirm: false,
    ...patch,
  } as Parameters<typeof createPlannedItem>[1]);
}

const janela = { months: 3, from: '2026-02', scenario: 'expected' as const };

describe('UC-089 — ver os próximos meses', () => {
  it('parte do patrimônio atual e desconta o previsto mês a mês', async () => {
    const s = await scenario();
    await previsto(s, {});

    const f = await computeWorkspaceForecast(prisma, s.workspaceId, janela);

    expect(f.months.map((m) => m.month)).toEqual(['2026-02', '2026-03', '2026-04']);
    expect(f.months[0]!.openingBalanceCents).toBe(1_000_000);
    expect(f.months.map((m) => m.expenseCents)).toEqual([100_000, 100_000, 100_000]);
    expect(f.months.map((m) => m.closingBalanceCents)).toEqual([900_000, 800_000, 700_000]);
  });

  it('receita e despesa entram em lados diferentes', async () => {
    const s = await scenario();
    await previsto(s, {
      name: 'Salário',
      type: 'INCOME',
      categoryId: s.incomeCategoryId,
      dayOfMonth: 5,
      startDate: '2026-02-05',
      amountCents: 700_000,
    });
    await previsto(s, {});

    const f = await computeWorkspaceForecast(prisma, s.workspaceId, janela);

    expect(f.months[0]!.incomeCents).toBe(700_000);
    expect(f.months[0]!.expenseCents).toBe(100_000);
    expect(f.months[0]!.leftoverCents).toBe(600_000);
  });

  it('previsto PAUSADO sai da previsão', async () => {
    const s = await scenario();
    const item = await previsto(s, {});

    const antes = await computeWorkspaceForecast(prisma, s.workspaceId, janela);
    await prisma.plannedItem.update({ where: { id: item.id }, data: { active: false } });
    const depois = await computeWorkspaceForecast(prisma, s.workspaceId, janela);

    expect(antes.months[0]!.expenseCents).toBe(100_000);
    expect(depois.months[0]!.expenseCents).toBe(0);
  });

  it('ocorrência JÁ CONFIRMADA não é contada de novo: ela já está no saldo', async () => {
    const s = await scenario();
    const item = await previsto(s, {});

    await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-02-10',
      amountCents: 100_000,
    });

    const f = await computeWorkspaceForecast(prisma, s.workspaceId, janela);

    expect(f.months[0]!.expenseCents).toBe(0);
    expect(f.months[1]!.expenseCents).toBe(100_000);
  });

  it('ocorrência marcada como "não vai acontecer" sai da previsão', async () => {
    const s = await scenario();
    const item = await previsto(s, {});

    await prisma.plannedOverride.create({
      data: {
        id: crypto.randomUUID(),
        plannedItemId: item.id,
        occurrenceDate: new Date('2026-03-10T00:00:00.000Z'),
        status: 'SKIPPED',
        createdById: s.userId,
      },
    });

    const f = await computeWorkspaceForecast(prisma, s.workspaceId, janela);

    expect(f.months.map((m) => m.expenseCents)).toEqual([100_000, 0, 100_000]);
  });

  it('ocorrência ADIADA pesa no mês em que o dinheiro move, não no original', async () => {
    const s = await scenario();
    const item = await previsto(s, {});

    await prisma.plannedOverride.create({
      data: {
        id: crypto.randomUUID(),
        plannedItemId: item.id,
        occurrenceDate: new Date('2026-02-10T00:00:00.000Z'),
        status: 'POSTPONED',
        newDate: new Date('2026-03-05T00:00:00.000Z'),
        createdById: s.userId,
      },
    });

    const f = await computeWorkspaceForecast(prisma, s.workspaceId, janela);

    expect(f.months[0]!.expenseCents).toBe(0);
    expect(f.months[1]!.expenseCents).toBe(200_000);
  });
});

describe('UC-090 e UC-091 — cenários e o primeiro mês negativo', () => {
  it('conservador mantém a despesa incerta; otimista a descarta', async () => {
    const s = await scenario();
    await previsto(s, { name: 'Conserto', certainty: 'UNCERTAIN', amountCents: 300_000 });

    const c = await forecastComparison(prisma, s.workspaceId, janela);

    expect(c.conservative.months[0]!.expenseCents).toBe(300_000);
    expect(c.expected.months[0]!.expenseCents).toBe(0);
    expect(c.optimistic.months[0]!.expenseCents).toBe(0);
  });

  it('conservador descarta a receita incerta; otimista a mantém', async () => {
    const s = await scenario();
    await previsto(s, {
      name: 'Freela',
      type: 'INCOME',
      categoryId: s.incomeCategoryId,
      certainty: 'UNCERTAIN',
      amountCents: 200_000,
    });

    const c = await forecastComparison(prisma, s.workspaceId, janela);

    expect(c.conservative.months[0]!.incomeCents).toBe(0);
    expect(c.optimistic.months[0]!.incomeCents).toBe(200_000);
  });

  it('a sobra do conservador nunca passa a do otimista', async () => {
    const s = await scenario();
    await previsto(s, { certainty: 'PROBABLE' });
    await previsto(s, {
      name: 'Salário',
      type: 'INCOME',
      categoryId: s.incomeCategoryId,
      certainty: 'PROBABLE',
      amountCents: 700_000,
    });

    const c = await forecastComparison(prisma, s.workspaceId, janela);

    expect(c.conservative.months[0]!.leftoverCents).toBeLessThan(
      c.optimistic.months[0]!.leftoverCents,
    );
  });

  it('aponta o primeiro mês que fecha negativo', async () => {
    const s = await scenario();
    await previsto(s, { amountCents: 400_000 });

    const f = await computeWorkspaceForecast(prisma, s.workspaceId, {
      months: 4,
      from: '2026-02',
      scenario: 'expected',
    });

    expect(f.months.map((m) => m.closingBalanceCents)).toEqual([
      600_000, 200_000, -200_000, -600_000,
    ]);
    expect(f.firstNegativeMonth).toBe('2026-04');
  });

  it('o mês negativo difere entre os cenários — é o motivo de existirem', async () => {
    const s = await scenario();
    await previsto(s, { certainty: 'UNCERTAIN', amountCents: 600_000 });

    const c = await forecastComparison(prisma, s.workspaceId, janela);

    expect(c.conservative.firstNegativeMonth).toBe('2026-03');
    expect(c.optimistic.firstNegativeMonth).toBeNull();
  });

  it('a comparação devolve os três cenários sobre os MESMOS meses', async () => {
    const s = await scenario();
    await previsto(s, {});

    const c = await forecastComparison(prisma, s.workspaceId, janela);

    expect(c.months).toEqual(['2026-02', '2026-03', '2026-04']);
    for (const cenario of [c.conservative, c.expected, c.optimistic]) {
      expect(cenario.months.map((m) => m.month)).toEqual(c.months);
    }
  });
});

describe('UC-092 — o plano de poupança', () => {
  it('não existe até ser definido', async () => {
    const s = await scenario();
    expect(await getSavingsPlan(prisma, s.workspaceId)).toBeNull();
  });

  it('grava um valor fixo e devolve o mês como YYYY-MM', async () => {
    const s = await scenario();

    const plan = await upsertSavingsPlan(s.ctx, {
      mode: 'FIXED',
      amountCents: 150_000,
      startMonth: '2026-02',
      active: true,
    });

    expect(plan.mode).toBe('FIXED');
    expect(plan.amountCents).toBe(150_000);
    expect(plan.startMonth).toBe('2026-02');
  });

  it('é UM por espaço: gravar de novo substitui, não duplica', async () => {
    const s = await scenario();

    await upsertSavingsPlan(s.ctx, {
      mode: 'FIXED',
      amountCents: 100_000,
      startMonth: '2026-02',
      active: true,
    });
    await upsertSavingsPlan(s.ctx, {
      mode: 'FIXED',
      amountCents: 250_000,
      startMonth: '2026-02',
      active: true,
    });

    expect(await prisma.savingsPlan.count()).toBe(1);
    expect((await getSavingsPlan(prisma, s.workspaceId))!.amountCents).toBe(250_000);
  });

  it('trocar de modo LIMPA o campo do modo anterior', async () => {
    const s = await scenario();

    await upsertSavingsPlan(s.ctx, {
      mode: 'FIXED',
      amountCents: 100_000,
      startMonth: '2026-02',
      active: true,
    });
    const plan = await upsertSavingsPlan(s.ctx, {
      mode: 'PERCENT_OF_INCOME',
      percent: 20,
      startMonth: '2026-02',
      active: true,
    });

    expect(plan.percent).toBe(20);
    expect(plan.amountCents).toBeNull();
  });
});

describe('UC-093 e UC-105 — se o plano fecha e quem fica descoberto', () => {
  async function comRenda(s: Scenario) {
    await previsto(s, {
      name: 'Salário',
      type: 'INCOME',
      categoryId: s.incomeCategoryId,
      dayOfMonth: 5,
      startDate: '2026-02-05',
      amountCents: 500_000,
    });
  }

  it('a sobra cobre o alvo: falta zero', async () => {
    const s = await scenario();
    await comRenda(s);
    await upsertSavingsPlan(s.ctx, {
      mode: 'FIXED',
      amountCents: 100_000,
      startMonth: '2026-02',
      active: true,
    });

    const status = await savingsPlanStatus(prisma, s.workspaceId, { months: 3, from: '2026-02' });

    expect(status.months[0]!.targetCents).toBe(100_000);
    expect(status.months[0]!.coveredCents).toBe(100_000);
    expect(status.months[0]!.shortfallCents).toBe(0);
  });

  it('percentual da renda usa a receita PREVISTA daquele mês', async () => {
    const s = await scenario();
    await comRenda(s);
    await upsertSavingsPlan(s.ctx, {
      mode: 'PERCENT_OF_INCOME',
      percent: 20,
      startMonth: '2026-02',
      active: true,
    });

    const status = await savingsPlanStatus(prisma, s.workspaceId, { months: 3, from: '2026-02' });

    expect(status.months[0]!.targetCents).toBe(100_000);
  });

  it('sem sobra suficiente, aponta o quanto falta', async () => {
    const s = await scenario();
    await previsto(s, { amountCents: 480_000 });
    await comRenda(s);
    await upsertSavingsPlan(s.ctx, {
      mode: 'FIXED',
      amountCents: 100_000,
      startMonth: '2026-02',
      active: true,
    });

    const status = await savingsPlanStatus(prisma, s.workspaceId, { months: 3, from: '2026-02' });

    expect(status.months[0]!.leftoverCents).toBe(20_000);
    expect(status.months[0]!.coveredCents).toBe(20_000);
    expect(status.months[0]!.shortfallCents).toBe(80_000);
  });

  it('a sobra vai para as metas por prioridade, e diz quem ficou de fora', async () => {
    const s = await scenario();
    await comRenda(s);

    await createGoal(s.ctx, {
      name: 'Viagem',
      targetCents: 1_200_000,
      deadline: '2026-12-31',
      priority: 0,
    });
    await createGoal(s.ctx, {
      name: 'Notebook',
      targetCents: 6_000_000,
      deadline: '2026-12-31',
      priority: 5,
    });

    const status = await savingsPlanStatus(prisma, s.workspaceId, { months: 3, from: '2026-02' });
    const porNome = Object.fromEntries(status.goals.map((g) => [g.goalName, g]));

    // Sobra 500.000. Viagem precisa de 109.091/mês e leva tudo que pede.
    expect(porNome['Viagem']!.covered).toBe(true);
    expect(porNome['Notebook']!.covered).toBe(false);
    expect(status.uncoveredGoalIds).toEqual([porNome['Notebook']!.goalId]);
  });

  it('meta concluída não disputa mais a sobra', async () => {
    const s = await scenario();
    await comRenda(s);

    const goal = await createGoal(s.ctx, {
      name: 'Fechada',
      targetCents: 10_000,
      deadline: '2026-12-31',
      priority: 0,
    });
    await addGoalContribution(s.ctx, goal.id, { amountCents: 10_000, date: '2026-02-01' });

    const status = await savingsPlanStatus(prisma, s.workspaceId, { months: 3, from: '2026-02' });

    expect(status.goals).toEqual([]);
  });
});

describe('UC-100 a UC-102 — metas', () => {
  it('cria, lê e projeta', async () => {
    const s = await scenario();

    const goal = await createGoal(s.ctx, {
      name: 'Viagem',
      targetCents: 1_200_000,
      deadline: '2026-12-31',
      priority: 0,
    });

    expect(goal.accumulatedCents).toBe(0);
    expect(goal.progressPercent).toBe(0);

    const projection = await goalProjection(prisma, s.workspaceId, goal.id, '2026-01');
    expect(projection.requiredMonthlyCents).toBe(100_000);
    expect(projection.reached).toBe(false);
  });

  it('o acumulado é a SOMA dos aportes, não uma coluna', async () => {
    const s = await scenario();
    const goal = await createGoal(s.ctx, { name: 'Viagem', targetCents: 1_000_000, priority: 0 });

    await addGoalContribution(s.ctx, goal.id, { amountCents: 300_000, date: '2026-02-01' });
    await addGoalContribution(s.ctx, goal.id, { amountCents: 200_000, date: '2026-03-01' });

    const lidas = await listGoals(prisma, s.workspaceId, { includeCompleted: 'false' });

    expect(lidas.goals[0]!.accumulatedCents).toBe(500_000);
    expect(lidas.goals[0]!.progressPercent).toBe(50);
  });

  it('apagar um aporte muda o acumulado sozinho, sem escrita de correção', async () => {
    const s = await scenario();
    const goal = await createGoal(s.ctx, { name: 'Viagem', targetCents: 1_000_000, priority: 0 });

    const primeiro = await addGoalContribution(s.ctx, goal.id, {
      amountCents: 300_000,
      date: '2026-02-01',
    });
    await addGoalContribution(s.ctx, goal.id, { amountCents: 200_000, date: '2026-03-01' });
    await deleteGoalContribution(s.ctx, goal.id, primeiro.contribution.id);

    const depois = await listGoals(prisma, s.workspaceId, { includeCompleted: 'false' });
    expect(depois.goals[0]!.accumulatedCents).toBe(200_000);
  });

  it('guardar mais que o alvo mostra mais de 100%, não 100 arredondado', async () => {
    const s = await scenario();
    const goal = await createGoal(s.ctx, { name: 'Viagem', targetCents: 100_000, priority: 0 });

    await addGoalContribution(s.ctx, goal.id, { amountCents: 120_000, date: '2026-02-01' });

    const lidas = await listGoals(prisma, s.workspaceId, { includeCompleted: 'true' });
    expect(lidas.goals[0]!.progressPercent).toBe(120);
  });

  it('editar e apagar', async () => {
    const s = await scenario();
    const goal = await createGoal(s.ctx, { name: 'Viagem', targetCents: 100_000, priority: 0 });

    const editada = await updateGoal(s.ctx, goal.id, { name: 'Viagem de fim de ano' });
    expect(editada.name).toBe('Viagem de fim de ano');

    await deleteGoal(s.ctx, goal.id);
    const lidas = await listGoals(prisma, s.workspaceId, { includeCompleted: 'true' });
    expect(lidas.goals).toEqual([]);
  });
});

describe('UC-103 — a meta fecha no próprio aporte', () => {
  it('o aporte que atinge o alvo grava completedAt e publica goal.completed', async () => {
    const s = await scenario();
    const goal = await createGoal(s.ctx, { name: 'Viagem', targetCents: 100_000, priority: 0 });

    const parcial = await addGoalContribution(s.ctx, goal.id, {
      amountCents: 40_000,
      date: '2026-02-01',
    });
    expect(parcial.completedNow).toBe(false);
    expect(parcial.goal.completedAt).toBeNull();

    const fechou = await addGoalContribution(s.ctx, goal.id, {
      amountCents: 60_000,
      date: '2026-02-15',
    });

    expect(fechou.completedNow).toBe(true);
    expect(fechou.goal.completedAt).not.toBeNull();

    const eventos = await prisma.outbox.findMany({ select: { subject: true } });
    expect(eventos.map((e) => e.subject)).toContain(`fina.ws.${s.workspaceId}.goal.completed`);
  });

  it('meta já fechada que recebe mais aporte NÃO publica de novo', async () => {
    const s = await scenario();
    const goal = await createGoal(s.ctx, { name: 'Viagem', targetCents: 100_000, priority: 0 });

    await addGoalContribution(s.ctx, goal.id, { amountCents: 100_000, date: '2026-02-01' });
    const extra = await addGoalContribution(s.ctx, goal.id, {
      amountCents: 50_000,
      date: '2026-03-01',
    });

    expect(extra.completedNow).toBe(false);

    const fechamentos = await prisma.outbox.count({
      where: { subject: `fina.ws.${s.workspaceId}.goal.completed` },
    });
    expect(fechamentos).toBe(1);
  });

  it('meta concluída sai da listagem padrão, mas volta com includeCompleted', async () => {
    const s = await scenario();
    const goal = await createGoal(s.ctx, { name: 'Viagem', targetCents: 100_000, priority: 0 });
    await addGoalContribution(s.ctx, goal.id, { amountCents: 100_000, date: '2026-02-01' });

    const padrao = await listGoals(prisma, s.workspaceId, { includeCompleted: 'false' });
    const todas = await listGoals(prisma, s.workspaceId, { includeCompleted: 'true' });

    expect(padrao.goals).toEqual([]);
    expect(todas.goals).toHaveLength(1);
  });
});

describe('UC-104 — o previsto vinculado à meta', () => {
  it('confirmar cria a transação E o aporte, na mesma escrita', async () => {
    const s = await scenario();
    const goal = await createGoal(s.ctx, { name: 'Reserva', targetCents: 1_000_000, priority: 0 });
    const item = await previsto(s, { name: 'Guardar', goalId: goal.id, amountCents: 200_000 });

    await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-02-10',
      amountCents: 200_000,
    });

    const lidas = await listGoals(prisma, s.workspaceId, { includeCompleted: 'false' });
    expect(lidas.goals[0]!.accumulatedCents).toBe(200_000);

    const aporte = await prisma.goalContribution.findFirstOrThrow({ where: { goalId: goal.id } });
    expect(aporte.transactionId).not.toBeNull();
  });

  it('o aporte que vem do CRON também fecha a meta e publica o evento', async () => {
    const s = await scenario();
    const goal = await createGoal(s.ctx, { name: 'Reserva', targetCents: 100_000, priority: 0 });
    await previsto(s, {
      name: 'Guardar',
      goalId: goal.id,
      amountCents: 100_000,
      autoConfirm: true,
    });

    await autoConfirmDue(ctxFor(SYSTEM_ACTOR_ID, s.workspaceId), '2026-02-10');

    const fechada = await prisma.goal.findFirstOrThrow({ where: { id: goal.id } });
    expect(fechada.completedAt).not.toBeNull();

    const evento = await prisma.outbox.findFirst({
      where: { subject: `fina.ws.${s.workspaceId}.goal.completed` },
    });
    expect(evento).not.toBeNull();
    expect((evento!.payload as { data: { automatic: boolean } }).data.automatic).toBe(true);
  });
});

describe('UC-094 e UC-095 — os alertas do cron', () => {
  async function comBuraco(s: Scenario) {
    await previsto(s, { amountCents: 600_000 });
  }

  it('publica negative_balance quando um mês fecha negativo', async () => {
    const s = await scenario();
    await comBuraco(s);

    const r = await publishForecastAlerts(
      ctxFor(SYSTEM_ACTOR_ID, s.workspaceId),
      prisma,
      '2026-02',
    );

    expect(r.negativeBalance).toBe(true);
    const evento = await prisma.outbox.findFirstOrThrow({
      where: { subject: `fina.ws.${s.workspaceId}.forecast.negative_balance` },
    });
    expect((evento.payload as { data: { month: string } }).data.month).toBe('2026-03');
  });

  it('NÃO publica quando a previsão está no azul', async () => {
    const s = await scenario();
    await previsto(s, { amountCents: 10_000 });

    const r = await publishForecastAlerts(
      ctxFor(SYSTEM_ACTOR_ID, s.workspaceId),
      prisma,
      '2026-02',
    );

    expect(r.negativeBalance).toBe(false);
    expect(
      await prisma.outbox.count({ where: { subject: { contains: 'negative_balance' } } }),
    ).toBe(0);
  });

  it('rodar o cron duas vezes no mesmo mês publica UMA vez (UC-094)', async () => {
    const s = await scenario();
    await comBuraco(s);
    const ctx = ctxFor(SYSTEM_ACTOR_ID, s.workspaceId);

    const primeira = await publishForecastAlerts(ctx, prisma, '2026-02');
    const segunda = await publishForecastAlerts(ctx, prisma, '2026-02');

    expect(primeira.negativeBalance).toBe(true);
    expect(segunda.negativeBalance).toBe(false);
    expect(
      await prisma.outbox.count({
        where: { subject: `fina.ws.${s.workspaceId}.forecast.negative_balance` },
      }),
    ).toBe(1);
  });

  it('publica savings_at_risk quando a sobra não cobre o plano', async () => {
    const s = await scenario();
    await previsto(s, {
      name: 'Salário',
      type: 'INCOME',
      categoryId: s.incomeCategoryId,
      dayOfMonth: 5,
      startDate: '2026-02-05',
      amountCents: 100_000,
    });
    await upsertSavingsPlan(s.ctx, {
      mode: 'FIXED',
      amountCents: 500_000,
      startMonth: '2026-02',
      active: true,
    });

    const r = await publishForecastAlerts(
      ctxFor(SYSTEM_ACTOR_ID, s.workspaceId),
      prisma,
      '2026-02',
    );

    expect(r.savingsAtRisk).toBe(true);
    const evento = await prisma.outbox.findFirstOrThrow({
      where: { subject: `fina.ws.${s.workspaceId}.forecast.savings_at_risk` },
    });
    expect((evento.payload as { data: { shortfallCents: number } }).data.shortfallCents).toBe(
      400_000,
    );
  });

  it('o cron só visita quem tem previsto ativo ou meta aberta', async () => {
    const s = await scenario();

    expect(await workspacesWithForecast(prisma)).toEqual([]);

    await previsto(s, {});
    expect(await workspacesWithForecast(prisma)).toEqual([s.workspaceId]);
  });
});
