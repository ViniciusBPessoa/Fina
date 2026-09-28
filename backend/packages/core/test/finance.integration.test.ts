/**
 * Testes de integração da etapa 3 — os critérios de aceite, executáveis.
 *
 * Postgres de verdade (§14), porque o que precisa ser provado aqui é
 * exatamente o que um mock não teria como errar: a soma do saldo com o corte da
 * data inicial, o 409 da conta com lançamento, a transação que grava entidade,
 * auditoria e outbox junto ou não grava nada.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { today } from '@fina/utils';
import {
  archiveAccount,
  bulkTransactions,
  categoryTree,
  createAccount,
  createCategory,
  createTag,
  createTransaction,
  createWorkspace,
  deleteAccount,
  deleteCategory,
  deleteTransaction,
  duplicateTransaction,
  listAccounts,
  listTransactions,
  reconcileAccount,
  registerUser,
  restoreTransaction,
  transactionHistory,
  updateTransaction,
} from '../src';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

beforeEach(resetDatabase);
afterAll(closeDatabase);

/** Um workspace novo, com dono, para cada teste. */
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
    initialBalanceCents: 100_000,
    initialBalanceDate: '2026-01-01',
    currency: 'BRL',
    includeInTotal: true,
  });

  const tree = await categoryTree(prisma, workspaceId);
  const expenseCategoryId = tree.expense.find((c) => !c.isSystem)!.id;
  const incomeCategoryId = tree.income.find((c) => !c.isSystem)!.id;

  return { userId, workspaceId, ctx, accountId, expenseCategoryId, incomeCategoryId };
}

const LIST = {
  page: 1,
  pageSize: 50,
  sort: 'date:desc' as const,
};

describe('UC-030 · UC-035 — saldo da conta', () => {
  it('parte do saldo inicial e aplica receita e despesa', async () => {
    const s = await scenario();

    await createTransaction(s.ctx, {
      type: 'INCOME',
      status: 'CLEARED',
      date: '2026-02-05',
      amountCents: 30_000,
      description: 'Salário',
      accountId: s.accountId,
      categoryId: s.incomeCategoryId,
      tagIds: [],
    });
    await createTransaction(s.ctx, {
      type: 'EXPENSE',
      status: 'CLEARED',
      date: '2026-02-06',
      amountCents: 12_000,
      description: 'Mercado',
      accountId: s.accountId,
      categoryId: s.expenseCategoryId,
      tagIds: [],
    });

    const { accounts, totals } = await listAccounts(prisma, s.workspaceId);
    expect(accounts[0]!.balanceCents).toBe(100_000 + 30_000 - 12_000);
    expect(totals.netWorthCents).toBe(118_000);
  });

  it('IGNORA lançamento anterior à initialBalanceDate (UC-030)', async () => {
    const s = await scenario();

    // Histórico importado: o saldo inicial já contém esse dinheiro
    await createTransaction(s.ctx, {
      type: 'EXPENSE',
      status: 'CLEARED',
      date: '2025-12-20',
      amountCents: 50_000,
      description: 'Compra do ano passado',
      accountId: s.accountId,
      categoryId: s.expenseCategoryId,
      tagIds: [],
    });

    const { accounts } = await listAccounts(prisma, s.workspaceId);
    expect(accounts[0]!.balanceCents).toBe(100_000);

    // Mas continua aparecendo na listagem do período
    const list = await listTransactions(prisma, s.workspaceId, LIST);
    expect(list.meta.total).toBe(1);
  });

  it('PENDING só entra no saldo projetado (UC-050)', async () => {
    const s = await scenario();

    await createTransaction(s.ctx, {
      type: 'INCOME',
      status: 'PENDING',
      date: '2026-02-10',
      amountCents: 70_000,
      description: 'Freela combinado',
      accountId: s.accountId,
      categoryId: s.incomeCategoryId,
      tagIds: [],
    });

    const { accounts } = await listAccounts(prisma, s.workspaceId);
    expect(accounts[0]!.balanceCents).toBe(100_000);
    expect(accounts[0]!.projectedBalanceCents).toBe(170_000);
  });
});

