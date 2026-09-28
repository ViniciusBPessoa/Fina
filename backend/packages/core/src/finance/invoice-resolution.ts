/**
 * A parte do cartão de que o caminho de escrita de transação depende (§9.6).
 *
 * Vive separada de `invoices.ts` por um motivo estrutural: `transactions.ts`
 * precisa resolver a fatura de uma compra, e `invoices.ts` precisa criar
 * transações (o pagamento, as parcelas). Os dois num arquivo só seriam um
 * ciclo de importação. Aqui fica o que os DOIS usam — resolver, somar, derivar
 * — e nada que escreva transação.
 */

import type { PrismaClient, PrismaTx } from '@fina/db';
import {
  computeInvoiceChain,
  resolveInvoiceRef,
  type InvoiceChainResult,
  type InvoiceSituation,
} from '@fina/domain';
import { today, uuidv7, type ISODate } from '@fina/utils';
import { ConflictError, NotFoundError } from '../ctx';
import { isUniqueViolation } from '../transaction';
import { fromDbDate, toDbDate } from './db-dates';

type Db = PrismaClient | PrismaTx;

export interface CardCycle {
  accountId: string;
  closingDay: number;
  dueDay: number;
  limitCents: number;
  paymentAccountId: string | null;
}

export async function cardCycleOf(db: Db, accountId: string): Promise<CardCycle | null> {
  const info = await db.creditCardInfo.findUnique({ where: { accountId } });
  return info ? { ...info } : null;
}

/**
 * Em qual fatura esta compra cai — criando-a se ainda não existir (UC-060).
 *
 * As datas vão CONGELADAS: `closingDate` e `dueDate` são gravadas agora e
 * nunca mais recalculadas. É o que sustenta o UC-032 — mudar o `closingDay` do
 * cartão depois não pode reescrever o passado de quem já recebeu a fatura.
 */
export async function resolveInvoiceFor(
  tx: PrismaTx,
  workspaceId: string,
  accountId: string,
  date: ISODate,
): Promise<string> {
  const cycle = await cardCycleOf(tx, accountId);
  if (!cycle) {
    throw new ConflictError(
      'Este cartão está sem dia de fechamento e vencimento. Edite a conta antes de lançar.',
      'CARD_WITHOUT_CYCLE',
    );
  }

  const ref = resolveInvoiceRef(cycle, date);
  const referenceMonth = toDbDate(`${ref.referenceMonth}-01`);

  const existing = await tx.invoice.findUnique({
    where: { accountId_referenceMonth: { accountId, referenceMonth } },
    select: { id: true },
  });
  if (existing) return existing.id;

  const id = uuidv7();
  try {
    await tx.invoice.create({
      data: {
        id,
        workspaceId,
        accountId,
        referenceMonth,
        closingDate: toDbDate(ref.closingDate),
        dueDate: toDbDate(ref.dueDate),
        status: 'OPEN',
      },
    });
    return id;
  } catch (error) {
    // Duas compras simultâneas no mesmo cartão disputam a criação da mesma
    // fatura. O unique `(accountId, referenceMonth)` decide quem ganha; quem
    // perdeu relê em vez de falhar, porque as duas compras são válidas.
    if (isUniqueViolation(error)) {
      const winner = await tx.invoice.findUnique({
        where: { accountId_referenceMonth: { accountId, referenceMonth } },
        select: { id: true },
      });
      if (winner) return winner.id;
    }
    throw error;
  }
}

// ------------------------------------------------------------- derivados

export interface InvoiceRow {
  id: string;
  accountId: string;
  referenceMonth: Date;
  closingDate: Date;
  dueDate: Date;
  status: 'OPEN' | 'CLOSED';
}

export interface InvoiceTotals {
  purchaseCents: number;
  refundCents: number;
  paymentsCents: number;
  transactionCount: number;
}

const EMPTY_TOTALS: InvoiceTotals = {
  purchaseCents: 0,
  refundCents: 0,
  paymentsCents: 0,
  transactionCount: 0,
};

/**
 * Os três somatórios do §8.4, agregados no Postgres.
 *
 * Os filtros são diferentes de propósito e é a diferença que importa:
 * **compras não filtram `status`** (uma compra `PENDING` já pertence à
 * fatura, mesmo sem ter saído da conta), e **pagamentos só somam `CLEARED`**
 * (pagamento agendado não quita nada).
 */
