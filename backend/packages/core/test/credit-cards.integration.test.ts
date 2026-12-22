/**
 * Os nove critérios de aceite da etapa 8, executáveis contra um Postgres de
 * verdade.
 *
 * O teste que dá nome à etapa é o do UC-069: pagar parte da fatura de outubro
 * e ver os R$ 800 restantes aparecerem como saldo anterior de novembro **sem
 * que nada tenha sido gravado** — e depois removerem-se sozinhos quando o
 * pagamento é desfeito. É isso que só um banco de verdade prova, porque o que
 * está em teste é justamente a ausência de escrita.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  listAccounts,
  bulkTransactions,
  categoryTree,
  closeInvoices,
  createAccount,
  createInstallments,
  createTransaction,
  createWorkspace,
  deleteInstallments,
  deleteTransaction,
  getCreditCard,
  getInvoice,
  listInvoices,
  payInvoice,
  publishInvoicesDueSoon,
  registerUser,
  removeInvoicePayment,
  updateAccount,
  updateInstallments,
  updateTransaction,
  computeWorkspaceForecast,
} from '../src';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

beforeEach(resetDatabase);
afterAll(closeDatabase);

/** Cartão que fecha dia 10 e vence dia 17 — os dois no mesmo mês. */
async function scenario(closingDay = 10, dueDay = 17) {
  const { userId } = await registerUser(
    anonCtx,
    { name: 'Dona do cartão', email: 'dona@exemplo.com', password: 'senha-de-teste-123' },
    { allowRegistration: true },
  );

  const { id: workspaceId } = await createWorkspace(ctxFor(userId), userId, {
    name: 'Casa',
    currency: 'BRL',
  });
  const ctx = ctxFor(userId, workspaceId);

  const { id: checkingId } = await createAccount(ctx, {
    name: 'Conta corrente',
    type: 'CHECKING',
    initialBalanceCents: 5_000_000,
    initialBalanceDate: '2026-01-01',
    currency: 'BRL',
    includeInTotal: true,
  });

  const { id: cardId } = await createAccount(ctx, {
    name: 'Cartão',
    type: 'CREDIT_CARD',
    initialBalanceCents: 0,
    initialBalanceDate: '2026-01-01',
    currency: 'BRL',
    includeInTotal: true,
    creditCard: { closingDay, dueDay, limitCents: 1_000_000, paymentAccountId: checkingId },
  });

  const tree = await categoryTree(prisma, workspaceId);
  const categoryId = tree.expense.find((c) => !c.isSystem)!.id;
  const incomeCategoryId = tree.income.find((c) => !c.isSystem)!.id;

  return { userId, workspaceId, ctx, checkingId, cardId, categoryId, incomeCategoryId };
}

type Scenario = Awaited<ReturnType<typeof scenario>>;

function comprar(s: Scenario, date: string, amountCents: number, description = 'Compra') {
  return createTransaction(s.ctx, {
    type: 'EXPENSE',
    date,
    amountCents,
    description,
    accountId: s.cardId,
    categoryId: s.categoryId,
    tagIds: [],
    status: 'CLEARED',
  });
}

const invoiceOf = async (s: Scenario, referenceMonth: string) => {
  const { invoices } = await listInvoices(prisma, s.workspaceId, s.cardId, 36);
  const found = invoices.find((i) => i.referenceMonth === referenceMonth);
  if (!found) throw new Error(`fatura de ${referenceMonth} não existe`);
  return found;
};

// ------------------------------------------------------------------- UC-060

describe('Etapa 12 — saldo em contas (caixa) × patrimônio', () => {
  it('o caixa ignora a dívida do cartão; o patrimônio a desconta', async () => {
    const s = await scenario();
    await comprar(s, '2026-02-05', 30_000);
    await comprar(s, '2026-02-06', 12_000);

    const { totals } = await listAccounts(prisma, s.workspaceId);
    expect(totals.cashCents).toBe(5_000_000);
    expect(totals.netWorthCents).toBe(5_000_000 - 42_000);
  });
});