describe('UC-048 — transferência', () => {
  async function comDuasContas() {
    const s = await scenario();
    const { id: poupancaId } = await createAccount(s.ctx, {
      name: 'Poupança',
      type: 'SAVINGS',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-01-01',
      currency: 'BRL',
      includeInTotal: true,
    });
    return { ...s, poupancaId };
  }

  it('é UM registro que sai de uma conta e entra na outra', async () => {
    const s = await comDuasContas();

    await createTransaction(s.ctx, {
      type: 'TRANSFER',
      status: 'CLEARED',
      date: '2026-02-10',
      amountCents: 25_000,
      description: 'Guardar',
      accountId: s.accountId,
      toAccountId: s.poupancaId,
      tagIds: [],
    });

    expect(await prisma.transaction.count()).toBe(1);

    const { accounts } = await listAccounts(prisma, s.workspaceId);
    const corrente = accounts.find((a) => a.id === s.accountId)!;
    const poupanca = accounts.find((a) => a.id === s.poupancaId)!;

    expect(corrente.balanceCents).toBe(75_000);
    expect(poupanca.balanceCents).toBe(25_000);
  });

  it('não conta como receita nem como despesa nos totais', async () => {
    const s = await comDuasContas();

    await createTransaction(s.ctx, {
      type: 'TRANSFER',
      status: 'CLEARED',
      date: '2026-02-10',
      amountCents: 25_000,
      description: 'Guardar',
      accountId: s.accountId,
      toAccountId: s.poupancaId,
      tagIds: [],
    });

    const { summary } = await listTransactions(prisma, s.workspaceId, LIST);
    expect(summary.incomeCents).toBe(0);
    expect(summary.expenseCents).toBe(0);
    expect(summary.netCents).toBe(0);
    expect(summary.transferCents).toBe(25_000);
  });

  it('recusa destino igual à origem', async () => {
    const s = await comDuasContas();

    await expect(
      createTransaction(s.ctx, {
        type: 'TRANSFER',
        status: 'CLEARED',
        date: '2026-02-10',
        amountCents: 1_000,
        description: 'Para mim mesmo',
        accountId: s.accountId,
        toAccountId: s.accountId,
        tagIds: [],
      }),
    ).rejects.toThrow(/diferente/i);
  });

  it('recusa moedas diferentes', async () => {
    const s = await scenario();
    const { id: dolarId } = await createAccount(s.ctx, {
      name: 'Conta em dólar',
      type: 'CHECKING',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-01-01',
      currency: 'USD',
      includeInTotal: true,
    });

    await expect(
      createTransaction(s.ctx, {
        type: 'TRANSFER',
        status: 'CLEARED',
        date: '2026-02-10',
        amountCents: 1_000,
        description: 'Câmbio',
        accountId: s.accountId,
        toAccountId: dolarId,
        tagIds: [],
      }),
    ).rejects.toThrow(/moedas diferentes/i);
  });
});

describe('UC-034 — apagar conta', () => {
  it('conta sem lançamento é apagada', async () => {
    const s = await scenario();
    await deleteAccount(s.ctx, s.accountId);

    const { accounts } = await listAccounts(prisma, s.workspaceId);
    expect(accounts).toHaveLength(0);
  });

  it('conta COM lançamento responde 409 sugerindo arquivar', async () => {
    const s = await scenario();
    await createTransaction(s.ctx, {
      type: 'EXPENSE',
      status: 'CLEARED',
      date: '2026-02-01',
      amountCents: 1_000,
      description: 'Café',
      accountId: s.accountId,
      categoryId: s.expenseCategoryId,
      tagIds: [],
    });

    await expect(deleteAccount(s.ctx, s.accountId)).rejects.toMatchObject({ status: 409 });
  });

  it('conta que só recebeu transferência também não pode ser apagada', async () => {
    const s = await scenario();
    const { id: destinoId } = await createAccount(s.ctx, {
      name: 'Destino',
      type: 'SAVINGS',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-01-01',
      currency: 'BRL',
      includeInTotal: true,
    });

    await createTransaction(s.ctx, {
      type: 'TRANSFER',
      status: 'CLEARED',
      date: '2026-02-10',
      amountCents: 5_000,
      description: 'Guardar',
      accountId: s.accountId,
      toAccountId: destinoId,
      tagIds: [],
    });

    await expect(deleteAccount(s.ctx, destinoId)).rejects.toMatchObject({ status: 409 });
  });

  it('arquivar tira dos seletores e é reversível', async () => {
    const s = await scenario();
    await archiveAccount(s.ctx, s.accountId, true);

    expect((await listAccounts(prisma, s.workspaceId)).accounts).toHaveLength(0);
    expect(
      (await listAccounts(prisma, s.workspaceId, { includeArchived: true })).accounts,
    ).toHaveLength(1);

    await archiveAccount(s.ctx, s.accountId, false);
    expect((await listAccounts(prisma, s.workspaceId)).accounts).toHaveLength(1);
  });

  it('conta arquivada não recebe lançamento novo', async () => {
    const s = await scenario();
    await archiveAccount(s.ctx, s.accountId, true);

    await expect(
      createTransaction(s.ctx, {
        type: 'EXPENSE',
        status: 'CLEARED',
        date: '2026-02-01',
        amountCents: 1_000,
        description: 'Café',
        accountId: s.accountId,
        categoryId: s.expenseCategoryId,
        tagIds: [],
      }),
    ).rejects.toThrow(/arquivada/i);
  });
});

