/**
 * UC-141 — "Livre até o fim do mês" contra um Postgres de verdade.
 *
 * A aritmética está provada no `domain`. O que só o banco prova é a ESCOLHA do
 * que entra: o mesmo real existe como previsto, lançamento, compra e pagamento
 * ao longo da vida, e em cada momento ele precisa contar uma vez só. Por isso
 * vários testes medem antes e depois da mesma ação e exigem o mesmo número.
 *
 * "Hoje" é 20/03/2026. O cartão fecha dia 10 e vence dia 17, então uma compra
 * de hoje cai na fatura de ABRIL, que vence no mês que vem.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  summaryResponseSchema,
  type CreateAccountInput,
  type CreatePlannedItemInput,
} from '@fina/contracts';
import { addMonths, financialMonthRange, today } from '@fina/utils';
import {
  addGoalContribution,
  categoryTree,
  confirmOccurrence,
  createAccount,
  createGoal,
  createInstallments,
  createPlannedItem,
  createTransaction,
  createWorkspace,
  deleteTransaction,
  freeUntilMonthEnd,
  listInvoices,
  payInvoice,
  registerUser,
  reportSummary,
  updateAccount,
  updateProfile,
  updateTransaction,
  upsertOverrides,
  upsertSavingsPlan,
} from '../src';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

beforeEach(resetDatabase);
afterAll(closeDatabase);

const HOJE = '2026-03-20';
const SALDO = 1_000_000;

async function scenario() {
  const { userId } = await registerUser(
    anonCtx,
    { name: 'Dona da casa', email: 'dona@exemplo.com', password: 'senha-de-teste-123' },
    { allowRegistration: true },
  );
  const { id: workspaceId } = await createWorkspace(ctxFor(userId), userId, {
    name: 'Casa',
    currency: 'BRL',
  });
  const ctx = ctxFor(userId, workspaceId);

  const conta = async (
    name: string,
    type: CreateAccountInput['type'],
    initialBalanceCents: number,
    over: Partial<CreateAccountInput> = {},
  ) =>
    (
      await createAccount(ctx, {
        name,
        type,
        initialBalanceCents,
        initialBalanceDate: '2026-01-01',
        currency: 'BRL',
        includeInTotal: true,
        ...over,
      } as CreateAccountInput)
    ).id;

  const corrente = await conta('Conta corrente', 'CHECKING', SALDO);
  const carteira = await conta('Carteira', 'CASH', 0);
  const poupanca = await conta('Poupança', 'SAVINGS', 700_000);
  const investimento = await conta('Tesouro', 'INVESTMENT', 900_000);
  const cartao = await conta('Cartão', 'CREDIT_CARD', 0, {
    creditCard: { closingDay: 10, dueDay: 17, limitCents: 2_000_000, paymentAccountId: corrente },
  });

  const tree = await categoryTree(prisma, workspaceId);
  const despesa = tree.expense.find((c) => !c.isSystem)!.id;
  const receita = tree.income.find((c) => !c.isSystem)!.id;

  /**
   * Toda leitura confere que o detalhe explica a parcela. Aqui, e não num teste
   * à parte, porque a lista poderia divergir em qualquer um dos casos abaixo.
   */
  const livre = async (reference = HOJE) => {
    const result = await freeUntilMonthEnd(prisma, workspaceId, userId, reference);
    const { components, details } = result;
    const soma = (entries: Array<{ amountCents: number | null }>) =>
      entries.reduce((total, entry) => total + (entry.amountCents ?? 0), 0);

    expect(details.accounts.reduce((t, a) => t + a.balanceCents, 0)).toBe(components.balanceCents);
    expect(details.cards.reduce((t, c) => t + c.debtCents, 0)).toBe(components.cardDebtCents);
    expect(soma(details.outflows)).toBe(
      components.pendingOutflowCents + components.plannedOutflowCents,
    );
    expect(soma(details.incomes)).toBe(result.expectedIncomeCents);
    expect(soma(details.outflows.filter((e) => e.overdue))).toBe(result.overdueOutflowCents);
    expect(details.outflows.filter((e) => e.amountCents === null)).toHaveLength(
      result.unestimatedOutflowCount,
    );
    return result;
  };

  const lancar = (
    type: 'INCOME' | 'EXPENSE',
    date: string,
    amountCents: number,
    over: { accountId?: string; status?: 'PENDING' | 'CLEARED' } = {},
  ) =>
    createTransaction(ctx, {
      type,
      date,
      amountCents,
      description: 'Lançamento',
      accountId: over.accountId ?? corrente,
      categoryId: type === 'INCOME' ? receita : despesa,
      tagIds: [],
      status: over.status ?? 'CLEARED',
    });

  const transferir = (
    from: string,
    to: string,
    date: string,
    amountCents: number,
    status: 'PENDING' | 'CLEARED' = 'CLEARED',
  ) =>
    createTransaction(ctx, {
      type: 'TRANSFER',
      date,
      amountCents,
      description: 'Transferência',
      accountId: from,
      toAccountId: to,
      tagIds: [],
      status,
    });

  const prever = (over: Partial<CreatePlannedItemInput> = {}) =>
    createPlannedItem(ctx, {
      name: 'Aluguel',
      type: 'EXPENSE',
      accountId: corrente,
      categoryId: over.type === 'INCOME' ? receita : despesa,
      frequency: 'ONCE',
      interval: 1,
      startDate: '2026-03-25',
      amountMode: 'FIXED',
      amountCents: 100_000,
      estimateMode: 'MEDIAN',
      certainty: 'CONFIRMED',
      autoConfirm: false,
      ...over,
    } as CreatePlannedItemInput);

  const faturaDe = async (referenceMonth: string) => {
    const { invoices } = await listInvoices(prisma, workspaceId, cartao, 36);
    return invoices.find((i) => i.referenceMonth === referenceMonth)!;
  };

  return {
    ctx,
    userId,
    workspaceId,
    corrente,
    carteira,
    poupanca,
    investimento,
    cartao,
    despesa,
    receita,
    conta,
    livre,
    lancar,
    transferir,
    prever,
    faturaDe,
  };
}