describe('UC-060 — a compra cai na fatura certa', () => {
  it('no dia do fechamento entra na fatura do mês; no dia seguinte, na próxima', async () => {
    const s = await scenario();

    await comprar(s, '2026-03-10', 10_000, 'No fechamento');
    await comprar(s, '2026-03-11', 20_000, 'Um dia depois');

    const marco = await invoiceOf(s, '2026-03');
    const abril = await invoiceOf(s, '2026-04');

    expect(marco.purchasesCents).toBe(10_000);
    expect(marco.closingDate).toBe('2026-03-10');
    expect(marco.dueDate).toBe('2026-03-17');

    expect(abril.purchasesCents).toBe(20_000);
    expect(abril.closingDate).toBe('2026-04-10');
  });

  it('a fatura é criada uma vez só, por mais compras que entrem nela', async () => {
    const s = await scenario();

    await comprar(s, '2026-03-02', 1_000);
    await comprar(s, '2026-03-05', 2_000);
    await comprar(s, '2026-03-09', 3_000);

    const count = await prisma.invoice.count({ where: { accountId: s.cardId } });
    expect(count).toBe(1);

    const marco = await invoiceOf(s, '2026-03');
    expect(marco.purchasesCents).toBe(6_000);
    expect(marco.transactionCount).toBe(3);
  });
});

// ------------------------------------------------------------------- UC-031

describe('UC-031 — closingDay=31 em fevereiro', () => {
  it('o fechamento cai no último dia do mês', async () => {
    const s = await scenario(31, 10);

    await comprar(s, '2026-02-28', 50_000);
    const fevereiro = await invoiceOf(s, '2026-02');

    expect(fevereiro.closingDate).toBe('2026-02-28');
    // Fecha 28 e vence 10: o dia 10 que interessa é o do mês seguinte.
    expect(fevereiro.dueDate).toBe('2026-03-10');
  });
});

// ------------------------------------------------------------------- UC-032

describe('UC-032 — mudar o closingDay não mexe em fatura já criada', () => {
  it('a fatura antiga mantém as datas congeladas e só a nova usa o valor novo', async () => {
    const s = await scenario(10, 17);

    await comprar(s, '2026-03-05', 10_000);
    const antes = await invoiceOf(s, '2026-03');
    expect(antes.closingDate).toBe('2026-03-10');

    await updateAccount(s.ctx, s.cardId, {
      creditCard: { closingDay: 20, dueDay: 27, limitCents: 1_000_000 },
    });

    const depois = await invoiceOf(s, '2026-03');
    expect(depois.closingDate).toBe('2026-03-10');
    expect(depois.dueDate).toBe('2026-03-17');

    // Uma compra de abril já usa o ciclo novo.
    await comprar(s, '2026-04-15', 10_000);
    const abril = await invoiceOf(s, '2026-04');
    expect(abril.closingDate).toBe('2026-04-20');
    expect(abril.dueDate).toBe('2026-04-27');
  });
});

// ------------------------------------------------------------------- UC-061