describe('UC-037 — acertar o saldo com o banco', () => {
  it('cria UMA transação de ajuste com a diferença exata', async () => {
    const s = await scenario();

    const result = await reconcileAccount(s.ctx, s.accountId, {
      targetBalanceCents: 95_000,
      date: '2026-03-01',
    });

    expect(result.created).toBe(true);
    expect(result.differenceCents).toBe(-5_000);

    const ajustes = await prisma.transaction.findMany({ where: { isAdjustment: true } });
    expect(ajustes).toHaveLength(1);
    expect(ajustes[0]!.type).toBe('EXPENSE');
    expect(ajustes[0]!.amountCents).toBe(5_000);

    const { accounts } = await listAccounts(prisma, s.workspaceId);
    expect(accounts[0]!.balanceCents).toBe(95_000);
  });

  it('diferença zero NÃO cria transação nenhuma', async () => {
    const s = await scenario();

    const result = await reconcileAccount(s.ctx, s.accountId, {
      targetBalanceCents: 100_000,
      date: '2026-03-01',
    });

    expect(result.created).toBe(false);
    expect(await prisma.transaction.count()).toBe(0);
  });

  it('saldo maior que o esperado vira receita de ajuste', async () => {
    const s = await scenario();

    const result = await reconcileAccount(s.ctx, s.accountId, {
      targetBalanceCents: 110_000,
      date: '2026-03-01',
    });

    expect(result.differenceCents).toBe(10_000);
    const ajuste = await prisma.transaction.findFirst({ where: { isAdjustment: true } });
    expect(ajuste?.type).toBe('INCOME');
  });
});

describe('UC-042 — apagar categoria em uso', () => {
  it('sem moveTo responde 409 informando quantos registros dependem dela', async () => {
    const s = await scenario();
    const { id: categoryId } = await createCategory(s.ctx, s.workspaceId, {
      name: 'Hobby',
      type: 'EXPENSE',
      essential: false,
      sortOrder: 0,
    });

    await createTransaction(s.ctx, {
      type: 'EXPENSE',
      status: 'CLEARED',
      date: '2026-02-01',
      amountCents: 4_000,
      description: 'Tinta',
      accountId: s.accountId,
      categoryId,
      tagIds: [],
    });

    await expect(deleteCategory(s.ctx, s.workspaceId, categoryId)).rejects.toThrow(/1 lançamento/i);
  });

  it('com moveTo migra os registros na MESMA transação do delete', async () => {
    const s = await scenario();
    const { id: origem } = await createCategory(s.ctx, s.workspaceId, {
      name: 'Hobby',
      type: 'EXPENSE',
      essential: false,
      sortOrder: 0,
    });

    const tx = await createTransaction(s.ctx, {
      type: 'EXPENSE',
      status: 'CLEARED',
      date: '2026-02-01',
      amountCents: 4_000,
      description: 'Tinta',
      accountId: s.accountId,
      categoryId: origem,
      tagIds: [],
    });

    const { moved } = await deleteCategory(s.ctx, s.workspaceId, origem, s.expenseCategoryId);
    expect(moved).toBe(1);

    const depois = await prisma.transaction.findUnique({ where: { id: tx.id } });
    expect(depois?.categoryId).toBe(s.expenseCategoryId);
    expect((await prisma.category.findUnique({ where: { id: origem } }))?.deletedAt).not.toBeNull();
  });

  it('recusa destino de tipo diferente', async () => {
    const s = await scenario();
    const { id: origem } = await createCategory(s.ctx, s.workspaceId, {
      name: 'Hobby',
      type: 'EXPENSE',
      essential: false,
      sortOrder: 0,
    });

    await expect(deleteCategory(s.ctx, s.workspaceId, origem, s.incomeCategoryId)).rejects.toThrow(
      /mesmo tipo/i,
    );
  });

  it('categoria de sistema não pode ser apagada', async () => {
    const s = await scenario();
    const tree = await categoryTree(prisma, s.workspaceId);
    const sistema = tree.expense.find((c) => c.isSystem)!;

    await expect(deleteCategory(s.ctx, s.workspaceId, sistema.id)).rejects.toThrow(/sistema/i);
  });
});