// ------------------------------------------------------------------- saldo

describe('UC-141 — o saldo', () => {
  it('soma conta corrente e carteira; poupança e investimento ficam fora', async () => {
    const s = await scenario();
    await s.lancar('INCOME', '2026-03-02', 5_000, { accountId: s.carteira });

    const r = await s.livre();
    expect(r.components.balanceCents).toBe(SALDO + 5_000);
    expect(r.freeCents).toBe(SALDO + 5_000);
  });

  it('conta fora do patrimônio não entra, nem o que se deve nela', async () => {
    const s = await scenario();
    const daMae = await s.conta('Conta da mãe', 'CHECKING', 300_000, { includeInTotal: false });
    await s.prever({ accountId: daMae, amountCents: 40_000 });
    await s.lancar('EXPENSE', '2026-03-25', 10_000, { accountId: daMae, status: 'PENDING' });

    expect((await s.livre()).freeCents).toBe(SALDO);
  });

  it('lançamento apagado deixa de contar', async () => {
    const s = await scenario();
    const tx = await s.lancar('EXPENSE', '2026-03-25', 10_000, { status: 'PENDING' });
    expect((await s.livre()).freeCents).toBe(SALDO - 10_000);

    await deleteTransaction(s.ctx, tx.id);
    expect((await s.livre()).freeCents).toBe(SALDO);
  });

  it('outro espaço não enxerga nem altera o número', async () => {
    const s = await scenario();
    await s.lancar('EXPENSE', '2026-03-25', 10_000, { status: 'PENDING' });
    const { id: outro } = await createWorkspace(ctxFor(s.userId), s.userId, {
      name: 'Outro',
      currency: 'BRL',
    });

    const r = await freeUntilMonthEnd(prisma, outro, s.userId, HOJE);
    expect(r.freeCents).toBe(0);
    expect(r.components.pendingOutflowCents).toBe(0);
  });
});

// ------------------------------------------------------- pendentes e previstos