describe('UC-061 — parcelamento', () => {
  it('R$ 100,00 em 3× = 33,34 + 33,33 + 33,33, cada uma na sua fatura', async () => {
    const s = await scenario();

    const result = await createInstallments(s.ctx, {
      totalCents: 10_000,
      count: 3,
      date: '2026-03-08',
      description: 'Fone',
      accountId: s.cardId,
      categoryId: s.categoryId,
      status: 'CLEARED',
      tagIds: [],
    });

    expect(result.amountsCents).toEqual([3334, 3333, 3333]);
    expect(result.amountsCents.reduce((a, b) => a + b, 0)).toBe(10_000);

    expect((await invoiceOf(s, '2026-03')).purchasesCents).toBe(3334);
    expect((await invoiceOf(s, '2026-04')).purchasesCents).toBe(3333);
    expect((await invoiceOf(s, '2026-05')).purchasesCents).toBe(3333);
  });

  it('cada parcela sabe o próprio número e o total da série', async () => {
    const s = await scenario();
    const { groupId } = await createInstallments(s.ctx, {
      totalCents: 30_000,
      count: 3,
      date: '2026-03-08',
      description: 'Fone',
      accountId: s.cardId,
      categoryId: s.categoryId,
      status: 'CLEARED',
      tagIds: [],
    });

    const marco = await getInvoice(prisma, s.workspaceId, (await invoiceOf(s, '2026-03')).id);
    const parcela = marco.transactions[0]!;

    expect(parcela.installmentGroupId).toBe(groupId);
    expect(parcela.installmentNumber).toBe(1);
    expect(parcela.installmentCount).toBe(3);
    expect(parcela.description).toBe('Fone (1/3)');
  });

  it('parcelamento em conta comum é recusado', async () => {
    const s = await scenario();
    await expect(
      createInstallments(s.ctx, {
        totalCents: 30_000,
        count: 3,
        date: '2026-03-08',
        description: 'Fone',
        accountId: s.checkingId,
        categoryId: s.categoryId,
        status: 'CLEARED',
        tagIds: [],
      }),
    ).rejects.toThrow(/cartão/i);
  });

  it('nenhuma parcela é gravada quando a divisão é impossível', async () => {
    const s = await scenario();
    await expect(
      createInstallments(s.ctx, {
        totalCents: 2,
        count: 3,
        date: '2026-03-08',
        description: 'Bala',
        accountId: s.cardId,
        categoryId: s.categoryId,
        status: 'CLEARED',
        tagIds: [],
      }),
    ).rejects.toThrow();

    expect(await prisma.installmentGroup.count()).toBe(0);
    expect(await prisma.transaction.count()).toBe(0);
  });
});

// ------------------------------------------------------------------- UC-062

describe('UC-062 — corrigir um parcelamento', () => {
  it('"esta e as próximas" altera da N em diante e preserva as anteriores', async () => {
    const s = await scenario();
    const tree = await categoryTree(prisma, s.workspaceId);
    const outra = tree.expense.filter((c) => !c.isSystem)[1]!;

    const { groupId } = await createInstallments(s.ctx, {
      totalCents: 30_000,
      count: 3,
      date: '2026-03-08',
      description: 'Fone',
      accountId: s.cardId,
      categoryId: s.categoryId,
      status: 'CLEARED',
      tagIds: [],
    });

    const result = await updateInstallments(s.ctx, groupId, { from: 2, categoryId: outra.id });
    expect(result.affected).toBe(2);
    expect(result.skipped).toBe(0);

    const parcelas = await prisma.transaction.findMany({
      where: { installmentGroupId: groupId },
      orderBy: { installmentNumber: 'asc' },
      select: { installmentNumber: true, categoryId: true },
    });

    expect(parcelas[0]!.categoryId).toBe(s.categoryId);
    expect(parcelas[1]!.categoryId).toBe(outra.id);
    expect(parcelas[2]!.categoryId).toBe(outra.id);
  });

  it('mudar o valor das próximas mantém o total do grupo verdadeiro', async () => {
    const s = await scenario();
    const { groupId } = await createInstallments(s.ctx, {
      totalCents: 30_000,
      count: 3,
      date: '2026-03-08',
      description: 'Fone',
      accountId: s.cardId,
      categoryId: s.categoryId,
      status: 'CLEARED',
      tagIds: [],
    });

    await updateInstallments(s.ctx, groupId, { from: 2, amountCents: 20_000 });

    const group = await prisma.installmentGroup.findUnique({ where: { id: groupId } });
    // 10.000 + 20.000 + 20.000
    expect(group!.totalCents).toBe(50_000);
  });
});

// ------------------------------------------------------------------- UC-063

describe('UC-063 — cancelar um parcelamento', () => {
  it('apaga as futuras e PRESERVA as que já entraram em fatura fechada', async () => {
    const s = await scenario();
    const { groupId } = await createInstallments(s.ctx, {
      totalCents: 30_000,
      count: 3,
      date: '2026-03-08',
      description: 'Fone',
      accountId: s.cardId,
      categoryId: s.categoryId,
      status: 'CLEARED',
      tagIds: [],
    });

    // Fecha a fatura de março: a primeira parcela já foi cobrada.
    await closeInvoices({ prisma, actorId: s.userId }, '2026-03-11');

    const result = await deleteInstallments(s.ctx, groupId);

    expect(result.affected).toBe(2);
    expect(result.skipped).toBe(1);

    const vivas = await prisma.transaction.findMany({
      where: { installmentGroupId: groupId, deletedAt: null },
      select: { installmentNumber: true },
    });
    expect(vivas.map((v) => v.installmentNumber)).toEqual([1]);

    const group = await prisma.installmentGroup.findUnique({ where: { id: groupId } });
    expect(group!.totalCents).toBe(10_000);
  });
});

