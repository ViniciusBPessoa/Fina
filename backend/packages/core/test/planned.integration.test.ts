/**
 * Testes de integração da etapa 4 — os critérios de aceite, executáveis.
 *
 * O que só um Postgres de verdade prova aqui: a unique parcial
 * `(plannedItemId, plannedDate)` que impede confirmar duas vezes, a transação
 * que grava transação, aporte, auditoria e DOIS eventos junto ou nada, e o
 * cron rodando duas vezes sem duplicar — que é o UC-086 inteiro.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { today } from '@fina/utils';
import {
  SYSTEM_ACTOR_ID,
  autoConfirmDue,
  categoryTree,
  confirmOccurrence,
  createAccount,
  createPlannedItem,
  createWorkspace,
  deletePlannedItem,
  deleteTransaction,
  listAccounts,
  listOccurrences,
  listPlannedItems,
  pausePlannedItem,
  plannedVsActual,
  publishReminders,
  registerUser,
  updatePlannedItem,
  upsertOverrides,
} from '../src';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

beforeEach(resetDatabase);
afterAll(closeDatabase);

/** Um workspace com conta e categorias, e um previsto mensal de R$ 1.000. */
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
    initialBalanceCents: 500_000,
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

/** Um previsto de despesa, mensal, com os campos que o teste não liga para. */
async function despesaMensal(s: Scenario, patch: Record<string, unknown> = {}) {
  return createPlannedItem(s.ctx, {
    name: 'Aluguel',
    type: 'EXPENSE',
    accountId: s.accountId,
    categoryId: s.expenseCategoryId,
    frequency: 'MONTHLY',
    interval: 1,
    dayOfMonth: 10,
    startDate: '2026-01-10',
    amountMode: 'FIXED',
    amountCents: 100_000,
    certainty: 'CONFIRMED',
    autoConfirm: false,
    ...patch,
  } as Parameters<typeof createPlannedItem>[1]);
}

describe('UC-074 a UC-077 — cadastrar previsto', () => {
  it('cria um item fixo mensal e ele aparece na lista', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    expect(item).toMatchObject({
      name: 'Aluguel',
      type: 'EXPENSE',
      amountMode: 'FIXED',
      amountCents: 100_000,
      active: true,
      realizedCount: 0,
      accountName: 'Conta corrente',
    });

    const { items } = await listPlannedItems(prisma, s.workspaceId);
    expect(items.map((i) => i.id)).toEqual([item.id]);
  });

  it('recusa categoria do tipo errado', async () => {
    const s = await scenario();
    await expect(despesaMensal(s, { categoryId: s.incomeCategoryId })).rejects.toThrow(
      /categoria de despesa/,
    );
  });

  it('recusa faixa invertida', async () => {
    const s = await scenario();
    await expect(
      despesaMensal(s, { amountMode: 'RANGE', minCents: 300_000, maxCents: 100_000 }),
    ).rejects.toThrow(/menor que o mínimo/);
  });

  /**
   * Era a pendência da etapa 3, e virou funcionalidade na 8: a assinatura
   * mensal que cai no cartão é um previsto como qualquer outro, e confirmá-la
   * resolve a fatura.
   */
  it('aceita previsto em conta de cartão e a confirmação cai na fatura', async () => {
    const s = await scenario();
    const { id: cardId } = await createAccount(s.ctx, {
      name: 'Cartão',
      type: 'CREDIT_CARD',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-01-01',
      currency: 'BRL',
      includeInTotal: true,
      creditCard: { closingDay: 5, dueDay: 12, limitCents: 500_000 },
    });

    const { id: itemId } = await despesaMensal(s, { accountId: cardId });
    const criada = await confirmOccurrence(s.ctx, {
      plannedItemId: itemId,
      date: '2026-03-10',
      amountCents: 120_000,
    });

    expect(criada.invoiceId).not.toBeNull();
  });

  it('meta inexistente é recusada — metas chegam na etapa 5', async () => {
    const s = await scenario();
    await expect(
      despesaMensal(s, { goalId: '019400e0-0000-7000-8000-000000000000' }),
    ).rejects.toThrow(/Meta/);
  });
});