describe('UC-141 — saídas até o fim do mês', () => {
  it('pendente e previsto descontam; o do mês que vem, não', async () => {
    const s = await scenario();
    await s.lancar('EXPENSE', '2026-03-31', 10_000, { status: 'PENDING' });
    await s.lancar('EXPENSE', '2026-04-01', 99_000, { status: 'PENDING' });
    await s.prever({ startDate: '2026-03-31', amountCents: 20_000 });
    await s.prever({ startDate: '2026-04-01', amountCents: 88_000 });

    const r = await s.livre();
    expect(r.components.pendingOutflowCents).toBe(10_000);
    expect(r.components.plannedOutflowCents).toBe(20_000);
    expect(r.freeCents).toBe(SALDO - 30_000);
  });

  it('atrasados contam por mais antigos que sejam, e aparecem à parte', async () => {
    const s = await scenario();
    await s.lancar('EXPENSE', '2026-01-15', 10_000, { status: 'PENDING' });
    // Janeiro, fevereiro e março, todos vencidos e nenhum confirmado.
    await s.prever({ frequency: 'MONTHLY', startDate: '2026-01-05', amountCents: 20_000 });

    const r = await s.livre();
    expect(r.components.plannedOutflowCents).toBe(60_000);
    expect(r.overdueOutflowCents).toBe(70_000);
    expect(r.freeCents).toBe(SALDO - 70_000);
  });

  it('"não vai acontecer" sai; adiado para o mês que vem sai; adiado para cá entra', async () => {
    const s = await scenario();
    const pulado = await s.prever({ startDate: '2026-03-25', amountCents: 10_000 });
    const saiu = await s.prever({ startDate: '2026-03-26', amountCents: 20_000 });
    const entrou = await s.prever({ startDate: '2026-04-02', amountCents: 30_000 });
    const excecao = (id: string, occurrenceDate: string, status: string, newDate?: string) =>
      upsertOverrides(s.ctx, id, {
        entries: [{ occurrenceDate, status, newDate }],
      } as Parameters<typeof upsertOverrides>[2]);
    await excecao(pulado.id, '2026-03-25', 'SKIPPED');
    await excecao(saiu.id, '2026-03-26', 'POSTPONED', '2026-04-03');
    await excecao(entrou.id, '2026-04-02', 'POSTPONED', '2026-03-30');

    expect((await s.livre()).components.plannedOutflowCents).toBe(30_000);
  });

  it('o que sai da poupança não mexe no que está livre', async () => {
    const s = await scenario();
    await s.prever({ accountId: s.poupanca });
    await s.lancar('EXPENSE', '2026-03-25', 10_000, { accountId: s.poupanca, status: 'PENDING' });

    expect((await s.livre()).freeCents).toBe(SALDO);
  });

  it('pode ficar negativo', async () => {
    const s = await scenario();
    await s.prever({ amountCents: SALDO + 50_000 });

    expect((await s.livre()).freeCents).toBe(-50_000);
  });
});

describe('UC-141 — entradas e estimativas', () => {
  it('entrada pendente ou prevista não soma, e o total volta à parte', async () => {
    const s = await scenario();
    await s.lancar('INCOME', '2026-03-28', 30_000, { status: 'PENDING' });
    await s.prever({ type: 'INCOME', startDate: '2026-03-30', amountCents: 500_000 });

    const r = await s.livre();
    expect(r.freeCents).toBe(SALDO);
    expect(r.expectedIncomeCents).toBe(530_000);
  });

  it('variável sem histórico fica fora e é contado; com histórico, entra', async () => {
    const s = await scenario();
    const luz = await s.prever({
      name: 'Energia',
      frequency: 'MONTHLY',
      startDate: '2026-02-25',
      amountMode: 'VARIABLE',
      amountCents: null,
      estimateFromLastN: 3,
    });

    const sem = await s.livre();
    expect(sem.freeCents).toBe(SALDO);
    expect(sem.unestimatedOutflowCount).toBe(2);

    await confirmOccurrence(s.ctx, {
      plannedItemId: luz.id,
      date: '2026-02-25',
      amountCents: 18_000,
    });

    const com = await s.livre();
    expect(com.unestimatedOutflowCount).toBe(0);
    expect(com.components.plannedOutflowCents).toBe(18_000);
    expect(com.freeCents).toBe(SALDO - 18_000 - 18_000);
  });
});

// --------------------------------------------------------- contagem dupla