// ------------------------------------------------------------------- UC-064

describe('UC-064 — estorno', () => {
  it('receita lançada NO CARTÃO abate a fatura e não vira receita do mês', async () => {
    const s = await scenario();

    await comprar(s, '2026-03-05', 50_000);
    await createTransaction(s.ctx, {
      type: 'INCOME',
      date: '2026-03-07',
      amountCents: 12_000,
      description: 'Estorno da loja',
      accountId: s.cardId,
      categoryId: s.incomeCategoryId,
      tagIds: [],
      status: 'CLEARED',
    });

    const marco = await invoiceOf(s, '2026-03');
    expect(marco.purchasesCents).toBe(38_000);
    expect(marco.totalDueCents).toBe(38_000);

    // E o estorno está DENTRO da fatura, não solto no mês.
    const detalhe = await getInvoice(prisma, s.workspaceId, marco.id);
    expect(detalhe.transactions.some((t) => t.type === 'INCOME')).toBe(true);
  });
});

describe('UC-067 — fechar com atraso', () => {
  it('fecha todas, e só avisa das que ainda têm o que resolver', async () => {
    const s = await scenario();
    await comprar(s, '2026-10-05', 200_000);
    await comprar(s, '2026-11-05', 100_000);
    await payInvoice(s.ctx, (await invoiceOf(s, '2026-10')).id, {
      amountCents: 200_000,
      date: '2026-10-17',
      status: 'CLEARED',
    });

    // O computador ficou desligado: as duas fecham juntas, muito depois.
    const { closed } = await closeInvoices({ prisma, actorId: s.userId }, '2026-12-20');
    expect(closed).toBe(2);
    expect((await invoiceOf(s, '2026-10')).situation).toBe('PAID');

    const avisos = await prisma.outbox.findMany({
      where: { subject: { contains: 'invoice.closed' } },
    });
    expect(avisos).toHaveLength(1);
    expect(JSON.stringify(avisos[0]!.payload)).toContain('2026-11');
  });
});

// ---------------------------------------------------------- UC-068 e UC-069

describe('UC-069 — pagamento parcial carrega saldo', () => {
  it('deixa PARTIAL e o que sobrou vira saldo anterior da fatura seguinte', async () => {
    const s = await scenario();

    await comprar(s, '2026-10-05', 200_000);
    await comprar(s, '2026-11-05', 100_000);
    await closeInvoices({ prisma, actorId: s.userId }, '2026-11-11');

    const outubro = await invoiceOf(s, '2026-10');
    expect(outubro.totalDueCents).toBe(200_000);

    const pago = await payInvoice(s.ctx, outubro.id, {
      amountCents: 120_000,
      date: '2026-10-17',
      status: 'CLEARED',
    });

    expect(pago.invoice.situation).toBe('PARTIAL');
    expect(pago.invoice.remainingCents).toBe(80_000);

    const novembro = await invoiceOf(s, '2026-11');
    expect(novembro.previousBalanceCents).toBe(80_000);
    expect(novembro.totalDueCents).toBe(180_000);
  });

  it('quitar o resto zera o saldo anterior de novembro SOZINHO', async () => {
    const s = await scenario();

    await comprar(s, '2026-10-05', 200_000);
    await comprar(s, '2026-11-05', 100_000);
    await closeInvoices({ prisma, actorId: s.userId }, '2026-11-11');

    const outubro = await invoiceOf(s, '2026-10');
    await payInvoice(s.ctx, outubro.id, {
      amountCents: 120_000,
      date: '2026-10-17',
      status: 'CLEARED',
    });
    await payInvoice(s.ctx, outubro.id, {
      amountCents: 80_000,
      date: '2026-10-20',
      status: 'CLEARED',
    });

    expect((await invoiceOf(s, '2026-10')).situation).toBe('PAID');
    expect((await invoiceOf(s, '2026-11')).previousBalanceCents).toBe(0);
  });

  it('o pagamento é uma TRANSFERÊNCIA e não uma despesa do mês', async () => {
    const s = await scenario();
    await comprar(s, '2026-10-05', 200_000);
    await closeInvoices({ prisma, actorId: s.userId }, '2026-10-11');

    const outubro = await invoiceOf(s, '2026-10');
    const { transactionId } = await payInvoice(s.ctx, outubro.id, {
      amountCents: 200_000,
      date: '2026-10-17',
      status: 'CLEARED',
    });

    const pagamento = await prisma.transaction.findUnique({ where: { id: transactionId } });
    expect(pagamento!.type).toBe('TRANSFER');
    expect(pagamento!.categoryId).toBeNull();
    expect(pagamento!.accountId).toBe(s.checkingId);
    expect(pagamento!.toAccountId).toBe(s.cardId);
    expect(pagamento!.paysInvoiceId).toBe(outubro.id);
  });
});