describe('UC-081 — ver o que está por vir', () => {
  /** O critério de aceite da etapa: fevereiro recebe o 28 e março volta ao 31. */
  it('mensal dia 31 gera 28 de fevereiro e não pula o mês', async () => {
    const s = await scenario();
    await despesaMensal(s, { dayOfMonth: 31, startDate: '2026-01-31' });

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-04-30',
    });

    expect(occurrences.map((o) => o.date)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
  });

  it('ONCE gera uma ocorrência só, na data de início', async () => {
    const s = await scenario();
    await despesaMensal(s, { frequency: 'ONCE', startDate: '2026-03-07', interval: 4 });

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-12-31',
    });

    expect(occurrences.map((o) => o.date)).toEqual(['2026-03-07']);
  });

  it('os totais contam só o que ainda vai acontecer', async () => {
    const s = await scenario();
    await despesaMensal(s);
    await createPlannedItem(s.ctx, {
      name: 'Salário',
      type: 'INCOME',
      accountId: s.accountId,
      categoryId: s.incomeCategoryId,
      frequency: 'MONTHLY',
      interval: 1,
      dayOfMonth: 5,
      startDate: '2026-01-05',
      amountMode: 'FIXED',
      amountCents: 500_000,
      certainty: 'CONFIRMED',
      autoConfirm: false,
    } as Parameters<typeof createPlannedItem>[1]);

    const { totals } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-01-31',
    });

    expect(totals).toMatchObject({
      plannedIncomeCents: 500_000,
      plannedExpenseCents: 100_000,
      pendingCount: 2,
      realizedCount: 0,
      skippedCount: 0,
    });
  });

  /** UC-079: pausado sai da previsão, mas continua na lista de itens. */
  it('item pausado não gera ocorrência', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);
    await pausePlannedItem(s.ctx, item.id, false);

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-12-31',
    });
    expect(occurrences).toEqual([]);

    const ativos = await listPlannedItems(prisma, s.workspaceId);
    expect(ativos.items).toEqual([]);

    const todos = await listPlannedItems(prisma, s.workspaceId, { includeInactive: true });
    expect(todos.items.map((i) => i.active)).toEqual([false]);
  });

  it('um espaço não vê o previsto do outro', async () => {
    const s = await scenario();
    await despesaMensal(s);

    const { id: outro } = await createWorkspace(ctxFor(s.userId), s.userId, {
      name: 'Outro',
      currency: 'BRL',
    });

    const { occurrences } = await listOccurrences(prisma, outro, {
      from: '2026-01-01',
      to: '2026-12-31',
    });
    expect(occurrences).toEqual([]);
  });
});