describe('§9.3 — auditoria e outbox na mesma transação', () => {
  it('toda escrita grava AuditLog e Outbox junto com a entidade', async () => {
    const s = await scenario();

    const tx = await createTransaction(s.ctx, {
      type: 'EXPENSE',
      status: 'CLEARED',
      date: '2026-02-01',
      amountCents: 4_000,
      description: 'Tinta',
      accountId: s.accountId,
      categoryId: s.expenseCategoryId,
      tagIds: [],
    });

    const log = await prisma.auditLog.findFirst({
      where: { entity: 'Transaction', entityId: tx.id, action: 'CREATE' },
    });
    expect(log).not.toBeNull();
    expect(log?.requestId).toBe(s.ctx.requestId);

    const evento = await prisma.outbox.findFirst({
      where: { subject: { endsWith: 'transaction.created' } },
    });
    expect(evento).not.toBeNull();
    expect(evento?.publishedAt).toBeNull();
    expect((evento?.payload as { data: { transactionIds: string[] } }).data.transactionIds).toEqual(
      [tx.id],
    );
  });

  it('quando a escrita falha, NADA sobra — nem log nem evento', async () => {
    const s = await scenario();

    // Categoria de receita num lançamento de despesa: falha depois de já ter
    // aberto a transação
    await expect(
      createTransaction(s.ctx, {
        type: 'EXPENSE',
        status: 'CLEARED',
        date: '2026-02-01',
        amountCents: 4_000,
        description: 'Tinta',
        accountId: s.accountId,
        categoryId: s.incomeCategoryId,
        tagIds: [],
      }),
    ).rejects.toThrow();

    expect(await prisma.transaction.count()).toBe(0);
    expect(await prisma.auditLog.count({ where: { entity: 'Transaction' } })).toBe(0);
    expect(await prisma.outbox.count({ where: { subject: { contains: 'transaction' } } })).toBe(0);
  });
});

describe('UC-051 · UC-052 · UC-053 — apagar, restaurar e repetir', () => {
  async function comLancamento() {
    const s = await scenario();
    const tx = await createTransaction(s.ctx, {
      type: 'EXPENSE',
      status: 'CLEARED',
      date: '2026-02-01',
      amountCents: 4_000,
      description: 'Tinta',
      accountId: s.accountId,
      categoryId: s.expenseCategoryId,
      tagIds: [],
    });
    return { ...s, tx };
  }

  it('apagar sai do saldo mas continua na auditoria', async () => {
    const s = await comLancamento();
    await deleteTransaction(s.ctx, s.tx.id);

    const { accounts } = await listAccounts(prisma, s.workspaceId);
    expect(accounts[0]!.balanceCents).toBe(100_000);

    const historico = await transactionHistory(prisma, s.workspaceId, s.tx.id);
    expect(historico.map((h) => h.action)).toContain('DELETE');
  });

  it('restaurar devolve ao saldo', async () => {
    const s = await comLancamento();
    await deleteTransaction(s.ctx, s.tx.id);
    await restoreTransaction(s.ctx, s.tx.id);

    const { accounts } = await listAccounts(prisma, s.workspaceId);
    expect(accounts[0]!.balanceCents).toBe(96_000);
  });

  it('duplicar cria um novo com a data de hoje', async () => {
    const s = await comLancamento();
    const copia = await duplicateTransaction(s.ctx, s.tx.id);

    expect(copia.id).not.toBe(s.tx.id);
    expect(copia.amountCents).toBe(s.tx.amountCents);

    // A data da cópia é HOJE no fuso da aplicação, não em UTC. A diferença só
    // aparece à noite no Brasil: às 22h do dia 25 em UTC-3 já é dia 26 em UTC,
    // e um `new Date().toISOString().slice(0, 10)` aqui fazia o teste falhar
    // sozinho depois das 21h. O original é de fevereiro, então a comparação
    // abaixo ainda prova o que importa: a cópia não herdou a data.
    expect(copia.date).toBe(today());
    expect(copia.date).not.toBe(s.tx.date);
  });
});

