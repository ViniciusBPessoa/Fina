/**
 * UC-141: "Livre até o fim do mês" — quanto dá para gastar sem fazer conta.
 *
 * Este arquivo só LÊ e escolhe por qual porta cada real entra; a soma e as
 * regras de sinal são do `domain` (`computeFreeUntilMonthEnd`). O que evita a
 * contagem dupla está todo aqui, na escolha do que fica de fora:
 *
 *   · **previsto confirmado** — `expand` o devolve como `REALIZED`, e só
 *     `PENDING` entra. O lançamento dele já está no saldo, nos pendentes ou na
 *     fatura.
 *   · **previsto no cartão** — conta como previsto enquanto não é confirmado.
 *     Confirmado, vira compra e passa a contar na fatura.
 *   · **pagamento de fatura** — efetivado, já saiu do saldo e abateu a dívida.
 *     Agendado, é ignorado: a dívida que ele vai quitar já foi descontada.
 *   · **transferência** — entre conta corrente e carteira não muda nada. Para
 *     fora delas é saída, e se foi para a poupança abate o plano.
 *
 * O número é sempre sobre AGORA: o período é o mês financeiro que contém hoje,
 * mesmo quando a tela navega por outro mês. "Quanto posso gastar até o fim de
 * março passado" não é uma pergunta.
 */

import type { FreeEntry, FreeUntilMonthEnd } from '@fina/contracts';
import {
  cardDebt,
  computeFreeUntilMonthEnd,
  resolveInvoiceRef,
  savingsTargetFor,
  type MonthSavings,
  type PendingEntry,
  type PlannedEntry,
} from '@fina/domain';
import type { PrismaClient } from '@fina/db';
import { financialMonthRange, isAfter, isBefore, today, type ISODate } from '@fina/utils';
import { readSettings } from '../auth/profile';
import { listAccounts } from './accounts';
import { fromDbDate, toDbDate } from './db-dates';
import { getSavingsPlan } from './forecast';
import { cardCycleOf, chainForAccount } from './invoice-resolution';
import { expandSinceFirst } from './planned-occurrences';

interface Period {
  from: ISODate;
  to: ISODate;
}

/** O que a conta soma, mais o que a tela precisa para dizer de onde veio. */
interface Origin {
  name: string;
  plannedItemId: string | null;
  plannedDate: ISODate | null;
  transactionId: string | null;
}

/** O mês financeiro que contém `reference` — não o mês do calendário. */
async function periodContaining(
  prisma: PrismaClient,
  userId: string,
  reference: ISODate,
): Promise<Period> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { settings: true } });
  const { monthStartDay } = readSettings(user?.settings);
  const range = financialMonthRange(reference, monthStartDay);
  return { from: range.start, to: range.end };
}

/** As ocorrências não confirmadas até o fim do mês, inclusive as atrasadas. */
async function plannedEntries(
  prisma: PrismaClient,
  workspaceId: string,
  period: Period,
  spendableIds: ReadonlySet<string>,
  cardIds: ReadonlySet<string>,
): Promise<Array<PlannedEntry & Origin>> {
  const { items, byItem } = await expandSinceFirst(prisma, workspaceId, period.from, period.to);

  return items.flatMap((item) => {
    // Despesa conta na conta corrente, na carteira e no cartão. Previsto que
    // sai da poupança não mexe no que está livre.
    const relevant =
      spendableIds.has(item.accountId) || (item.type === 'EXPENSE' && cardIds.has(item.accountId));
    if (!relevant) return [];

    return (byItem.get(item.id) ?? [])
      .filter((occurrence) => occurrence.status === 'PENDING')
      .map((occurrence) => ({
        date: occurrence.date,
        direction: item.type === 'INCOME' ? ('IN' as const) : ('OUT' as const),
        amountCents: occurrence.amountCents,
        estimated: occurrence.estimated,
        savesForGoal: item.goalId !== null,
        name: item.name,
        plannedItemId: item.id,
        plannedDate: occurrence.occurrenceDate,
        transactionId: null,
      }));
  });
}

/**
 * Os lançamentos pendentes da conta corrente e da carteira.
 *
 * Compra pendente no cartão não vem por aqui: ela já pertence à fatura, que
 * não filtra status (§8.4).
 */
async function pendingEntries(
  prisma: PrismaClient,
  workspaceId: string,
  period: Period,
  spendable: ReadonlyMap<string, ISODate>,
  cardIds: ReadonlySet<string>,
): Promise<Array<PendingEntry & Origin>> {
  const rows = await prisma.transaction.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      status: 'PENDING',
      accountId: { in: [...spendable.keys()] },
      date: { lte: toDbDate(period.to) },
    },
    select: {
      id: true,
      description: true,
      type: true,
      date: true,
      amountCents: true,
      accountId: true,
      toAccountId: true,
    },
  });

  const entries: Array<PendingEntry & Origin> = [];
  for (const row of rows) {
    const date = fromDbDate(row.date);
    // O corte do §8.6: anterior ao saldo inicial, o saldo já o contém.
    if (date < spendable.get(row.accountId)!) continue;

    if (row.type === 'TRANSFER') {
      const target = row.toAccountId ?? '';
      if (spendable.has(target) || cardIds.has(target)) continue;
    }

    entries.push({
      date,
      direction: row.type === 'INCOME' ? 'IN' : 'OUT',
      amountCents: row.amountCents,
      name: row.description,
      plannedItemId: null,
      plannedDate: null,
      transactionId: row.id,
    });
  }
  return entries;
}