describe('§8.4 — pagamento PENDING não marca a fatura como paga', () => {
  it('agendar o pagamento deixa a fatura como estava', async () => {
    const s = await scenario();
    await comprar(s, '2026-10-05', 200_000);
    await closeInvoices({ prisma, actorId: s.userId }, '2026-10-11');

    const outubro = await invoiceOf(s, '2026-10');
    const result = await payInvoice(s.ctx, outubro.id, {
      amountCents: 200_000,
      date: '2026-10-17',
      status: 'PENDING',
    });

    expect(result.invoice.paymentsCents).toBe(0);
    expect(result.invoice.situation).toBe('CLOSED');
    expect((await invoiceOf(s, '2026-10')).situation).toBe('CLOSED');
  });
});

// ------------------------------------------------------------------- UC-070

describe('UC-070 — remover o pagamento recalcula sozinho', () => {
  it('a fatura volta a dever e o saldo reaparece na seguinte, sem escrita de correção', async () => {
    const s = await scenario();

    await comprar(s, '2026-10-05', 200_000);
    await comprar(s, '2026-11-05', 100_000);
    await closeInvoices({ prisma, actorId: s.userId }, '2026-11-11');

    const outubro = await invoiceOf(s, '2026-10');
    const { transactionId } = await payInvoice(s.ctx, outubro.id, {
      amountCents: 200_000,
      date: '2026-10-17',
      status: 'CLEARED',
    });

    expect((await invoiceOf(s, '2026-10')).situation).toBe('PAID');
    expect((await invoiceOf(s, '2026-11')).previousBalanceCents).toBe(0);

    // A prova de que nada foi gravado: o `updatedAt` da fatura não muda.
    const antes = await prisma.invoice.findUnique({ where: { id: outubro.id } });

    await removeInvoicePayment(s.ctx, outubro.id, transactionId);

    const depois = await prisma.invoice.findUnique({ where: { id: outubro.id } });
    expect(depois!.updatedAt.getTime()).toBe(antes!.updatedAt.getTime());

    expect((await invoiceOf(s, '2026-10')).situation).toBe('CLOSED');
    expect((await invoiceOf(s, '2026-11')).previousBalanceCents).toBe(200_000);
  });

  it('pagamento de OUTRA fatura não é removível por este endereço', async () => {
    const s = await scenario();
    await comprar(s, '2026-10-05', 100_000);
    await comprar(s, '2026-11-05', 100_000);
    await closeInvoices({ prisma, actorId: s.userId }, '2026-11-11');

    const outubro = await invoiceOf(s, '2026-10');
    const novembro = await invoiceOf(s, '2026-11');
    const { transactionId } = await payInvoice(s.ctx, outubro.id, {
      amountCents: 50_000,
      date: '2026-10-17',
      status: 'CLEARED',
    });

    await expect(removeInvoicePayment(s.ctx, novembro.id, transactionId)).rejects.toThrow();
  });
});

// ------------------------------------------------------------------- UC-071