describe('UC-082 — confirmar que aconteceu', () => {
  it('vira transação com o valor real e a data original em plannedDate', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    const tx = await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-01-10',
      amountCents: 112_300,
    });

    expect(tx).toMatchObject({
      amountCents: 112_300,
      description: 'Aluguel',
      type: 'EXPENSE',
      status: 'CLEARED',
      date: '2026-01-10',
      plannedItemId: item.id,
      plannedDate: '2026-01-10',
    });

    // Saiu do saldo como qualquer despesa.
    const { accounts } = await listAccounts(prisma, s.workspaceId);
    expect(accounts[0]!.balanceCents).toBe(500_000 - 112_300);
  });

  it('a ocorrência confirmada passa a vir como REALIZED, com a transação', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);
    const tx = await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-01-10',
      amountCents: 90_000,
    });

    const { occurrences, totals } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-01-31',
    });

    expect(occurrences[0]).toMatchObject({
      status: 'REALIZED',
      transactionId: tx.id,
      realizedAmountCents: 90_000,
      amountCents: 100_000, // o previsto continua sendo o previsto
    });
    expect(totals.realizedCount).toBe(1);
    expect(totals.pendingCount).toBe(0);
  });

  /** O critério de aceite: 409 pelo unique parcial. */
  it('confirmar a mesma ocorrência duas vezes responde 409', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-01-10',
      amountCents: 100_000,
    });

    await expect(
      confirmOccurrence(s.ctx, {
        plannedItemId: item.id,
        date: '2026-01-10',
        amountCents: 100_000,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'OCCURRENCE_ALREADY_CONFIRMED' });

    expect(await prisma.transaction.count()).toBe(1);
  });

  /** Desfazer a confirmação (UC-051) libera a ocorrência de novo. */
  it('apagar a transação devolve a ocorrência a pendente e deixa reconfirmar', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    const tx = await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-01-10',
      amountCents: 100_000,
    });
    await deleteTransaction(s.ctx, tx.id);

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-01-31',
    });
    expect(occurrences[0]).toMatchObject({ status: 'PENDING', transactionId: null });

    // A unique parcial ignora o apagado, então confirmar de novo funciona.
    await expect(
      confirmOccurrence(s.ctx, {
        plannedItemId: item.id,
        date: '2026-01-10',
        amountCents: 95_000,
      }),
    ).resolves.toMatchObject({ amountCents: 95_000 });
  });

  it('data que não é ocorrência do item é recusada', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    await expect(
      confirmOccurrence(s.ctx, {
        plannedItemId: item.id,
        date: '2026-01-11',
        amountCents: 100_000,
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('item pausado não confirma', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);
    await pausePlannedItem(s.ctx, item.id, false);

    await expect(
      confirmOccurrence(s.ctx, {
        plannedItemId: item.id,
        date: '2026-01-10',
        amountCents: 100_000,
      }),
    ).rejects.toMatchObject({ code: 'PLANNED_ITEM_PAUSED' });
  });

  /**
   * §9.3: a transação, a auditoria e os DOIS eventos entram juntos. O segundo
   * evento existe porque quem escuta transação (orçamento, dashboard) e quem
   * escuta confirmação (notificação, previsão) querem coisas diferentes.
   */
  it('grava auditoria e os dois eventos na mesma transação', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-01-10',
      amountCents: 123_400,
    });

    const auditoria = await prisma.auditLog.findMany({ where: { entity: 'Transaction' } });
    expect(auditoria).toHaveLength(1);

    const eventos = await prisma.outbox.findMany({ orderBy: { createdAt: 'asc' } });
    const assuntos = eventos.map((e) => e.subject.split('.').slice(-2).join('.'));
    expect(assuntos).toContain('transaction.created');
    expect(assuntos).toContain('planned.occurrence_confirmed');

    const confirmado = eventos.find((e) => e.subject.includes('occurrence_confirmed'));
    const payload = confirmado?.payload as { data: Record<string, unknown> };
    expect(payload.data).toMatchObject({
      occurrenceDate: '2026-01-10',
      amountCents: 123_400,
      plannedAmountCents: 100_000,
      automatic: false,
    });
  });
});