/**
 * A dívida de um cartão, sem as parcelas das faturas futuras.
 *
 * O corte é pela FATURA, e não pela data da compra: a fatura em que uma compra
 * de hoje cairia entra inteira, mesmo vencendo no mês que vem. Das faturas
 * depois dela entra só o que não é parcela a vencer:
 *
 *   · compra com data até hoje — acontece quando o `closingDay` mudou e a
 *     compra ficou na fatura do ciclo antigo (UC-032);
 *   · compra avulsa já lançada para antes do fim do mês.
 */
async function debtOfCard(
  prisma: PrismaClient,
  workspaceId: string,
  accountId: string,
  period: Period,
  reference: ISODate,
): Promise<number> {
  const [cycle, chain, loose] = await Promise.all([
    cardCycleOf(prisma, accountId),
    chainForAccount(prisma, workspaceId, accountId),
    prisma.transaction.aggregate({
      where: {
        workspaceId,
        deletedAt: null,
        type: 'TRANSFER',
        status: 'CLEARED',
        toAccountId: accountId,
        paysInvoiceId: null,
      },
      _sum: { amountCents: true },
    }),
  ]);

  const currentMonth = cycle
    ? resolveInvoiceRef(cycle, reference).referenceMonth
    : reference.slice(0, 7);
  const isDue = (invoice: { referenceMonth: string; closingDate: ISODate }): boolean =>
    invoice.referenceMonth <= currentMonth || invoice.closingDate < reference;

  const due = chain.filter(isDue);
  const future = chain.filter((invoice) => !isDue(invoice));

  const alreadyBought = new Map<string, number>();
  if (future.length > 0) {
    const rows = await prisma.transaction.groupBy({
      by: ['invoiceId', 'type'],
      where: {
        workspaceId,
        deletedAt: null,
        invoiceId: { in: future.map((invoice) => invoice.id) },
        OR: [
          { date: { lte: toDbDate(reference) } },
          { installmentGroupId: null, date: { lte: toDbDate(period.to) } },
        ],
      },
      _sum: { amountCents: true },
    });
    for (const row of rows) {
      if (!row.invoiceId) continue;
      const cents = row._sum.amountCents ?? 0;
      const signed = row.type === 'INCOME' ? -cents : cents;
      alreadyBought.set(row.invoiceId, (alreadyBought.get(row.invoiceId) ?? 0) + signed);
    }
  }

  return cardDebt(
    [
      ...due,
      ...future.map((invoice) => {
        const purchasesCents = Math.max(0, alreadyBought.get(invoice.id) ?? 0);
        // Pagamento adiantado de fatura futura quita só o que é dela.
        return {
          purchasesCents,
          paymentsCents: Math.min(purchasesCents, invoice.paymentsCents),
        };
      }),
    ],
    loose._sum.amountCents ?? 0,
  );
}

/**
 * Quanto o plano pede no mês e quanto já foi para a poupança.
 *
 * O plano guarda a intenção, não o que foi guardado. "Guardado" aqui é
 * dinheiro que SAIU da conta corrente ou da carteira: transferência para
 * poupança ou investimento, ou despesa ligada a uma meta, que é como o
 * planejamento representa o aporte previsto (§8.4). O aporte anotado na meta
 * sem lançamento não conta — o dinheiro continua na conta, e abatê-lo do plano
 * o mostraria como livre.
 *
 * O pendente conta junto porque já foi descontado como saída pendente.
 */