describe('UC-071 — fatura paga não aceita edição', () => {
  async function faturaPaga() {
    const s = await scenario();
    const compra = await comprar(s, '2026-10-05', 100_000);
    await closeInvoices({ prisma, actorId: s.userId }, '2026-10-11');

    const outubro = await invoiceOf(s, '2026-10');
    const { transactionId } = await payInvoice(s.ctx, outubro.id, {
      amountCents: 100_000,
      date: '2026-10-17',
      status: 'CLEARED',
    });

    return { s, compra, outubro, paymentId: transactionId };
  }

  it('editar devolve 409 com a instrução de reabrir', async () => {
    const { s, compra } = await faturaPaga();

    await expect(
      updateTransaction(s.ctx, compra.id, { amountCents: 50_000 }),
    ).rejects.toMatchObject({ status: 409, code: 'INVOICE_PAID' });
  });

  it('apagar também é barrado', async () => {
    const { s, compra } = await faturaPaga();
    await expect(deleteTransaction(s.ctx, compra.id)).rejects.toMatchObject({
      code: 'INVOICE_PAID',
    });
  });

  it('o lote inteiro é recusado, não parcialmente aplicado', async () => {
    const { s, compra } = await faturaPaga();
    const outra = await comprar(s, '2026-11-05', 10_000);

    await expect(
      bulkTransactions(s.ctx, { ids: [compra.id, outra.id], action: { kind: 'delete' } }),
    ).rejects.toMatchObject({ code: 'INVOICE_PAID' });

    const viva = await prisma.transaction.findUnique({ where: { id: outra.id } });
    expect(viva!.deletedAt).toBeNull();
  });

  it('remover o pagamento reabre e a correção passa (o caminho que a mensagem indica)', async () => {
    const { s, compra, outubro, paymentId } = await faturaPaga();

    await removeInvoicePayment(s.ctx, outubro.id, paymentId);
    const corrigida = await updateTransaction(s.ctx, compra.id, { amountCents: 50_000 });

    expect(corrigida.amountCents).toBe(50_000);
  });

  it('empurrar uma compra PARA dentro de uma fatura paga também é barrado', async () => {
    const { s } = await faturaPaga();
    const nova = await comprar(s, '2026-11-05', 10_000);

    await expect(updateTransaction(s.ctx, nova.id, { date: '2026-10-05' })).rejects.toMatchObject({
      code: 'INVOICE_PAID',
    });
  });
});

// ------------------------------------------------------------------- UC-072

describe('UC-072 — limite disponível', () => {
  it('desconta a fatura fechada em aberto e as compras ainda não faturadas', async () => {
    const s = await scenario();

    await comprar(s, '2026-10-05', 200_000);
    await comprar(s, '2026-11-05', 50_000);
    await closeInvoices({ prisma, actorId: s.userId }, '2026-10-11');

    const card = await getCreditCard(prisma, s.workspaceId, s.cardId);

    expect(card.openInvoicesCents).toBe(200_000);
    expect(card.unbilledCents).toBe(50_000);
    expect(card.usedCents).toBe(250_000);
    expect(card.availableCents).toBe(750_000);
  });

  it('pagar a fatura antes de ela fechar libera o limite na hora', async () => {
    const s = await scenario();

    await comprar(s, '2026-11-05', 300_000);
    const aberta = await invoiceOf(s, '2026-11');
    expect(aberta.status).toBe('OPEN');

    await payInvoice(s.ctx, aberta.id, {
      amountCents: 100_000,
      date: '2026-11-06',
      status: 'CLEARED',
    });

    const card = await getCreditCard(prisma, s.workspaceId, s.cardId);
    expect(card.unbilledCents).toBe(200_000);
    expect(card.availableCents).toBe(800_000);
  });

  it('a dívida carregada NÃO é contada duas vezes', async () => {
    const s = await scenario();

    // Outubro fecha devendo 200.000 e nada é pago; novembro fecha com mais
    // 100.000 e já carrega os 200.000. A dívida é 300.000, não 500.000.
    await comprar(s, '2026-10-05', 200_000);
    await comprar(s, '2026-11-05', 100_000);
    await closeInvoices({ prisma, actorId: s.userId }, '2026-11-11');

    const card = await getCreditCard(prisma, s.workspaceId, s.cardId);
    expect(card.usedCents).toBe(300_000);
  });
});

// ------------------------------------------------------------------- UC-067

