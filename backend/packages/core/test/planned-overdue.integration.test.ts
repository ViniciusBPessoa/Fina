/**
 * UC-143 — os previstos atrasados e o que parece ser o pagamento de cada um.
 *
 * A regra de parecença está provada no `domain`. Aqui se prova o recorte: o que
 * é atrasado, o que nunca pode ser sugerido, e que a lista e o "livre até o fim
 * do mês" falam do mesmo atraso.
 *
 * "Hoje" é 20/03/2026.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  overdueOccurrencesResponseSchema,
  type CreatePlannedItemInput,
  type CreateTransactionInput,
} from '@fina/contracts';
import {
  categoryTree,
  confirmOccurrence,
  createAccount,
  createPlannedItem,
  createTransaction,
  createWorkspace,
  deleteTransaction,
  freeUntilMonthEnd,
  linkOccurrence,
  listAccounts,
  listOverdueOutflows,
  reconcileAccount,
  registerUser,
  upsertOverrides,
} from '../src';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

beforeEach(resetDatabase);
afterAll(closeDatabase);

const HOJE = '2026-03-20';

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

  const conta = async (name: string) =>
    (
      await createAccount(ctx, {
        name,
        type: 'CHECKING',
        initialBalanceCents: 1_000_000,
        initialBalanceDate: '2025-06-01',
        currency: 'BRL',
        includeInTotal: true,
      })
    ).id;
  const corrente = await conta('Conta corrente');
  const outraConta = await conta('Conta do banco');

  const tree = await categoryTree(prisma, workspaceId);
  const despesa = tree.expense.find((c) => !c.isSystem)!.id;
  const receita = tree.income.find((c) => !c.isSystem)!.id;

  const prever = (over: Partial<CreatePlannedItemInput> = {}) =>
    createPlannedItem(ctx, {
      name: 'Condomínio',
      type: 'EXPENSE',
      accountId: corrente,
      categoryId: over.type === 'INCOME' ? receita : despesa,
      frequency: 'ONCE',
      interval: 1,
      startDate: '2026-03-08',
      amountMode: 'FIXED',
      amountCents: 48_000,
      estimateMode: 'MEDIAN',
      certainty: 'CONFIRMED',
      autoConfirm: false,
      ...over,
    } as CreatePlannedItemInput);

  const lancar = (over: Partial<CreateTransactionInput> = {}) =>
    createTransaction(ctx, {
      type: 'EXPENSE',
      date: '2026-03-09',
      amountCents: 48_000,
      description: 'Pix',
      accountId: corrente,
      categoryId: over.type === 'INCOME' ? receita : despesa,
      tagIds: [],
      status: 'CLEARED',
      ...over,
    } as CreateTransactionInput);

  const atrasadas = async (reference = HOJE) =>
    (await listOverdueOutflows(prisma, workspaceId, reference)).occurrences;

  return { ctx, userId, workspaceId, corrente, outraConta, prever, lancar, atrasadas };
}

describe('UC-143 — o que está atrasado', () => {
  it('traz a ocorrência, há quantos dias e em que conta, dentro do contrato', async () => {
    const s = await scenario();
    const item = await s.prever();
    const tx = await s.lancar();

    const resposta = await listOverdueOutflows(prisma, s.workspaceId, HOJE);
    expect(overdueOccurrencesResponseSchema.parse(resposta)).toEqual(resposta);
    expect(resposta.occurrences).toMatchObject([
      {
        plannedItemId: item.id,
        occurrenceDate: '2026-03-08',
        status: 'PENDING',
        accountName: 'Conta corrente',
        daysLate: 12,
        likelyTransactions: [{ id: tx.id, description: 'Pix' }],
      },
    ]);
  });

  it('hoje ainda não é atraso; amanhã é', async () => {
    const s = await scenario();
    await s.prever({ startDate: HOJE });
    expect(await s.atrasadas()).toEqual([]);
    expect(await s.atrasadas('2026-03-21')).toMatchObject([{ daysLate: 1 }]);
  });

  it('só saída: salário que não caiu não é conta a pagar', async () => {
    const s = await scenario();
    await s.prever({ type: 'INCOME', name: 'Salário' });
    expect(await s.atrasadas()).toEqual([]);
  });

  it('adiada conta pela data nova; confirmada e "não vai acontecer" saem', async () => {
    const s = await scenario();
    const adiada = await s.prever({ name: 'Adiada' });
    const cancelada = await s.prever({ name: 'Cancelada' });
    const paga = await s.prever({ name: 'Paga' });
    await upsertOverrides(s.ctx, adiada.id, {
      entries: [{ occurrenceDate: '2026-03-08', status: 'POSTPONED', newDate: '2026-03-15' }],
    });
    await upsertOverrides(s.ctx, cancelada.id, {
      entries: [{ occurrenceDate: '2026-03-08', status: 'SKIPPED' }],
    });
    await confirmOccurrence(s.ctx, {
      plannedItemId: paga.id,
      date: '2026-03-08',
      amountCents: 48_000,
    });

    expect(await s.atrasadas()).toMatchObject([
      { itemName: 'Adiada', occurrenceDate: '2026-03-08', date: '2026-03-15', daysLate: 5 },
    ]);
    // Adiada para depois de hoje deixa de ser atraso.
    expect(await s.atrasadas('2026-03-12')).toEqual([]);
  });

  it('sem limite de idade, da mais antiga para a mais nova, e igual ao livre', async () => {
    const s = await scenario();
    await s.prever({ frequency: 'MONTHLY', dayOfMonth: 8, startDate: '2025-12-08' });
    await s.prever({ name: 'Seguro', startDate: '2026-02-01', amountCents: 30_000 });

    const lista = await s.atrasadas();
    expect(lista.map((o) => o.date)).toEqual([
      '2025-12-08',
      '2026-01-08',
      '2026-02-01',
      '2026-02-08',
      '2026-03-08',
    ]);
    const { overdueOutflowCents } = await freeUntilMonthEnd(prisma, s.workspaceId, s.userId, HOJE);
    expect(lista.reduce((total, o) => total + o.amountCents, 0)).toBe(overdueOutflowCents);
  });

  it('um espaço não vê o atraso nem o lançamento do outro', async () => {
    const minha = await scenario();
    const outra = await scenario('vizinha@exemplo.com');
    await minha.prever();
    await outra.lancar();
    expect(await outra.atrasadas()).toEqual([]);
    expect((await minha.atrasadas())[0]!.likelyTransactions).toEqual([]);
  });
});

describe('UC-143 — o que é sugerido', () => {
  it('nunca sugere outra conta, entrada, transferência, apagado, ligado ou acerto', async () => {
    const s = await scenario();
    await s.prever();
    const jaLigado = await s.prever({ name: 'Internet' });

    await s.lancar({ accountId: s.outraConta });
    await s.lancar({ type: 'INCOME' });
    await s.lancar({ type: 'TRANSFER', categoryId: undefined, toAccountId: s.outraConta });
    await deleteTransaction(s.ctx, (await s.lancar()).id);
    await linkOccurrence(s.ctx, {
      plannedItemId: jaLigado.id,
      date: '2026-03-08',
      transactionId: (await s.lancar()).id,
    });
    // O acerto de saldo (UC-037) que por acaso tem o valor do condomínio.
    const saldo = (await listAccounts(prisma, s.workspaceId)).accounts.find(
      (account) => account.id === s.corrente,
    )!.balanceCents;
    await reconcileAccount(s.ctx, s.corrente, {
      targetBalanceCents: saldo - 48_000,
      date: '2026-03-09',
    });
    expect(await prisma.transaction.count({ where: { isAdjustment: true } })).toBe(1);

    const [condominio] = await s.atrasadas();
    expect(condominio).toMatchObject({ itemName: 'Condomínio', likelyTransactions: [] });
  });

  it('só sugere: ler a lista não vincula nada', async () => {
    const s = await scenario();
    await s.prever();
    const tx = await s.lancar();
    await s.atrasadas();
    expect(await s.atrasadas()).toHaveLength(1);
    const depois = await prisma.transaction.findUniqueOrThrow({ where: { id: tx.id } });
    expect(depois.plannedItemId).toBeNull();
  });

  it('aceitar a sugestão tira a ocorrência da lista e o lançamento das outras', async () => {
    const s = await scenario();
    const a = await s.prever();
    await s.prever({ name: 'Conta de mesmo valor' });
    const tx = await s.lancar();
    expect((await s.atrasadas()).map((o) => o.likelyTransactions.length)).toEqual([1, 1]);

    await linkOccurrence(s.ctx, {
      plannedItemId: a.id,
      date: '2026-03-08',
      transactionId: tx.id,
    });
    expect(await s.atrasadas()).toMatchObject([
      { itemName: 'Conta de mesmo valor', likelyTransactions: [] },
    ]);
  });

  it('previsto sem estimativa aparece como atrasado, sem sugestão', async () => {
    const s = await scenario();
    await s.prever({ amountMode: 'VARIABLE', amountCents: undefined });
    await s.lancar({ amountCents: 50 });
    expect(await s.atrasadas()).toMatchObject([
      { amountCents: 0, estimated: true, likelyTransactions: [] },
    ]);
  });
});