async function monthSavings(
  prisma: PrismaClient,
  workspaceId: string,
  period: Period,
  accounts: { spendableIds: string[]; cardIds: string[]; savingsIds: string[]; ownIds: string[] },
): Promise<MonthSavings> {
  const plan = await getSavingsPlan(prisma, workspaceId);
  if (!plan?.active) return { targetCents: 0, movedCents: 0, returnedCents: 0 };

  const inPeriod = {
    workspaceId,
    deletedAt: null,
    date: { gte: toDbDate(period.from), lte: toDbDate(period.to) },
  };

  const [transferred, contributed, returned, income] = await Promise.all([
    prisma.transaction.aggregate({
      where: {
        ...inPeriod,
        type: 'TRANSFER',
        accountId: { in: accounts.spendableIds },
        toAccountId: { in: accounts.savingsIds },
      },
      _sum: { amountCents: true },
    }),
    prisma.goalContribution.aggregate({
      where: {
        transaction: {
          ...inPeriod,
          type: 'EXPENSE',
          accountId: { in: [...accounts.spendableIds, ...accounts.cardIds] },
        },
      },
      _sum: { amountCents: true },
    }),
    prisma.transaction.aggregate({
      where: {
        ...inPeriod,
        type: 'TRANSFER',
        status: 'CLEARED',
        accountId: { in: accounts.savingsIds },
        toAccountId: { in: accounts.spendableIds },
      },
      _sum: { amountCents: true },
    }),
    // A renda que JÁ entrou, e não a prevista: se o salário futuro contasse
    // aqui, cadastrá-lo diminuiria o que está livre hoje. Estorno de cartão é
    // INCOME na conta do cartão e não é renda, por isso só as outras contas.
    prisma.transaction.aggregate({
      where: {
        ...inPeriod,
        type: 'INCOME',
        status: 'CLEARED',
        accountId: { in: accounts.ownIds },
      },
      _sum: { amountCents: true },
    }),
  ]);

  return {
    targetCents: savingsTargetFor(plan, period.from.slice(0, 7), income._sum.amountCents ?? 0),
    movedCents: (transferred._sum.amountCents ?? 0) + (contributed._sum.amountCents ?? 0),
    returnedCents: returned._sum.amountCents ?? 0,
  };
}

/**
 * As linhas de uma direção, por data. O recorte e o "sem estimativa" são os
 * mesmos do `domain`: a lista precisa somar exatamente a parcela que explica.
 */
function entriesOf(
  direction: 'IN' | 'OUT',
  pending: ReadonlyArray<PendingEntry & Origin>,
  planned: ReadonlyArray<PlannedEntry & Origin>,
  period: Period,
  reference: ISODate,
): FreeEntry[] {
  return [...pending.map((entry) => ({ ...entry, estimated: false })), ...planned]
    .filter((entry) => entry.direction === direction && !isAfter(entry.date, period.to))
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))
    .map((entry) => ({
      name: entry.name,
      date: entry.date,
      amountCents: entry.estimated && entry.amountCents === 0 ? null : entry.amountCents,
      estimated: entry.estimated,
      overdue: isBefore(entry.date, reference),
      plannedItemId: entry.plannedItemId,
      plannedDate: entry.plannedDate,
      transactionId: entry.transactionId,
    }));
}

/** UC-141. `reference` só muda nos testes. */
export async function freeUntilMonthEnd(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  reference: ISODate = today(),
): Promise<FreeUntilMonthEnd> {
  const [period, { accounts }] = await Promise.all([
    periodContaining(prisma, userId, reference),
    listAccounts(prisma, workspaceId, { includeArchived: true }),
  ]);

  // `includeInTotal` desmarcado é conta que a pessoa acompanha mas não é dela
  // (§7.4): nem o saldo nem as contas a pagar de lá entram.
  const own = accounts.filter((account) => account.includeInTotal);
  const spendable = own.filter((a) => a.type === 'CHECKING' || a.type === 'CASH');
  const cards = own.filter((a) => a.type === 'CREDIT_CARD');
  const spendableDates = new Map(spendable.map((a) => [a.id, a.initialBalanceDate]));
  const cardIds = new Set(cards.map((a) => a.id));

  const [pending, planned, debts, savings] = await Promise.all([
    pendingEntries(prisma, workspaceId, period, spendableDates, cardIds),
    plannedEntries(prisma, workspaceId, period, new Set(spendableDates.keys()), cardIds),
    Promise.all(cards.map((card) => debtOfCard(prisma, workspaceId, card.id, period, reference))),
    monthSavings(prisma, workspaceId, period, {
      spendableIds: spendable.map((a) => a.id),
      cardIds: [...cardIds],
      savingsIds: accounts
        .filter((a) => a.type === 'SAVINGS' || a.type === 'INVESTMENT')
        .map((a) => a.id),
      ownIds: own.filter((a) => a.type !== 'CREDIT_CARD').map((a) => a.id),
    }),
  ]);

  return {
    period,
    ...computeFreeUntilMonthEnd({
      today: reference,
      period,
      balanceCents: spendable.reduce((total, account) => total + account.balanceCents, 0),
      pending,
      planned,
      cardDebtCents: debts.reduce((total, debt) => total + debt, 0),
      savings,
    }),
    details: {
      accounts: spendable.map((account) => ({
        accountId: account.id,
        name: account.name,
        balanceCents: account.balanceCents,
      })),
      outflows: entriesOf('OUT', pending, planned, period, reference),
      incomes: entriesOf('IN', pending, planned, period, reference),
      cards: cards.map((card, index) => ({
        accountId: card.id,
        name: card.name,
        debtCents: debts[index] ?? 0,
      })),
      savingsTargetCents: savings.targetCents,
    },
  };
}
