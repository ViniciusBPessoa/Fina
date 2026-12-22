/**
 * UC-142 — "já lancei": vincular um lançamento a uma ocorrência, e desfazer.
 *
 * O que só o banco prova: que nenhum lançamento é criado, que a unique parcial
 * segura os dois lados da corrida e que o "livre até o fim do mês" deixa de
 * descontar o mesmo aluguel duas vezes.
 *
 * "Hoje" é 20/03/2026, e o aluguel vence todo dia 10.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { CreatePlannedItemInput } from '@fina/contracts';
import {
  addGoalContribution,
  categoryTree,
  confirmOccurrence,
  createAccount,
  createGoal,
  createPlannedItem,
  createTransaction,
  createWorkspace,
  deleteTransaction,
  freeUntilMonthEnd,
  linkOccurrence,
  listOccurrences,
  listTransactions,
  pausePlannedItem,
  registerUser,
  unlinkOccurrence,
  upsertOverrides,
} from '../src';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

beforeEach(resetDatabase);
afterAll(closeDatabase);

const HOJE = '2026-03-20';
const VENCIMENTO = '2026-03-10';
const SALDO = 1_000_000;

async function scenario(email = 'dona@exemplo.com') {
  const { userId } = await registerUser(
    anonCtx,
    { name: 'Dona da casa', email, password: 'senha-de-teste-123' },
    { allowRegistration: true },
  );
  const { id: workspaceId } = await createWorkspace(ctxFor(userId), userId, {
    name: 'Casa',
    currency: 'BRL',
  });
  const ctx = ctxFor(userId, workspaceId);

  const conta = async (name: string, type: 'CHECKING' | 'SAVINGS', cents: number) =>
    (
      await createAccount(ctx, {
        name,
        type,
        initialBalanceCents: cents,
        initialBalanceDate: '2026-01-01',
        currency: 'BRL',
        includeInTotal: true,
      })
    ).id;
  const corrente = await conta('Conta corrente', 'CHECKING', SALDO);
  const poupanca = await conta('Poupança', 'SAVINGS', 0);

  const tree = await categoryTree(prisma, workspaceId);
  const despesa = tree.expense.find((c) => !c.isSystem)!.id;
  const receita = tree.income.find((c) => !c.isSystem)!.id;

  const prever = (over: Partial<CreatePlannedItemInput> = {}) =>
    createPlannedItem(ctx, {
      name: 'Aluguel',
      type: 'EXPENSE',
      accountId: corrente,
      categoryId: over.type === 'INCOME' ? receita : despesa,
      frequency: 'MONTHLY',
      interval: 1,
      dayOfMonth: 10,
      startDate: VENCIMENTO,
      amountMode: 'FIXED',
      amountCents: 200_000,
      estimateMode: 'MEDIAN',
      certainty: 'CONFIRMED',
      autoConfirm: false,
      ...over,
    } as CreatePlannedItemInput);

  const lancar = (over: Record<string, unknown> = {}) =>
    createTransaction(ctx, {
      type: 'EXPENSE',
      date: '2026-03-12',
      amountCents: 201_500,
      description: 'Pix imobiliária',
      accountId: corrente,
      categoryId: despesa,
      tagIds: [],
      status: 'CLEARED',
      ...over,
    } as Parameters<typeof createTransaction>[1]);

  const livre = async () => (await freeUntilMonthEnd(prisma, workspaceId, userId, HOJE)).freeCents;

  const ocorrencia = async (plannedItemId: string) =>
    (
      await listOccurrences(prisma, workspaceId, {
        from: '2026-03-01',
        to: '2026-03-31',
        plannedItemId,
      })
    ).occurrences[0]!;

  const quantos = async () =>
    (await listTransactions(prisma, workspaceId, { page: 1, pageSize: 50, sort: 'date:desc' })).meta
      .total;

  return {
    ctx,
    userId,
    workspaceId,
    corrente,
    poupanca,
    receita,
    prever,
    lancar,
    livre,
    ocorrencia,
    quantos,
  };
}

const codigo = (code: string) => expect.objectContaining({ code });

describe('UC-142 — vincular', () => {
  it('grava a data original no lançamento que já existe, sem criar outro', async () => {
    const s = await scenario();
    const item = await s.prever();
    const tx = await s.lancar();

    const linked = await linkOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: VENCIMENTO,
      transactionId: tx.id,
    });

    expect(linked).toEqual({
      ...tx,
      plannedItemId: item.id,
      plannedDate: VENCIMENTO,
      updatedAt: expect.any(String),
    });
    expect(await s.quantos()).toBe(1);
    expect(await s.ocorrencia(item.id)).toMatchObject({
      status: 'REALIZED',
      transactionId: tx.id,
      realizedAmountCents: 201_500,
    });
  });

  it('o livre para de descontar duas vezes, e desfazer traz o desconto de volta', async () => {
    const s = await scenario();
    const item = await s.prever();
    const tx = await s.lancar();
    // O defeito: o aluguel já saiu do saldo e ainda é cobrado como atrasado.
    expect(await s.livre()).toBe(SALDO - 201_500 - 200_000);

    await linkOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: VENCIMENTO,
      transactionId: tx.id,
    });
    expect(await s.livre()).toBe(SALDO - 201_500);

    await unlinkOccurrence(s.ctx, tx.id);
    expect(await s.livre()).toBe(SALDO - 201_500 - 200_000);
  });

  it('lançamento pendente também: a saída conta uma vez, como pendente', async () => {
    const s = await scenario();
    const item = await s.prever();
    const tx = await s.lancar({ status: 'PENDING' });

    await linkOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: VENCIMENTO,
      transactionId: tx.id,
    });
    expect(await s.livre()).toBe(SALDO - 201_500);
  });

  it('ocorrência adiada: a identidade continua sendo a data original', async () => {
    const s = await scenario();
    const item = await s.prever();
    await upsertOverrides(s.ctx, item.id, {
      entries: [{ occurrenceDate: VENCIMENTO, status: 'POSTPONED', newDate: '2026-03-18' }],
    });
    const tx = await s.lancar({ date: '2026-03-18' });

    await expect(
      linkOccurrence(s.ctx, {
        plannedItemId: item.id,
        date: '2026-03-18',
        transactionId: tx.id,
      }),
    ).rejects.toThrow(/Ocorrência/);

    const linked = await linkOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: VENCIMENTO,
      transactionId: tx.id,
    });
    expect(linked.plannedDate).toBe(VENCIMENTO);
    expect(linked.date).toBe('2026-03-18');
  });

  it('entrada prevista se vincula a uma receita', async () => {
    const s = await scenario();
    const item = await s.prever({ name: 'Salário', type: 'INCOME', amountCents: 780_000 });
    const tx = await s.lancar({ type: 'INCOME', categoryId: s.receita, amountCents: 780_000 });

    await linkOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: VENCIMENTO,
      transactionId: tx.id,
    });
    expect((await s.ocorrencia(item.id)).status).toBe('REALIZED');
  });

  it('grava auditoria e os dois eventos, e não se declara automático', async () => {
    const s = await scenario();
    const item = await s.prever();
    const tx = await s.lancar();
    await prisma.outbox.deleteMany();

    await linkOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: VENCIMENTO,
      transactionId: tx.id,
    });

    const eventos = await prisma.outbox.findMany();
    expect(eventos.map((e) => e.subject.split('.').slice(-2).join('.')).sort()).toEqual([
      'planned.occurrence_confirmed',
      'transaction.updated',
    ]);
    const confirmado = eventos.find((e) => e.subject.includes('occurrence_confirmed'))!;
    expect(JSON.stringify(confirmado.payload)).toContain('"automatic":false');

    const log = await prisma.auditLog.findFirst({
      where: { entity: 'Transaction', entityId: tx.id, action: 'UPDATE' },
    });
    expect(log?.after).toMatchObject({ plannedItemId: item.id, plannedDate: VENCIMENTO });
  });
});

describe('UC-142 — o que é recusado', () => {
  it('tipo diferente: receita e transferência não são o aluguel', async () => {
    const s = await scenario();
    const item = await s.prever();
    const entrou = await s.lancar({ type: 'INCOME', categoryId: s.receita });
    const moveu = await s.lancar({
      type: 'TRANSFER',
      categoryId: undefined,
      toAccountId: s.poupanca,
    });

    for (const transactionId of [entrou.id, moveu.id]) {
      await expect(
        linkOccurrence(s.ctx, { plannedItemId: item.id, date: VENCIMENTO, transactionId }),
      ).rejects.toEqual(codigo('TRANSACTION_TYPE_MISMATCH'));
    }
    expect((await s.ocorrencia(item.id)).status).toBe('PENDING');
  });

  it('lançamento que já tem vínculo, seja por vincular ou por confirmar', async () => {
    const s = await scenario();
    const aluguel = await s.prever();
    const condominio = await s.prever({ name: 'Condomínio' });
    const confirmado = await confirmOccurrence(s.ctx, {
      plannedItemId: aluguel.id,
      date: VENCIMENTO,
      amountCents: 200_000,
    });

    await expect(
      linkOccurrence(s.ctx, {
        plannedItemId: condominio.id,
        date: VENCIMENTO,
        transactionId: confirmado.id,
      }),
    ).rejects.toEqual(codigo('TRANSACTION_ALREADY_LINKED'));
  });

  it('ocorrência já realizada', async () => {
    const s = await scenario();
    const item = await s.prever();
    await confirmOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: VENCIMENTO,
      amountCents: 200_000,
    });
    const tx = await s.lancar();

    await expect(
      linkOccurrence(s.ctx, {
        plannedItemId: item.id,
        date: VENCIMENTO,
        transactionId: tx.id,
      }),
    ).rejects.toEqual(codigo('OCCURRENCE_ALREADY_CONFIRMED'));
    const intacto = await prisma.transaction.findUniqueOrThrow({ where: { id: tx.id } });
    expect(intacto.plannedItemId).toBeNull();
  });

  it('ocorrência marcada como "não vai acontecer"', async () => {
    const s = await scenario();
    const item = await s.prever();
    await upsertOverrides(s.ctx, item.id, {
      entries: [{ occurrenceDate: VENCIMENTO, status: 'SKIPPED' }],
    });
    const tx = await s.lancar();

    await expect(
      linkOccurrence(s.ctx, {
        plannedItemId: item.id,
        date: VENCIMENTO,
        transactionId: tx.id,
      }),
    ).rejects.toEqual(codigo('OCCURRENCE_SKIPPED'));
  });

  it('data que não é ocorrência, previsto pausado e lançamento apagado', async () => {
    const s = await scenario();
    const item = await s.prever();
    const tx = await s.lancar();
    const base = { plannedItemId: item.id, date: VENCIMENTO, transactionId: tx.id };

    await expect(linkOccurrence(s.ctx, { ...base, date: '2026-03-11' })).rejects.toThrow(
      /Ocorrência/,
    );
    await pausePlannedItem(s.ctx, item.id, false);
    await expect(linkOccurrence(s.ctx, base)).rejects.toEqual(codigo('PLANNED_ITEM_PAUSED'));
    await pausePlannedItem(s.ctx, item.id, true);
    await deleteTransaction(s.ctx, tx.id);
    await expect(linkOccurrence(s.ctx, base)).rejects.toThrow(/Lançamento/);
  });

  it('nem o lançamento nem o previsto de outro espaço', async () => {
    const minha = await scenario();
    const outra = await scenario('vizinha@exemplo.com');
    const meuItem = await minha.prever();
    const meuTx = await minha.lancar();
    const itemDela = await outra.prever();
    const txDela = await outra.lancar();

    await expect(
      linkOccurrence(minha.ctx, {
        plannedItemId: meuItem.id,
        date: VENCIMENTO,
        transactionId: txDela.id,
      }),
    ).rejects.toThrow(/Lançamento/);
    await expect(
      linkOccurrence(minha.ctx, {
        plannedItemId: itemDela.id,
        date: VENCIMENTO,
        transactionId: meuTx.id,
      }),
    ).rejects.toThrow(/Previsto/);

    await linkOccurrence(outra.ctx, {
      plannedItemId: itemDela.id,
      date: VENCIMENTO,
      transactionId: txDela.id,
    });
    await expect(unlinkOccurrence(minha.ctx, txDela.id)).rejects.toThrow(/Lançamento/);
  });

  it('dois vínculos ao mesmo tempo: um passa, o outro leva 409', async () => {
    const s = await scenario();
    const item = await s.prever();
    const outro = await s.prever({ name: 'Condomínio' });
    const [a, b] = [await s.lancar(), await s.lancar()];

    // A mesma ocorrência disputada por dois lançamentos.
    const mesmaOcorrencia = await Promise.allSettled(
      [a, b].map((tx) =>
        linkOccurrence(s.ctx, {
          plannedItemId: item.id,
          date: VENCIMENTO,
          transactionId: tx.id,
        }),
      ),
    );
    expect(mesmaOcorrencia.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);

    // O mesmo lançamento disputado por duas ocorrências, com o cruzamento
    // FORÇADO: o vínculo lê o lançamento ainda solto, espera a trava de quem
    // chegou antes e só então tenta gravar.
    const livre = mesmaOcorrencia[0]!.status === 'fulfilled' ? b : a;
    // Duas conexões já abertas: abrir a segunda no meio pode passar do prazo que
    // o Prisma dá para uma transação começar.
    await Promise.all([1, 2].map(() => prisma.$queryRaw`SELECT pg_sleep(0.1)::text`));
    let atrasado: Promise<unknown> = Promise.resolve();
    await prisma.$transaction(
      async (tx) => {
        await tx.transaction.update({
          where: { id: livre.id },
          data: { plannedItemId: outro.id, plannedDate: new Date(VENCIMENTO) },
        });
        atrasado = linkOccurrence(s.ctx, {
          plannedItemId: outro.id,
          date: '2026-04-10',
          transactionId: livre.id,
        }).catch((error: unknown) => error);

        // Espera ele chegar na trava, e não um tempo fixo.
        for (let tentativa = 0; tentativa < 80; tentativa += 1) {
          const [{ presos }] = await tx.$queryRaw<[{ presos: number }]>`
            SELECT count(*)::int AS presos FROM pg_locks l
            JOIN pg_stat_activity a USING (pid)
            WHERE NOT l.granted AND a.datname = current_database()
          `;
          if (presos > 0) return;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        throw new Error('o segundo vínculo não chegou a esperar a trava');
      },
      { timeout: 15_000 },
    );
    expect(await atrasado).toEqual(codigo('TRANSACTION_ALREADY_LINKED'));
  });
});

describe('UC-142 — desfazer', () => {
  it('o lançamento fica, a ocorrência volta a pendente e dá para vincular de novo', async () => {
    const s = await scenario();
    const item = await s.prever();
    const tx = await s.lancar();
    const base = { plannedItemId: item.id, date: VENCIMENTO, transactionId: tx.id };

    await linkOccurrence(s.ctx, base);
    const solto = await unlinkOccurrence(s.ctx, tx.id);

    expect(solto).toEqual({ ...tx, updatedAt: expect.any(String) });
    expect((await s.ocorrencia(item.id)).status).toBe('PENDING');
    await expect(unlinkOccurrence(s.ctx, tx.id)).rejects.toEqual(codigo('TRANSACTION_NOT_LINKED'));

    await linkOccurrence(s.ctx, base);
    expect((await s.ocorrencia(item.id)).status).toBe('REALIZED');
  });
});

describe('UC-142 — previsto que é aporte numa meta', () => {
  const meta = async (s: Awaited<ReturnType<typeof scenario>>) =>
    (await createGoal(s.ctx, { name: 'Viagem', targetCents: 900_000, priority: 0 })).id;
  const aportes = (goalId: string) =>
    prisma.goalContribution.findMany({ where: { goalId }, orderBy: { createdAt: 'asc' } });

  it('vincular cria o aporte com o valor real, e desfazer o retira', async () => {
    const s = await scenario();
    const goalId = await meta(s);
    const item = await s.prever({ goalId });
    const tx = await s.lancar();

    await linkOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: VENCIMENTO,
      transactionId: tx.id,
    });
    expect(await aportes(goalId)).toMatchObject([{ amountCents: 201_500, transactionId: tx.id }]);

    await unlinkOccurrence(s.ctx, tx.id);
    expect(await aportes(goalId)).toEqual([]);
  });

  it('não repete nem apaga o aporte que a pessoa já tinha anotado', async () => {
    const s = await scenario();
    const goalId = await meta(s);
    const item = await s.prever({ goalId });
    const tx = await s.lancar();
    await addGoalContribution(s.ctx, goalId, {
      amountCents: 201_500,
      date: '2026-03-12',
      transactionId: tx.id,
    });

    await linkOccurrence(s.ctx, {
      plannedItemId: item.id,
      date: VENCIMENTO,
      transactionId: tx.id,
    });
    expect(await aportes(goalId)).toHaveLength(1);

    await unlinkOccurrence(s.ctx, tx.id);
    expect(await aportes(goalId)).toHaveLength(1);
  });
});