describe('UC-083 · UC-084 · UC-085 — ajustar, adiar, não vai acontecer', () => {
  it('ajuste muda o valor de um mês só', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    await upsertOverrides(s.ctx, item.id, {
      entries: [{ occurrenceDate: '2026-02-10', status: 'ADJUSTED', amountCents: 137_500 }],
    });

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-03-31',
    });

    expect(occurrences.map((o) => [o.date, o.amountCents, o.adjusted])).toEqual([
      ['2026-01-10', 100_000, false],
      ['2026-02-10', 137_500, true],
      ['2026-03-10', 100_000, false],
    ]);
  });

  it('esvaziar a célula apaga a exceção e devolve o valor do item', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    await upsertOverrides(s.ctx, item.id, {
      entries: [{ occurrenceDate: '2026-02-10', status: 'ADJUSTED', amountCents: 137_500 }],
    });
    const limpou = await upsertOverrides(s.ctx, item.id, {
      entries: [{ occurrenceDate: '2026-02-10', status: 'ADJUSTED', amountCents: null }],
    });

    expect(limpou).toEqual({ saved: 0, cleared: 1 });
    expect(await prisma.plannedOverride.count()).toBe(0);
  });

  /** O critério de aceite do UC-084: a identidade não muda com o adiamento. */
  it('adiada aparece na data nova e mantém plannedDate na original', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    await upsertOverrides(s.ctx, item.id, {
      entries: [{ occurrenceDate: '2026-01-10', status: 'POSTPONED', newDate: '2026-01-25' }],
    });

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-01-31',
    });
    expect(occurrences[0]).toMatchObject({
      occurrenceDate: '2026-01-10',
      date: '2026-01-25',
      postponed: true,
    });

    // Confirmar usa a data ORIGINAL como chave; a transação cai na data nova.
    const tx = await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-01-10',
      amountCents: 100_000,
    });
    expect(tx).toMatchObject({ date: '2026-01-25', plannedDate: '2026-01-10' });

    // E continua idempotente: a segunda tentativa bate na mesma chave.
    await expect(
      confirmOccurrence(s.ctx, {
        plannedItemId: item.id,
        date: '2026-01-10',
        amountCents: 100_000,
      }),
    ).rejects.toMatchObject({ code: 'OCCURRENCE_ALREADY_CONFIRMED' });
  });

  it('adiar para o mês seguinte move a ocorrência de mês', async () => {
    const s = await scenario();
    const item = await despesaMensal(s, { dayOfMonth: 31, startDate: '2026-01-31' });

    await upsertOverrides(s.ctx, item.id, {
      entries: [{ occurrenceDate: '2026-01-31', status: 'POSTPONED', newDate: '2026-02-03' }],
    });

    const janeiro = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-01-31',
    });
    expect(janeiro.occurrences).toEqual([]);

    const fevereiro = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(fevereiro.occurrences.map((o) => o.date)).toEqual(['2026-02-03', '2026-02-28']);
  });

  /** UC-085: some da previsão e some dos totais, mas continua listada. */
  it('SKIPPED sai dos totais e não pode ser confirmada', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    await upsertOverrides(s.ctx, item.id, {
      entries: [{ occurrenceDate: '2026-01-10', status: 'SKIPPED', note: 'férias' }],
    });

    const { occurrences, totals } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-01-31',
    });

    expect(occurrences[0]).toMatchObject({ status: 'SKIPPED', note: 'férias' });
    expect(totals).toMatchObject({
      plannedExpenseCents: 0,
      pendingCount: 0,
      skippedCount: 1,
    });

    await expect(
      confirmOccurrence(s.ctx, {
        plannedItemId: item.id,
        date: '2026-01-10',
        amountCents: 100_000,
      }),
    ).rejects.toMatchObject({ code: 'OCCURRENCE_SKIPPED' });
  });

  it('exceção numa data que não é ocorrência é recusada', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    await expect(
      upsertOverrides(s.ctx, item.id, {
        entries: [{ occurrenceDate: '2026-01-11', status: 'ADJUSTED', amountCents: 1_000 }],
      }),
    ).rejects.toMatchObject({ code: 'NOT_AN_OCCURRENCE' });
  });

  it('não deixa mexer no previsto de uma ocorrência já confirmada', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);
    await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-01-10',
      amountCents: 100_000,
    });

    await expect(
      upsertOverrides(s.ctx, item.id, {
        entries: [{ occurrenceDate: '2026-01-10', status: 'ADJUSTED', amountCents: 1_000 }],
      }),
    ).rejects.toMatchObject({ code: 'OCCURRENCE_ALREADY_REALIZED' });
  });

  it('a grade salva uma linha inteira de uma vez', async () => {
    const s = await scenario();
    const item = await despesaMensal(s, { amountMode: 'VARIABLE', amountCents: 20_000 });

    const resultado = await upsertOverrides(s.ctx, item.id, {
      entries: [
        { occurrenceDate: '2026-01-10', status: 'ADJUSTED', amountCents: 18_700 },
        { occurrenceDate: '2026-02-10', status: 'ADJUSTED', amountCents: 21_300 },
        { occurrenceDate: '2026-03-10', status: 'ADJUSTED', amountCents: 19_900 },
      ],
    });

    expect(resultado).toEqual({ saved: 3, cleared: 0 });

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-03-31',
    });
    expect(occurrences.map((o) => o.amountCents)).toEqual([18_700, 21_300, 19_900]);
  });
});