describe('UC-141 — nada conta duas vezes', () => {
  it('confirmar um previsto não muda o número', async () => {
    const s = await scenario();
    const aluguel = await s.prever();
    const antes = await s.livre();

    const tx = await confirmOccurrence(s.ctx, {
      plannedItemId: aluguel.id,
      date: '2026-03-25',
      amountCents: 100_000,
    });
    const depois = await s.livre();

    expect(antes.freeCents).toBe(SALDO - 100_000);
    expect(depois.freeCents).toBe(antes.freeCents);
    expect(depois.components.plannedOutflowCents).toBe(0);

    // Confirmado e devolvido a "pendente": conta só como pendente.
    await updateTransaction(s.ctx, tx.id, { status: 'PENDING' });
    const pendente = await s.livre();
    expect(pendente.freeCents).toBe(antes.freeCents);
    expect(pendente.components.pendingOutflowCents).toBe(100_000);
    expect(pendente.components.plannedOutflowCents).toBe(0);
  });

  it('previsto no cartão: conta como previsto, e confirmado passa para a fatura', async () => {
    const s = await scenario();
    const assinatura = await s.prever({ accountId: s.cartao, amountCents: 5_000 });

    const antes = await s.livre();
    expect(antes.components.plannedOutflowCents).toBe(5_000);
    expect(antes.components.cardDebtCents).toBe(0);

    await confirmOccurrence(s.ctx, {
      plannedItemId: assinatura.id,
      date: '2026-03-25',
      amountCents: 5_000,
    });
    const depois = await s.livre();
    expect(depois.components.plannedOutflowCents).toBe(0);
    expect(depois.components.cardDebtCents).toBe(5_000);
    expect(depois.freeCents).toBe(antes.freeCents);
  });

  it('compra pendente no cartão conta só na fatura', async () => {
    const s = await scenario();
    await s.lancar('EXPENSE', '2026-03-18', 7_000, { accountId: s.cartao, status: 'PENDING' });

    const r = await s.livre();
    expect(r.components.pendingOutflowCents).toBe(0);
    expect(r.components.cardDebtCents).toBe(7_000);
  });

  it('pagar a fatura, agendado ou efetivado, não muda o número', async () => {
    const s = await scenario();
    await s.lancar('EXPENSE', '2026-03-05', 80_000, { accountId: s.cartao });
    const antes = await s.livre();
    expect(antes.freeCents).toBe(SALDO - 80_000);

    const { id } = await s.faturaDe('2026-03');
    const { transactionId } = await payInvoice(s.ctx, id, {
      amountCents: 80_000,
      date: '2026-03-22',
      status: 'PENDING',
    });
    const agendado = await s.livre();
    expect(agendado.components.pendingOutflowCents).toBe(0);
    expect(agendado.freeCents).toBe(antes.freeCents);

    await updateTransaction(s.ctx, transactionId, { status: 'CLEARED' });
    const pago = await s.livre();
    expect(pago.components.cardDebtCents).toBe(0);
    expect(pago.freeCents).toBe(antes.freeCents);
  });

  it('pagamento parcial, e o resto quitado pela fatura seguinte', async () => {
    const s = await scenario();
    await s.lancar('EXPENSE', '2026-02-05', 80_000, { accountId: s.cartao });
    await s.lancar('EXPENSE', '2026-03-05', 20_000, { accountId: s.cartao });
    const pagar = async (mes: string, amountCents: number) =>
      payInvoice(s.ctx, (await s.faturaDe(mes)).id, {
        amountCents,
        date: '2026-03-15',
        status: 'CLEARED',
      });

    await pagar('2026-02', 30_000);
    expect((await s.livre()).components.cardDebtCents).toBe(70_000);

    await pagar('2026-03', 70_000);
    const r = await s.livre();
    expect(r.components.cardDebtCents).toBe(0);
    expect(r.freeCents).toBe(SALDO - 100_000);
  });

  it('transferência comum para o cartão também é pagamento', async () => {
    const s = await scenario();
    await s.lancar('EXPENSE', '2026-03-05', 80_000, { accountId: s.cartao });
    const antes = await s.livre();

    const tx = await s.transferir(s.corrente, s.cartao, '2026-03-17', 80_000, 'PENDING');
    expect((await s.livre()).freeCents).toBe(antes.freeCents);
    await updateTransaction(s.ctx, tx.id, { status: 'CLEARED' });
    expect((await s.livre()).freeCents).toBe(antes.freeCents);
  });

  it('transferir entre corrente e carteira não muda nada, nem pendente', async () => {
    const s = await scenario();
    await s.transferir(s.corrente, s.carteira, '2026-03-10', 30_000);
    await s.transferir(s.corrente, s.carteira, '2026-03-28', 20_000, 'PENDING');

    const r = await s.livre();
    expect(r.freeCents).toBe(SALDO);
    expect(r.components.pendingOutflowCents).toBe(0);
  });

  it('transferir para a poupança sai do livre uma vez, pendente ou efetivado', async () => {
    const s = await scenario();
    const tx = await s.transferir(s.corrente, s.poupanca, '2026-03-28', 30_000, 'PENDING');
    expect((await s.livre()).freeCents).toBe(SALDO - 30_000);

    await updateTransaction(s.ctx, tx.id, { status: 'CLEARED' });
    expect((await s.livre()).freeCents).toBe(SALDO - 30_000);
  });
});