describe('UC-054 — mexer em vários de uma vez', () => {
  async function comTres() {
    const s = await scenario();
    const ids: string[] = [];
    for (const dia of ['01', '02', '03']) {
      const tx = await createTransaction(s.ctx, {
        type: 'EXPENSE',
        status: 'PENDING',
        date: `2026-02-${dia}`,
        amountCents: 1_000,
        description: `Compra ${dia}`,
        accountId: s.accountId,
        categoryId: s.expenseCategoryId,
        tagIds: [],
      });
      ids.push(tx.id);
    }
    return { ...s, ids };
  }

  it('gera UM registro de auditoria e UM evento para o lote', async () => {
    const s = await comTres();

    const before = await prisma.outbox.count();
    const { affected, auditId } = await bulkTransactions(s.ctx, {
      ids: s.ids,
      action: { kind: 'setStatus', status: 'CLEARED' },
    });

    expect(affected).toBe(3);

    const logs = await prisma.auditLog.findMany({ where: { action: 'BULK' } });
    expect(logs).toHaveLength(1);
    expect(logs[0]!.id).toBe(auditId);

    expect(await prisma.outbox.count()).toBe(before + 1);

    const { accounts } = await listAccounts(prisma, s.workspaceId);
    expect(accounts[0]!.balanceCents).toBe(100_000 - 3_000);
  });

  it('apagar em lote tira todos do saldo', async () => {
    const s = await comTres();
    await bulkTransactions(s.ctx, { ids: s.ids, action: { kind: 'delete' } });

    const list = await listTransactions(prisma, s.workspaceId, LIST);
    expect(list.meta.total).toBe(0);
  });

  it('etiquetar em lote é idempotente', async () => {
    const s = await comTres();
    const { id: tagId } = await createTag(s.ctx, s.workspaceId, { name: 'viagem' });

    await bulkTransactions(s.ctx, { ids: s.ids, action: { kind: 'addTag', tagId } });
    const segunda = await bulkTransactions(s.ctx, {
      ids: s.ids,
      action: { kind: 'addTag', tagId },
    });

    expect(segunda.affected).toBe(0);
    expect(await prisma.transactionTag.count()).toBe(3);
  });
});