describe('UC-075 — item que varia', () => {
  it('sem histórico usa o valor padrão', async () => {
    const s = await scenario();
    await despesaMensal(s, {
      amountMode: 'VARIABLE',
      amountCents: 20_000,
      estimateFromLastN: 3,
    });

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-01-31',
    });
    expect(occurrences[0]).toMatchObject({ amountCents: 20_000, estimated: true });
  });

  it('com histórico usa a média das últimas N realizações', async () => {
    const s = await scenario();
    const item = await despesaMensal(s, {
      amountMode: 'VARIABLE',
      amountCents: 20_000,
      estimateFromLastN: 3,
    });

    // Três realizações: 30, 24 e 18 reais → média 24.
    for (const [date, cents] of [
      ['2026-01-10', 30_000],
      ['2026-02-10', 24_000],
      ['2026-03-10', 18_000],
    ] as const) {
      await confirmOccurrence(s.ctx, {
        plannedItemId: item.id,
        date,
        amountCents: cents,
      });
    }

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-04-01',
      to: '2026-04-30',
    });
    expect(occurrences[0]).toMatchObject({ amountCents: 24_000, estimated: true });
  });

  /**
   * O caso que separa os dois modos: três meses iguais e um fora do normal. Com
   * valores simétricos a média e a mediana coincidem, e o teste não veria se a
   * escolha da pessoa fosse ignorada.
   */
  it.each([
    ['MEDIAN', 80_000],
    ['MEAN', 135_000],
  ] as const)('respeita o modo escolhido: %s', async (estimateMode, esperado) => {
    const s = await scenario();
    const item = await despesaMensal(s, {
      amountMode: 'VARIABLE',
      amountCents: 20_000,
      estimateFromLastN: 4,
      estimateMode,
    });
    for (const [date, amountCents] of [
      ['2026-01-10', 80_000],
      ['2026-02-10', 300_000],
      ['2026-03-10', 80_000],
      ['2026-04-10', 80_000],
    ] as const) {
      await confirmOccurrence(s.ctx, { plannedItemId: item.id, date, amountCents });
    }

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-05-01',
      to: '2026-05-31',
    });
    expect(occurrences[0]).toMatchObject({ amountCents: esperado, estimated: true });
  });

  it('valor digitado no mês vence a estimativa', async () => {
    const s = await scenario();
    const item = await despesaMensal(s, {
      amountMode: 'VARIABLE',
      amountCents: 20_000,
      estimateFromLastN: 3,
    });

    await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-01-10',
      amountCents: 90_000,
    });
    await upsertOverrides(s.ctx, item.id, {
      entries: [{ occurrenceDate: '2026-02-10', status: 'ADJUSTED', amountCents: 31_990 }],
    });

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(occurrences[0]).toMatchObject({
      amountCents: 31_990,
      adjusted: true,
      estimated: false,
    });
  });
});