// ------------------------------------------------------------------ cartão

describe('UC-141 — o cartão', () => {
  it('conta a compra de hoje mesmo vencendo no mês que vem', async () => {
    const s = await scenario();
    await s.lancar('EXPENSE', HOJE, 12_000, { accountId: s.cartao });

    expect((await s.faturaDe('2026-04')).dueDate).toBe('2026-04-17');
    expect((await s.livre()).components.cardDebtCents).toBe(12_000);
  });

  it('das parcelas, só as que já estão na fatura atual ou em atraso', async () => {
    const s = await scenario();
    // 05/03 (fatura de março), 05/04 (abril, a atual), 05/05 e 05/06 (futuras)
    await createInstallments(s.ctx, {
      totalCents: 40_000,
      count: 4,
      date: '2026-03-05',
      description: 'Geladeira',
      accountId: s.cartao,
      categoryId: s.despesa,
      tagIds: [],
      status: 'CLEARED',
    });

    expect((await s.livre()).components.cardDebtCents).toBe(20_000);
  });

  it('parcela deste mês que cai em fatura futura fica fora; compra avulsa entra', async () => {
    const s = await scenario();
    // Dia 5: a fatura atual é a de março (fecha 10). O dia 25 já é da de abril.
    await createInstallments(s.ctx, {
      totalCents: 20_000,
      count: 2,
      date: '2026-02-25',
      description: 'Tênis',
      accountId: s.cartao,
      categoryId: s.despesa,
      tagIds: [],
      status: 'CLEARED',
    });
    expect((await s.livre('2026-03-05')).components.cardDebtCents).toBe(10_000);

    await s.lancar('EXPENSE', '2026-03-25', 3_000, { accountId: s.cartao });
    await s.lancar('EXPENSE', '2026-04-05', 9_000, { accountId: s.cartao });
    expect((await s.livre('2026-03-05')).components.cardDebtCents).toBe(13_000);
  });

  it('mudar o dia de fechamento não esconde compra já feita', async () => {
    const s = await scenario();
    await s.lancar('EXPENSE', '2026-03-15', 12_000, { accountId: s.cartao });
    // A compra está congelada em abril; com o ciclo novo, hoje cairia em março.
    await updateAccount(s.ctx, s.cartao, {
      creditCard: { closingDay: 25, dueDay: 5, limitCents: 2_000_000 },
    });

    expect((await s.livre()).components.cardDebtCents).toBe(12_000);
  });

  it('estorno abate a dívida e não aparece como entrada esperada', async () => {
    const s = await scenario();
    await s.lancar('EXPENSE', '2026-03-15', 12_000, { accountId: s.cartao });
    await s.lancar('INCOME', '2026-03-16', 2_000, { accountId: s.cartao, status: 'PENDING' });

    const r = await s.livre();
    expect(r.components.cardDebtCents).toBe(10_000);
    expect(r.expectedIncomeCents).toBe(0);
  });
});

// ---------------------------------------------------------------- poupança