describe('UC-055 — achar um lançamento', () => {
  it('filtra por conta considerando origem E destino', async () => {
    const s = await scenario();
    const { id: poupancaId } = await createAccount(s.ctx, {
      name: 'Poupança',
      type: 'SAVINGS',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-01-01',
      currency: 'BRL',
      includeInTotal: true,
    });

    await createTransaction(s.ctx, {
      type: 'TRANSFER',
      status: 'CLEARED',
      date: '2026-02-10',
      amountCents: 25_000,
      description: 'Guardar',
      accountId: s.accountId,
      toAccountId: poupancaId,
      tagIds: [],
    });

    const list = await listTransactions(prisma, s.workspaceId, {
      ...LIST,
      accountId: poupancaId,
    });
    expect(list.meta.total).toBe(1);
  });

  it('filtra por texto sem diferenciar maiúsculas', async () => {
    const s = await scenario();
    await createTransaction(s.ctx, {
      type: 'EXPENSE',
      status: 'CLEARED',
      date: '2026-02-01',
      amountCents: 4_000,
      description: 'Farmácia São João',
      accountId: s.accountId,
      categoryId: s.expenseCategoryId,
      tagIds: [],
    });

    const list = await listTransactions(prisma, s.workspaceId, { ...LIST, q: 'farmácia' });
    expect(list.meta.total).toBe(1);
  });

  it('filtra por período e faixa de valor', async () => {
    const s = await scenario();
    for (const [dia, valor] of [
      ['01', 1_000],
      ['15', 50_000],
      ['28', 3_000],
    ] as const) {
      await createTransaction(s.ctx, {
        type: 'EXPENSE',
        status: 'CLEARED',
        date: `2026-02-${dia}`,
        amountCents: valor,
        description: `Compra ${dia}`,
        accountId: s.accountId,
        categoryId: s.expenseCategoryId,
        tagIds: [],
      });
    }

    const periodo = await listTransactions(prisma, s.workspaceId, {
      ...LIST,
      from: '2026-02-10',
      to: '2026-02-20',
    });
    expect(periodo.meta.total).toBe(1);

    const faixa = await listTransactions(prisma, s.workspaceId, { ...LIST, minCents: 2_000 });
    expect(faixa.meta.total).toBe(2);
  });
});

describe('UC-058 — o que mudou num lançamento', () => {
  it('guarda antes e depois de cada alteração', async () => {
    const s = await scenario();
    const tx = await createTransaction(s.ctx, {
      type: 'EXPENSE',
      status: 'PENDING',
      date: '2026-02-01',
      amountCents: 4_000,
      description: 'Tinta',
      accountId: s.accountId,
      categoryId: s.expenseCategoryId,
      tagIds: [],
    });

    await updateTransaction(s.ctx, tx.id, { status: 'CLEARED', amountCents: 4_500 });

    const historico = await transactionHistory(prisma, s.workspaceId, tx.id);
    expect(historico.map((h) => h.action)).toEqual(['UPDATE', 'CREATE']);

    const update = historico[0]!;
    expect((update.before as { amountCents: number }).amountCents).toBe(4_000);
    expect((update.after as { amountCents: number }).amountCents).toBe(4_500);
    expect(update.userName).toBe('Dona do espaço');
  });
});

describe('cartão — o que a etapa 8 destravou e o que continua barrado', () => {
  async function cartao(s: Awaited<ReturnType<typeof scenario>>) {
    const { id } = await createAccount(s.ctx, {
      name: 'Cartão Roxo',
      type: 'CREDIT_CARD',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-01-01',
      currency: 'BRL',
      includeInTotal: true,
      creditCard: { closingDay: 30, dueDay: 7, limitCents: 500_000 },
    });
    return id;
  }

  it('a compra no cartão é criada e já nasce dentro de uma fatura', async () => {
    const s = await scenario();
    const cartaoId = await cartao(s);

    const { accounts } = await listAccounts(prisma, s.workspaceId);
    expect(accounts.find((a) => a.id === cartaoId)?.creditCard?.closingDay).toBe(30);

    const compra = await createTransaction(s.ctx, {
      type: 'EXPENSE',
      status: 'CLEARED',
      date: '2026-02-01',
      amountCents: 4_000,
      description: 'Compra no cartão',
      accountId: cartaoId,
      categoryId: s.expenseCategoryId,
      tagIds: [],
    });

    expect(compra.invoiceId).not.toBeNull();
  });

  /**
   * Sair dinheiro DE um cartão é saque em cartão de crédito, que está fora do
   * MVP (§6.3). Continua barrado, agora com a mensagem certa.
   */
  it('transferência SAINDO do cartão continua recusada', async () => {
    const s = await scenario();
    const cartaoId = await cartao(s);

    await expect(
      createTransaction(s.ctx, {
        type: 'TRANSFER',
        status: 'CLEARED',
        date: '2026-02-01',
        amountCents: 4_000,
        description: 'Saque',
        accountId: cartaoId,
        toAccountId: s.accountId,
        tagIds: [],
      }),
    ).rejects.toMatchObject({ code: 'CARD_CANNOT_SEND_TRANSFER' });
  });
});