describe('UC-086 — confirmar sozinho o que é automático', () => {
  /** O critério de aceite: rodar duas vezes no mesmo dia não duplica. */
  it('o cron confirma o que venceu e a segunda execução não cria nada', async () => {
    const s = await scenario();
    await despesaMensal(s, {
      autoConfirm: true,
      startDate: '2026-01-10',
      dayOfMonth: 10,
    });

    // Janeiro, fevereiro e março, todos dentro da janela de recuperação.
    const primeira = await autoConfirmDue(s.ctx, '2026-03-10');
    expect(primeira).toEqual({ confirmed: 3, alreadyDone: 0, failed: 0 });
    expect(await prisma.transaction.count()).toBe(3);

    // A segunda execução não CONFIRMA nem TENTA: a expansão já devolve as três
    // como realizadas, então o cron as ignora antes de escrever. São duas
    // camadas de proteção, e esta é a de cima. A de baixo — o unique parcial —
    // é o que resolve a corrida de duas réplicas no mesmo instante, e está
    // provada no teste do 409 mais acima.
    const segunda = await autoConfirmDue(s.ctx, '2026-03-10');
    expect(segunda).toEqual({ confirmed: 0, alreadyDone: 0, failed: 0 });
    expect(await prisma.transaction.count()).toBe(3);
  });

  /**
   * O critério de aceite pede "duas réplicas", e é outra coisa: aqui as duas
   * execuções acontecem AO MESMO TEMPO, então nenhuma delas vê a transação da
   * outra na expansão. Só o unique parcial impede a duplicata — a camada de
   * cima não ajuda, e é exatamente essa a situação que ela não cobre.
   */
  it('duas réplicas confirmando ao mesmo tempo não duplicam transação', async () => {
    const s = await scenario();
    await despesaMensal(s, {
      autoConfirm: true,
      frequency: 'ONCE',
      startDate: '2026-02-10',
    });

    const [a, b] = await Promise.all([
      autoConfirmDue(ctxFor(SYSTEM_ACTOR_ID, s.workspaceId), '2026-02-10'),
      autoConfirmDue(ctxFor(SYSTEM_ACTOR_ID, s.workspaceId), '2026-02-10'),
    ]);

    // Uma confirma, a outra bate no unique. Qual é qual não importa.
    expect(a!.confirmed + b!.confirmed).toBe(1);
    expect(a!.failed + b!.failed).toBe(0);
    expect(await prisma.transaction.count({ where: { deletedAt: null } })).toBe(1);
  });

  /**
   * A janela de recuperação de 60 dias, fixada aqui porque é uma DECISÃO, não
   * um detalhe: sem ela, cadastrar hoje um item com `autoConfirm` e início há
   * dois anos criaria 24 transações na primeira execução do cron.
   */
  it('não volta indefinidamente no tempo: a janela de recuperação é de 60 dias', async () => {
    const s = await scenario();
    await despesaMensal(s, { autoConfirm: true, startDate: '2026-01-10', dayOfMonth: 10 });

    // De 15/03 para trás, 60 dias alcançam 14/01 — a ocorrência de 10/01 fica
    // fora e espera confirmação manual.
    const resultado = await autoConfirmDue(s.ctx, '2026-03-15');
    expect(resultado.confirmed).toBe(2);

    const datas = (await prisma.transaction.findMany({ orderBy: { plannedDate: 'asc' } })).map(
      (t) => t.plannedDate?.toISOString().slice(0, 10),
    );
    expect(datas).toEqual(['2026-02-10', '2026-03-10']);
  });

  it('não confirma o que ainda não chegou', async () => {
    const s = await scenario();
    await despesaMensal(s, { autoConfirm: true, startDate: '2026-01-10' });

    const resultado = await autoConfirmDue(s.ctx, '2026-01-09');
    expect(resultado.confirmed).toBe(0);
  });

  it('não toca no que não é automático', async () => {
    const s = await scenario();
    await despesaMensal(s, { autoConfirm: false });

    const resultado = await autoConfirmDue(s.ctx, '2026-03-15');
    expect(resultado.confirmed).toBe(0);
    expect(await prisma.transaction.count()).toBe(0);
  });

  it('respeita o "não vai acontecer" e o valor ajustado', async () => {
    const s = await scenario();
    const item = await despesaMensal(s, { autoConfirm: true, startDate: '2026-01-10' });

    await upsertOverrides(s.ctx, item.id, {
      entries: [
        { occurrenceDate: '2026-01-10', status: 'SKIPPED' },
        { occurrenceDate: '2026-02-10', status: 'ADJUSTED', amountCents: 111_000 },
      ],
    });

    // Com o contexto do SISTEMA, que é como o worker chama (UC-086).
    const resultado = await autoConfirmDue(ctxFor(SYSTEM_ACTOR_ID, s.workspaceId), '2026-02-28');
    expect(resultado.confirmed).toBe(1);

    const tx = await prisma.transaction.findFirstOrThrow();
    expect(tx.amountCents).toBe(111_000);
    // A auditoria precisa dizer que foi o cron, não a pessoa que criou a regra.
    expect(tx.createdById).toBe(SYSTEM_ACTOR_ID);
  });

  it('o evento da confirmação automática se declara automático', async () => {
    const s = await scenario();
    await despesaMensal(s, { autoConfirm: true, startDate: '2026-01-10', endDate: '2026-01-10' });

    await autoConfirmDue(s.ctx, '2026-01-10');

    const evento = await prisma.outbox.findFirstOrThrow({
      where: { subject: { contains: 'occurrence_confirmed' } },
    });
    const payload = evento.payload as { data: { automatic: boolean } };
    expect(payload.data.automatic).toBe(true);
  });
});