describe('UC-141 — o plano de poupança', () => {
  const plano = (s: Awaited<ReturnType<typeof scenario>>, over = {}) =>
    upsertSavingsPlan(s.ctx, {
      mode: 'FIXED',
      amountCents: 100_000,
      startMonth: '2026-01',
      active: true,
      ...over,
    });

  it('reserva o que falta, e guardar não muda o livre até completar o plano', async () => {
    const s = await scenario();
    await plano(s);
    expect((await s.livre()).freeCents).toBe(SALDO - 100_000);

    await s.transferir(s.corrente, s.poupanca, '2026-03-06', 60_000);
    const parcial = await s.livre();
    expect(parcial.components.savingsRemainingCents).toBe(40_000);
    expect(parcial.freeCents).toBe(SALDO - 100_000);

    await s.transferir(s.corrente, s.investimento, '2026-03-28', 70_000, 'PENDING');
    const passou = await s.livre();
    expect(passou.components.savingsRemainingCents).toBe(0);
    expect(passou.freeCents).toBe(SALDO - 130_000);
  });

  /**
   * A transferência AGENDADA é o caso que mais parece conta dupla: ela é saída
   * pendente e é dinheiro indo para a poupança. O que se exige é que as duas
   * parcelas nunca contem o mesmo real, então o livre só muda quando o que se
   * agenda passa do que o plano pede.
   */
  it.each([
    ['corrente → poupança', 'corrente', 'poupanca'],
    ['corrente → investimento', 'corrente', 'investimento'],
    ['carteira → poupança', 'carteira', 'poupanca'],
  ] as const)('transferência pendente (%s) conta uma vez só', async (_nome, de, para) => {
    const s = await scenario();
    await plano(s);
    const antes = await s.livre();

    const tx = await s.transferir(s[de], s[para], '2026-03-28', 60_000, 'PENDING');
    const pendente = await s.livre();
    expect(pendente.components.pendingOutflowCents).toBe(60_000);
    expect(pendente.components.savingsRemainingCents).toBe(40_000);
    expect(pendente.freeCents).toBe(antes.freeCents);

    await updateTransaction(s.ctx, tx.id, { status: 'CLEARED' });
    const efetivada = await s.livre();
    expect(efetivada.components.pendingOutflowCents).toBe(0);
    expect(efetivada.components.savingsRemainingCents).toBe(40_000);
    expect(efetivada.freeCents).toBe(antes.freeCents);
  });

  it('transferência pendente e já atrasada, deste mês, também conta uma vez', async () => {
    const s = await scenario();
    await plano(s);
    await s.transferir(s.corrente, s.poupanca, '2026-03-06', 60_000, 'PENDING');

    const r = await s.livre();
    expect(r.overdueOutflowCents).toBe(60_000);
    expect(r.components.savingsRemainingCents).toBe(40_000);
    expect(r.freeCents).toBe(SALDO - 100_000);
  });

  it('a agendada de fevereiro desconta e não cumpre o plano de março', async () => {
    // São dois dinheiros: o que faltou guardar em fevereiro e o deste mês.
    const s = await scenario();
    await plano(s);
    await s.transferir(s.corrente, s.poupanca, '2026-02-20', 60_000, 'PENDING');

    const r = await s.livre();
    expect(r.components.pendingOutflowCents).toBe(60_000);
    expect(r.components.savingsRemainingCents).toBe(100_000);
    expect(r.freeCents).toBe(SALDO - 160_000);
  });

  it('a agendada para o mês que vem não desconta nem cumpre o plano deste', async () => {
    const s = await scenario();
    await plano(s);
    await s.transferir(s.corrente, s.poupanca, '2026-04-02', 60_000, 'PENDING');

    const r = await s.livre();
    expect(r.components.pendingOutflowCents).toBe(0);
    expect(r.components.savingsRemainingCents).toBe(100_000);
    expect(r.freeCents).toBe(SALDO - 100_000);
  });

  it('o que foi guardado no mês passado não vale para este', async () => {
    const s = await scenario();
    await plano(s);
    await s.transferir(s.corrente, s.poupanca, '2026-02-28', 100_000);

    expect((await s.livre()).components.savingsRemainingCents).toBe(100_000);
  });

  it('resgatar da poupança volta a faltar', async () => {
    const s = await scenario();
    await plano(s);
    await s.transferir(s.corrente, s.poupanca, '2026-03-06', 100_000);
    await s.transferir(s.poupanca, s.corrente, '2026-03-10', 30_000);

    const r = await s.livre();
    expect(r.components.savingsRemainingCents).toBe(30_000);
    expect(r.freeCents).toBe(SALDO - 100_000);
  });

  it('aporte previsto numa meta: previsto e confirmado, desconta uma vez', async () => {
    const s = await scenario();
    await plano(s);
    const meta = await createGoal(s.ctx, { name: 'Viagem', targetCents: 900_000, priority: 0 });
    const aporte = await s.prever({ goalId: meta.id, amountCents: 60_000 });

    const antes = await s.livre();
    expect(antes.components.plannedOutflowCents).toBe(60_000);
    expect(antes.components.savingsRemainingCents).toBe(40_000);
    expect(antes.freeCents).toBe(SALDO - 100_000);

    await confirmOccurrence(s.ctx, {
      plannedItemId: aporte.id,
      date: '2026-03-25',
      amountCents: 60_000,
    });
    const depois = await s.livre();
    expect(depois.components.savingsRemainingCents).toBe(40_000);
    expect(depois.freeCents).toBe(antes.freeCents);
  });

  it('aporte só anotado não libera dinheiro: ele continua na conta', async () => {
    const s = await scenario();
    await plano(s);
    const meta = await createGoal(s.ctx, { name: 'Viagem', targetCents: 900_000, priority: 0 });
    await addGoalContribution(s.ctx, meta.id, { amountCents: 60_000, date: '2026-03-06' });

    expect((await s.livre()).freeCents).toBe(SALDO - 100_000);
  });

  it('percentual incide no que entrou, não no salário que ainda vem', async () => {
    const s = await scenario();
    await plano(s, { mode: 'PERCENT_OF_INCOME', amountCents: undefined, percent: 20 });
    await s.prever({ type: 'INCOME', startDate: '2026-03-30', amountCents: 500_000 });
    expect((await s.livre()).components.savingsRemainingCents).toBe(0);

    await s.lancar('INCOME', '2026-03-05', 200_000);
    const r = await s.livre();
    expect(r.components.savingsRemainingCents).toBe(40_000);
    expect(r.freeCents).toBe(SALDO + 200_000 - 40_000);
  });

  it('plano pausado ou que ainda não começou não reserva nada', async () => {
    const s = await scenario();
    await plano(s, { active: false });
    expect((await s.livre()).freeCents).toBe(SALDO);
    await plano(s, { startMonth: '2026-04' });
    expect((await s.livre()).freeCents).toBe(SALDO);
  });
});