export async function totalsByInvoice(
  db: Db,
  workspaceId: string,
  invoiceIds: readonly string[],
): Promise<Map<string, InvoiceTotals>> {
  const totals = new Map<string, InvoiceTotals>(invoiceIds.map((id) => [id, { ...EMPTY_TOTALS }]));
  if (invoiceIds.length === 0) return totals;

  const [entries, payments] = await Promise.all([
    db.transaction.groupBy({
      by: ['invoiceId', 'type'],
      where: { workspaceId, invoiceId: { in: [...invoiceIds] }, deletedAt: null },
      _sum: { amountCents: true },
      _count: { _all: true },
    }),
    db.transaction.groupBy({
      by: ['paysInvoiceId'],
      where: {
        workspaceId,
        paysInvoiceId: { in: [...invoiceIds] },
        deletedAt: null,
        status: 'CLEARED',
      },
      _sum: { amountCents: true },
    }),
  ]);

  for (const row of entries) {
    if (!row.invoiceId) continue;
    const bucket = totals.get(row.invoiceId);
    if (!bucket) continue;

    const sum = row._sum.amountCents ?? 0;
    if (row.type === 'INCOME') bucket.refundCents += sum;
    else bucket.purchaseCents += sum;
    bucket.transactionCount += row._count._all;
  }

  for (const row of payments) {
    if (!row.paysInvoiceId) continue;
    const bucket = totals.get(row.paysInvoiceId);
    if (bucket) bucket.paymentsCents += row._sum.amountCents ?? 0;
  }

  return totals;
}

export interface ComputedInvoice extends InvoiceChainResult {
  accountId: string;
  referenceMonth: string;
  closingDate: ISODate;
  dueDate: ISODate;
  status: 'OPEN' | 'CLOSED';
  transactionCount: number;
}

/**
 * TODAS as faturas do cartão, calculadas em corrente, da mais antiga para a
 * mais nova.
 *
 * "Todas" e não "as N últimas" porque o saldo anterior é recursivo: três meses
 * pagando metade deixam uma dívida que cresce, e começar a corrente no meio
 * perderia o que veio antes. Um cartão acumula doze faturas por ano — ler a
 * série inteira é barato e é a única forma de o número fechar.
 */
export async function chainForAccount(
  db: Db,
  workspaceId: string,
  accountId: string,
): Promise<ComputedInvoice[]> {
  const invoices = await db.invoice.findMany({
    where: { workspaceId, accountId },
    orderBy: { referenceMonth: 'asc' },
    select: {
      id: true,
      accountId: true,
      referenceMonth: true,
      closingDate: true,
      dueDate: true,
      status: true,
    },
  });
  if (invoices.length === 0) return [];

  const totals = await totalsByInvoice(
    db,
    workspaceId,
    invoices.map((i) => i.id),
  );

  const chain = computeInvoiceChain(
    invoices.map((invoice) => {
      const t = totals.get(invoice.id) ?? EMPTY_TOTALS;
      return {
        id: invoice.id,
        closed: invoice.status === 'CLOSED',
        purchaseCents: t.purchaseCents,
        refundCents: t.refundCents,
        paymentsCents: t.paymentsCents,
      };
    }),
  );

  return chain.map((computed, index) => {
    const invoice = invoices[index]!;
    return {
      ...computed,
      accountId: invoice.accountId,
      referenceMonth: fromDbDate(invoice.referenceMonth).slice(0, 7),
      closingDate: fromDbDate(invoice.closingDate),
      dueDate: fromDbDate(invoice.dueDate),
      status: invoice.status,
      transactionCount: (totals.get(invoice.id) ?? EMPTY_TOTALS).transactionCount,
    };
  });
}

/** A situação derivada de UMA fatura, com a corrente inteira por trás. */
export async function situationOf(
  db: Db,
  workspaceId: string,
  invoiceId: string,
): Promise<{ situation: InvoiceSituation; computed: ComputedInvoice } | null> {
  const invoice = await db.invoice.findFirst({
    where: { id: invoiceId, workspaceId },
    select: { accountId: true },
  });
  if (!invoice) return null;

  const chain = await chainForAccount(db, workspaceId, invoice.accountId);
  const computed = chain.find((c) => c.id === invoiceId);
  return computed ? { situation: computed.situation, computed } : null;
}

/**
 * UC-071. Fatura paga não aceita edição nem exclusão do que está dentro dela.
 *
 * A mensagem carrega a saída, e não só a recusa: quem chegou aqui quer
 * corrigir alguma coisa, e "409" sozinho não diz que existe um caminho. O
 * caminho é remover o pagamento (UC-070), corrigir e pagar de novo — e ele
 * funciona justamente porque "paga" nunca foi gravado.
 */
export async function assertInvoiceUnlocked(
  db: Db,
  workspaceId: string,
  invoiceId: string | null | undefined,
): Promise<void> {
  if (!invoiceId) return;

  const state = await situationOf(db, workspaceId, invoiceId);
  if (state?.situation === 'PAID') {
    throw new ConflictError(
      'Esta fatura já está paga. Para corrigir, remova o pagamento, ajuste o lançamento e pague de novo.',
      'INVOICE_PAID',
    );
  }
}

export async function loadInvoice(
  db: Db,
  workspaceId: string,
  invoiceId: string,
): Promise<InvoiceRow> {
  const invoice = await db.invoice.findFirst({
    where: { id: invoiceId, workspaceId },
    select: {
      id: true,
      accountId: true,
      referenceMonth: true,
      closingDate: true,
      dueDate: true,
      status: true,
    },
  });
  if (!invoice) throw new NotFoundError('Fatura');
  return invoice;
}

/** A fatura em que uma compra feita HOJE cairia — sem criar nada. */
export function currentReferenceMonth(cycle: { closingDay: number; dueDay: number }): string {
  return resolveInvoiceRef(cycle, today()).referenceMonth;
}