describe('UC-087 — lembretes', () => {
  it('publica o que vence hoje e o que está atrasado', async () => {
    const s = await scenario();
    const hoje = today();
    await despesaMensal(s, { frequency: 'ONCE', startDate: hoje });

    const resultado = await publishReminders(s.ctx, hoje);
    expect(resultado).toEqual({ due: 1, overdue: 0 });

    const assuntos = (await prisma.outbox.findMany()).map((e) => e.subject);
    expect(assuntos.some((a) => a.includes('occurrence_due'))).toBe(true);
    expect(assuntos.some((a) => a.includes('occurrence_overdue'))).toBe(false);
  });

  it('um evento por workspace, com a lista — não um por ocorrência', async () => {
    const s = await scenario();
    await despesaMensal(s, { startDate: '2026-01-10', dayOfMonth: 10 });

    // Três ocorrências atrasadas dentro da janela de 30 dias.
    const resultado = await publishReminders(s.ctx, '2026-03-20');
    expect(resultado.overdue).toBeGreaterThan(0);

    const atrasados = await prisma.outbox.findMany({
      where: { subject: { contains: 'occurrence_overdue' } },
    });
    expect(atrasados).toHaveLength(1);
  });

  it('não publica nada quando não há o que lembrar', async () => {
    const s = await scenario();
    await despesaMensal(s, { startDate: '2027-01-10' });

    expect(await publishReminders(s.ctx, '2026-06-01')).toEqual({ due: 0, overdue: 0 });

    // O outbox nao esta vazio: o registro do usuario e a criacao do previsto
    // publicaram os deles. O que nao pode existir e evento de lembrete.
    const lembretes = await prisma.outbox.count({
      where: { subject: { contains: 'occurrence_' } },
    });
    expect(lembretes).toBe(0);
  });

  it('confirmada não gera lembrete de atraso', async () => {
    const s = await scenario();
    const item = await despesaMensal(s, { frequency: 'ONCE', startDate: '2026-03-01' });
    await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-03-01',
      amountCents: 100_000,
    });

    expect(await publishReminders(s.ctx, '2026-03-10')).toEqual({ due: 0, overdue: 0 });
  });
});

describe('UC-088 — previsto × realizado', () => {
  it('separa realizado, pendente e não ocorrido, com a diferença', async () => {
    const s = await scenario();

    const aluguel = await despesaMensal(s, { dayOfMonth: 10, startDate: '2026-01-10' });
    await despesaMensal(s, {
      name: 'Luz',
      dayOfMonth: 20,
      startDate: '2026-01-20',
      amountCents: 30_000,
    });
    const freela = await despesaMensal(s, {
      name: 'Freela',
      dayOfMonth: 25,
      startDate: '2026-01-25',
      amountCents: 80_000,
    });

    // O aluguel veio mais caro que o previsto.
    await confirmOccurrence(s.ctx, {
      plannedItemId: aluguel.id,
      date: '2026-01-10',
      amountCents: 112_000,
    });
    // O freela não veio.
    await upsertOverrides(s.ctx, freela.id, {
      entries: [{ occurrenceDate: '2026-01-25', status: 'SKIPPED' }],
    });
    // A luz segue pendente.

    const relatorio = await plannedVsActual(s.ctx, '2026-01');

    expect(relatorio).toMatchObject({ month: '2026-01', from: '2026-01-01', to: '2026-01-31' });

    const porItem = new Map(relatorio.rows.map((r) => [r.itemName, r]));

    expect(porItem.get('Aluguel')).toMatchObject({
      plannedCents: 100_000,
      realizedPlannedCents: 100_000,
      actualCents: 112_000,
      differenceCents: 12_000,
      realized: 1,
      pending: 0,
      skipped: 0,
    });

    expect(porItem.get('Luz')).toMatchObject({
      plannedCents: 30_000,
      actualCents: 0,
      pendingCents: 30_000,
      pending: 1,
    });

    expect(porItem.get('Freela')).toMatchObject({
      plannedCents: 80_000,
      skippedCents: 80_000,
      skipped: 1,
      pendingCents: 0,
    });

    expect(relatorio.totals).toMatchObject({
      plannedExpenseCents: 210_000,
      actualExpenseCents: 112_000,
      pendingExpenseCents: 30_000,
    });
  });

  it('as somas de cada linha fecham entre si', async () => {
    const s = await scenario();
    const item = await despesaMensal(s, { dayOfMonth: 10, startDate: '2026-01-10' });
    await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-01-10',
      amountCents: 90_000,
    });

    const { rows } = await plannedVsActual(s.ctx, '2026-01');
    const linha = rows[0]!;

    expect(linha.plannedCents).toBe(
      linha.realizedPlannedCents + linha.pendingCents + linha.skippedCents,
    );
    expect(linha.differenceCents).toBe(linha.actualCents - linha.realizedPlannedCents);
  });

  it('mês sem nada previsto devolve relatório vazio, não erro', async () => {
    const s = await scenario();
    const relatorio = await plannedVsActual(s.ctx, '2026-05');
    expect(relatorio.rows).toEqual([]);
    expect(relatorio.totals.plannedExpenseCents).toBe(0);
  });
});