// ----------------------------------------------------------- virada de mês

describe('UC-141 — a virada do mês', () => {
  it('no último dia vale o próprio mês; no seguinte, o mês novo e o atraso', async () => {
    const s = await scenario();
    await s.prever({ frequency: 'MONTHLY', startDate: '2026-03-31', amountCents: 10_000 });

    const fim = await s.livre('2026-03-31');
    expect(fim.period).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    expect(fim.components.plannedOutflowCents).toBe(10_000);
    expect(fim.overdueOutflowCents).toBe(0);

    // 31/03 ficou para trás sem confirmação, e abril cai no dia 30.
    const virou = await s.livre('2026-04-01');
    expect(virou.period).toEqual({ from: '2026-04-01', to: '2026-04-30' });
    expect(virou.components.plannedOutflowCents).toBe(20_000);
    expect(virou.overdueOutflowCents).toBe(10_000);
  });

  it('dezembro vira janeiro', async () => {
    const s = await scenario();
    await s.prever({ startDate: '2027-01-02', amountCents: 10_000 });

    expect((await s.livre('2026-12-31')).freeCents).toBe(SALDO);
    const janeiro = await s.livre('2027-01-01');
    expect(janeiro.period).toEqual({ from: '2027-01-01', to: '2027-01-31' });
    expect(janeiro.freeCents).toBe(SALDO - 10_000);
  });

  it('respeita o mês financeiro de quem olha', async () => {
    const s = await scenario();
    await updateProfile(s.ctx, s.userId, { settings: { monthStartDay: 5 } });
    await s.prever({ startDate: '2026-04-04', amountCents: 10_000 });
    await s.prever({ startDate: '2026-04-05', amountCents: 90_000 });

    // Dia 2 de abril ainda é o "março" de quem começa o mês no dia 5.
    const r = await s.livre('2026-04-02');
    expect(r.period).toEqual({ from: '2026-03-05', to: '2026-04-04' });
    expect(r.components.plannedOutflowCents).toBe(10_000);
  });
});

// ------------------------------------------------------------------ resumo

describe('UC-141 — no resumo do Início', () => {
  it('vem no contrato e é sempre sobre hoje, mesmo olhando outro mês', async () => {
    const s = await scenario();
    await s.lancar('EXPENSE', today(), 10_000, { status: 'PENDING' });

    const agora = await reportSummary(prisma, s.workspaceId, s.userId);
    const antigo = await reportSummary(
      prisma,
      s.workspaceId,
      s.userId,
      addMonths(today(), -3).slice(0, 7),
    );

    // A resposta de verdade obedece ao contrato que a tela vai consumir.
    expect(summaryResponseSchema.parse(agora)).toEqual(agora);

    const { start, end } = financialMonthRange(today());
    expect(agora.freeUntilMonthEnd.period).toEqual({ from: start, to: end });
    expect(agora.freeUntilMonthEnd.freeCents).toBe(SALDO - 10_000);
    expect(antigo.freeUntilMonthEnd).toEqual(agora.freeUntilMonthEnd);
  });
});