describe('UC-067 — fechamento', () => {
  it('fecha só o que já passou do fechamento e publica uma vez', async () => {
    const s = await scenario();
    await comprar(s, '2026-03-05', 10_000);
    await comprar(s, '2026-04-05', 10_000);

    const first = await closeInvoices({ prisma, actorId: s.userId }, '2026-03-11');
    expect(first.closed).toBe(1);

    const again = await closeInvoices({ prisma, actorId: s.userId }, '2026-03-11');
    expect(again.closed).toBe(0);

    const events = await prisma.outbox.findMany({
      where: { subject: { contains: 'invoice.closed' } },
    });
    expect(events).toHaveLength(1);
  });

  it('a compra feita NO dia do fechamento ainda entra: o cron usa `<`, não `<=`', async () => {
    const s = await scenario();
    await comprar(s, '2026-03-10', 10_000);

    const nada = await closeInvoices({ prisma, actorId: s.userId }, '2026-03-10');
    expect(nada.closed).toBe(0);
  });
});

// ------------------------------------------------------------------- UC-073

describe('UC-073 — aviso de vencimento', () => {
  it('publica para quem deve e pula quem já pagou', async () => {
    const s = await scenario();
    await comprar(s, '2026-03-05', 10_000);
    await closeInvoices({ prisma, actorId: s.userId }, '2026-03-11');

    // Vence 17/03; o aviso sai no dia 14.
    const first = await publishInvoicesDueSoon({ prisma, actorId: s.userId }, 3, '2026-03-14');
    expect(first.published).toBe(1);

    // Um retry no mesmo dia não publica de novo.
    const retry = await publishInvoicesDueSoon({ prisma, actorId: s.userId }, 3, '2026-03-14');
    expect(retry.published).toBe(0);
  });

  it('fatura já paga não recebe cobrança', async () => {
    const s = await scenario();
    await comprar(s, '2026-03-05', 10_000);
    await closeInvoices({ prisma, actorId: s.userId }, '2026-03-11');

    const marco = await invoiceOf(s, '2026-03');
    await payInvoice(s.ctx, marco.id, {
      amountCents: 10_000,
      date: '2026-03-12',
      status: 'CLEARED',
    });

    const result = await publishInvoicesDueSoon({ prisma, actorId: s.userId }, 3, '2026-03-14');
    expect(result.published).toBe(0);
  });
});

// -------------------------------------------------------- previsão (etapa 5)

describe('a fatura entra na previsão sem contar duas vezes', () => {
  it('a dívida do cartão sai do saldo inicial e volta no mês do vencimento', async () => {
    const s = await scenario();
    const mes = '2026-03';

    // Sem cartão: o saldo de abertura é o da conta corrente.
    const semCompra = await computeWorkspaceForecast(prisma, s.workspaceId, {
      months: 3,
      from: mes,
      scenario: 'expected',
    });
    expect(semCompra.months[0]!.openingBalanceCents).toBe(5_000_000);

    await comprar(s, '2026-03-05', 100_000);

    const comCompra = await computeWorkspaceForecast(prisma, s.workspaceId, {
      months: 3,
      from: mes,
      scenario: 'expected',
    });

    // O saldo de abertura NÃO mudou: a dívida do cartão não é caixa.
    expect(comCompra.months[0]!.openingBalanceCents).toBe(5_000_000);
    // Ela aparece como saída no mês do vencimento (17/03), uma vez só.
    expect(comCompra.months[0]!.expenseCents).toBe(100_000);
    expect(comCompra.months[1]!.expenseCents).toBe(0);
  });

  it('as parcelas futuras entram nos meses certos, sem repetição', async () => {
    const s = await scenario();

    await createInstallments(s.ctx, {
      totalCents: 30_000,
      count: 3,
      date: '2026-03-08',
      description: 'Fone',
      accountId: s.cardId,
      categoryId: s.categoryId,
      status: 'CLEARED',
      tagIds: [],
    });

    const forecast = await computeWorkspaceForecast(prisma, s.workspaceId, {
      months: 3,
      from: '2026-03',
      scenario: 'expected',
    });

    expect(forecast.months.map((m) => m.expenseCents)).toEqual([10_000, 10_000, 10_000]);
  });
});