describe('UC-079 · UC-080 — editar, pausar e apagar', () => {
  it('editar o valor muda as ocorrências futuras, não as confirmadas', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-01-10',
      amountCents: 100_000,
    });
    await updatePlannedItem(s.ctx, item.id, { amountCents: 150_000 });

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-02-28',
    });

    expect(occurrences.map((o) => [o.status, o.realizedAmountCents, o.amountCents])).toEqual([
      ['REALIZED', 100_000, 150_000],
      ['PENDING', null, 150_000],
    ]);
  });

  it('um PATCH de um campo só não deixa o item numa forma inválida', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    // FIXED exige valor: apagar o valor sozinho tem que ser recusado.
    await expect(updatePlannedItem(s.ctx, item.id, { amountCents: null })).rejects.toThrow(
      /precisa do valor/,
    );
  });

  it('trocar para semanal exige o dia da semana', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);

    await expect(updatePlannedItem(s.ctx, item.id, { frequency: 'WEEKLY' })).rejects.toThrow(
      /dia da semana/,
    );

    await expect(
      updatePlannedItem(s.ctx, item.id, { frequency: 'WEEKLY', dayOfWeek: 1 }),
    ).resolves.toMatchObject({ frequency: 'WEEKLY', dayOfWeek: 1 });
  });

  it('apagar esconde o previsto e mantém as transações que ele gerou', async () => {
    const s = await scenario();
    const item = await despesaMensal(s);
    await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-01-10',
      amountCents: 100_000,
    });

    await deletePlannedItem(s.ctx, item.id);

    expect((await listPlannedItems(prisma, s.workspaceId)).items).toEqual([]);
    expect(await prisma.transaction.count({ where: { deletedAt: null } })).toBe(1);

    const { occurrences } = await listOccurrences(prisma, s.workspaceId, {
      from: '2026-01-01',
      to: '2026-12-31',
    });
    expect(occurrences).toEqual([]);
  });
});

describe('UC-104 — aporte automático na meta', () => {
  it('confirmar um previsto com meta cria o aporte na mesma transação', async () => {
    const s = await scenario();

    // A etapa 5 traz o CRUD de metas; aqui a meta é criada direto para provar
    // que o caminho da confirmação já a atende.
    const goalId = '019400e0-0000-7000-8000-00000000abcd';
    await prisma.goal.create({
      data: {
        id: goalId,
        workspaceId: s.workspaceId,
        name: 'Viagem',
        targetCents: 1_000_000,
        createdById: s.userId,
      },
    });

    const item = await despesaMensal(s, { goalId });
    const tx = await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: '2026-01-10',
      amountCents: 100_000,
    });

    const aportes = await prisma.goalContribution.findMany({ where: { goalId } });
    expect(aportes).toHaveLength(1);
    expect(aportes[0]).toMatchObject({ amountCents: 100_000, transactionId: tx.id });
  });
});
