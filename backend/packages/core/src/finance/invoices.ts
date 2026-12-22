/**
 * Faturas e cartões (UC-065 a UC-073).
 *
 * Nenhuma função deste arquivo grava um total, uma situação ou um saldo
 * remanescente. Tudo isso é derivado na leitura, sempre, e é por isso que
 * `removeInvoicePayment` (UC-070) é um `DELETE` de uma transação e mais nada:
 * a fatura volta a ser `PARTIAL` e o que sobrou reaparece na fatura seguinte
 * sem nenhuma escrita de correção. Se qualquer desses números estivesse
 * gravado, remover um pagamento exigiria recalcular a corrente inteira para a
 * frente — e um erro nesse recálculo sumiria com dinheiro.
 */

import type {
  CreditCard,
  CreditCardListResponse,
  InvoiceDetail,
  InvoiceListResponse,
  InvoiceSummary,
  PayInvoiceInput,
  PayInvoiceResult,
} from '@fina/contracts';
import { availableLimit } from '@fina/domain';
import { InvoiceClosed, InvoiceDueSoon, subjectOf } from '@fina/events';
import type { PrismaClient } from '@fina/db';
import { addDays, today } from '@fina/utils';
import { ConflictError, NotFoundError, ValidationError, requireWorkspace, type Ctx } from '../ctx';
import { withTransaction } from '../transaction';
import { audit } from '../audit';
import { outbox } from '../outbox';
import { toDbDate } from './db-dates';
import {
  cardCycleOf,
  chainForAccount,
  currentReferenceMonth,
  loadInvoice,
  situationOf,
  type ComputedInvoice,
} from './invoice-resolution';
import { createTransaction, deleteTransaction, readTransactionsBy } from './transactions';

function toSummary(computed: ComputedInvoice, accountName: string): InvoiceSummary {
  return {
    id: computed.id,
    accountId: computed.accountId,
    accountName,
    referenceMonth: computed.referenceMonth,
    closingDate: computed.closingDate,
    dueDate: computed.dueDate,
    status: computed.status,
    situation: computed.situation,
    purchasesCents: computed.purchasesCents,
    previousBalanceCents: computed.previousBalanceCents,
    totalDueCents: computed.totalDueCents,
    paymentsCents: computed.paymentsCents,
    remainingCents: computed.remainingCents,
    transactionCount: computed.transactionCount,
  };
}

async function cardAccount(
  prisma: PrismaClient,
  workspaceId: string,
  accountId: string,
): Promise<{ id: string; name: string; color: string | null; icon: string | null }> {
  const account = await prisma.account.findFirst({
    where: { id: accountId, workspaceId, deletedAt: null, type: 'CREDIT_CARD' },
    select: { id: true, name: true, color: true, icon: true },
  });
  if (!account) throw new NotFoundError('Cartão');
  return account;
}

/** UC-065. As `limit` faturas mais recentes — a corrente é calculada inteira. */
export async function listInvoices(
  prisma: PrismaClient,
  workspaceId: string,
  accountId: string,
  limit: number,
): Promise<InvoiceListResponse> {
  const account = await cardAccount(prisma, workspaceId, accountId);
  const chain = await chainForAccount(prisma, workspaceId, accountId);

  return {
    invoices: chain
      .slice(-limit)
      .reverse()
      .map((c) => toSummary(c, account.name)),
  };
}

/** UC-066. */
export async function getInvoice(
  prisma: PrismaClient,
  workspaceId: string,
  invoiceId: string,
): Promise<InvoiceDetail> {
  const invoice = await loadInvoice(prisma, workspaceId, invoiceId);
  const account = await cardAccount(prisma, workspaceId, invoice.accountId);

  const chain = await chainForAccount(prisma, workspaceId, invoice.accountId);
  const computed = chain.find((c) => c.id === invoiceId);
  if (!computed) throw new NotFoundError('Fatura');

  const [entries, payments] = await Promise.all([
    readTransactionsBy(prisma, { workspaceId, deletedAt: null, invoiceId }),
    readTransactionsBy(prisma, { workspaceId, deletedAt: null, paysInvoiceId: invoiceId }),
  ]);

  return { ...toSummary(computed, account.name), transactions: entries, payments };
}

// --------------------------------------------------------------------- cartão

/**
 * UC-072. Quanto ainda dá para gastar.
 *
 * O uso do limite é a soma de duas coisas distintas: o que já foi faturado e
 * ainda não foi pago, e o que foi comprado depois do último fechamento. A
 * primeira sai do `remainingCents` da fatura fechada MAIS RECENTE — e não da
 * soma de todas as fechadas, porque o que sobra de uma já entra como saldo
 * anterior da seguinte. Somar as duas contaria a mesma dívida duas vezes.
 */
function usageOf(chain: readonly ComputedInvoice[]): {
  openInvoicesCents: number;
  unbilledCents: number;
} {
  let openInvoicesCents = 0;
  let unbilledCents = 0;

  for (const invoice of chain) {
    if (invoice.status === 'CLOSED') openInvoicesCents = invoice.remainingCents;
    // Menos os pagamentos: pagar a fatura ANTES de ela fechar (o adiantamento
    // que todo banco digital permite) libera limite na hora. Somando só as
    // compras, o dinheiro adiantado sumia — e uma fatura que o cron ainda não
    // fechou, mas já foi paga, aparecia inteira como limite usado.
    else unbilledCents += invoice.purchasesCents - invoice.paymentsCents;
  }

  return { openInvoicesCents, unbilledCents: Math.max(0, unbilledCents) };
}

async function buildCard(
  prisma: PrismaClient,
  workspaceId: string,
  account: { id: string; name: string; color: string | null; icon: string | null },
  paymentNames: Map<string, string>,
): Promise<CreditCard | null> {
  const cycle = await cardCycleOf(prisma, account.id);
  if (!cycle) return null;

  const chain = await chainForAccount(prisma, workspaceId, account.id);
  const usage = usageOf(chain);
  const limit = availableLimit(cycle.limitCents, usage);

  const reference = currentReferenceMonth(cycle);
  const current = chain.find((c) => c.referenceMonth === reference) ?? null;

  return {
    accountId: account.id,
    name: account.name,
    color: account.color,
    icon: account.icon,
    closingDay: cycle.closingDay,
    dueDay: cycle.dueDay,
    limitCents: cycle.limitCents,
    paymentAccountId: cycle.paymentAccountId,
    paymentAccountName: cycle.paymentAccountId
      ? (paymentNames.get(cycle.paymentAccountId) ?? null)
      : null,
    usedCents: limit.usedCents,
    availableCents: limit.availableCents,
    percentUsed: limit.percentUsed,
    ...usage,
    currentInvoice: current ? toSummary(current, account.name) : null,
  };
}

export async function listCreditCards(
  prisma: PrismaClient,
  workspaceId: string,
): Promise<CreditCardListResponse> {
  const accounts = await prisma.account.findMany({
    where: { workspaceId, deletedAt: null, type: 'CREDIT_CARD' },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, color: true, icon: true },
  });

  const names = await accountNames(prisma, workspaceId);
  const cards = await Promise.all(
    accounts.map((account) => buildCard(prisma, workspaceId, account, names)),
  );

  return { cards: cards.filter((c): c is CreditCard => c !== null) };
}

export async function getCreditCard(
  prisma: PrismaClient,
  workspaceId: string,
  accountId: string,
): Promise<CreditCard> {
  const account = await cardAccount(prisma, workspaceId, accountId);
  const names = await accountNames(prisma, workspaceId);
  const card = await buildCard(prisma, workspaceId, account, names);

  if (!card) {
    throw new ConflictError(
      'Este cartão está sem dia de fechamento e vencimento. Edite a conta para completá-lo.',
      'CARD_WITHOUT_CYCLE',
    );
  }
  return card;
}

async function accountNames(
  prisma: PrismaClient,
  workspaceId: string,
): Promise<Map<string, string>> {
  const rows = await prisma.account.findMany({
    where: { workspaceId, deletedAt: null },
    select: { id: true, name: true },
  });
  return new Map(rows.map((r) => [r.id, r.name]));
}

// ------------------------------------------------------------------ pagamento

/**
 * UC-068 e UC-069.
 *
 * O pagamento é uma TRANSFERÊNCIA da conta de pagamento para a conta do
 * cartão, criada pelo caminho normal de escrita — com auditoria, outbox e as
 * validações de conta. O único campo que a API não aceita no corpo é o
 * `paysInvoiceId`, que vem daqui.
 *
 * Nada além da transferência é gravado. "Paga", "parcial" e o remanescente
 * aparecem na próxima leitura porque são derivados.
 */
export async function payInvoice(
  ctx: Ctx,
  invoiceId: string,
  input: PayInvoiceInput,
): Promise<PayInvoiceResult> {
  const workspaceId = requireWorkspace(ctx);

  const invoice = await loadInvoice(ctx.prisma, workspaceId, invoiceId);
  const cycle = await cardCycleOf(ctx.prisma, invoice.accountId);

  const fromAccountId = input.accountId ?? cycle?.paymentAccountId ?? null;
  if (!fromAccountId) {
    throw new ValidationError(
      'Escolha de qual conta o pagamento sai, ou cadastre uma conta de pagamento no cartão.',
      'PAYMENT_ACCOUNT_REQUIRED',
    );
  }
  if (fromAccountId === invoice.accountId) {
    throw new ValidationError(
      'A fatura não pode ser paga pelo próprio cartão',
      'PAYMENT_ACCOUNT_IS_THE_CARD',
    );
  }

  const created = await createTransaction(
    ctx,
    {
      type: 'TRANSFER',
      status: input.status,
      date: input.date,
      amountCents: input.amountCents,
      description: `Pagamento da fatura ${monthLabel(invoice.referenceMonth)}`,
      notes: input.notes ?? null,
      accountId: fromAccountId,
      toAccountId: invoice.accountId,
      categoryId: null,
      tagIds: [],
    },
    { paysInvoiceId: invoiceId },
  );

  const state = await situationOf(ctx.prisma, workspaceId, invoiceId);
  if (!state) throw new NotFoundError('Fatura');

  return {
    transactionId: created.id,
    invoice: {
      purchasesCents: state.computed.purchasesCents,
      previousBalanceCents: state.computed.previousBalanceCents,
      totalDueCents: state.computed.totalDueCents,
      paymentsCents: state.computed.paymentsCents,
      remainingCents: state.computed.remainingCents,
      situation: state.situation,
    },
  };
}

function monthLabel(referenceMonth: Date): string {
  return referenceMonth.toISOString().slice(0, 7);
}

/**
 * UC-070. Desfazer um pagamento é apagar a transferência — e só.
 *
 * O `DELETE` passa pelo caminho normal, com auditoria e evento. A situação da
 * fatura e o saldo carregado pela seguinte se recalculam sozinhos na próxima
 * leitura: nenhum dos dois foi gravado em lugar nenhum.
 */
export async function removeInvoicePayment(
  ctx: Ctx,
  invoiceId: string,
  transactionId: string,
): Promise<void> {
  const workspaceId = requireWorkspace(ctx);

  const payment = await ctx.prisma.transaction.findFirst({
    where: { id: transactionId, workspaceId, paysInvoiceId: invoiceId, deletedAt: null },
    select: { id: true },
  });
  // 404 e não 409: um pagamento que aponta para OUTRA fatura não é
  // "conflito", é um recurso que não existe neste endereço.
  if (!payment) throw new NotFoundError('Pagamento desta fatura');

  await deleteTransaction(ctx, transactionId);
}

// ---------------------------------------------------------------------- crons

export interface CloseInvoicesResult {
  closed: number;
  invoiceIds: string[];
}

/**
 * UC-067, cron diário 00:10: fatura `OPEN` cujo fechamento já passou vira
 * `CLOSED`.
 *
 * `closingDate < hoje` e não `<= hoje`: a compra feita NO dia do fechamento
 * ainda entra nesta fatura (UC-060). Fechar no próprio dia cortaria as compras
 * do dia — e o cron roda às 00:10, quando o dia mal começou.
 *
 * Isto é a única coisa que o fechamento faz. "Paga" continua sendo derivada.
 */
export async function closeInvoices(ctx: Ctx, reference = today()): Promise<CloseInvoicesResult> {
  const due = await ctx.prisma.invoice.findMany({
    where: { status: 'OPEN', closingDate: { lt: toDbDate(reference) } },
    select: {
      id: true,
      workspaceId: true,
      accountId: true,
      account: { select: { name: true } },
    },
  });
  if (due.length === 0) return { closed: 0, invoiceIds: [] };

  const invoiceIds: string[] = [];

  for (const invoice of due) {
    const scoped = { ...ctx, workspaceId: invoice.workspaceId };

    await withTransaction(scoped, async ({ tx }) => {
      const updated = await tx.invoice.updateMany({
        where: { id: invoice.id, status: 'OPEN' },
        data: { status: 'CLOSED' },
      });
      // Zero linhas = outra réplica fechou primeiro. Não é erro, e publicar
      // assim mesmo daria duas notificações da mesma fatura.
      if (updated.count === 0) return;

      await audit(
        tx,
        scoped,
        'Invoice',
        invoice.id,
        'UPDATE',
        { status: 'OPEN' },
        {
          status: 'CLOSED',
        },
      );

      // A corrente é lida DENTRO da transação, e já com a fatura fechada: é o
      // total que a notificação vai anunciar, e ele só existe depois do
      // `UPDATE` acima. O evento na mesma transação é o §9.3 — fechar sem
      // avisar seria pior que não fechar.
      const chain = await chainForAccount(tx, invoice.workspaceId, invoice.accountId);
      const computed = chain.find((c) => c.id === invoice.id);
      // Fechada com atraso, já vencida e já paga: não há o que avisar. É o caso
      // do computador que ficou meses desligado e fecha várias de uma vez.
      const settled = computed?.situation === 'PAID' && computed.dueDate < reference;
      if (computed && !settled) {
        await outbox(
          tx,
          InvoiceClosed,
          {
            invoiceId: invoice.id,
            accountId: invoice.accountId,
            accountName: invoice.account.name,
            referenceMonth: computed.referenceMonth,
            dueDate: computed.dueDate,
            totalDueCents: computed.totalDueCents,
            remainingCents: computed.remainingCents,
            situation: computed.situation,
          },
          scoped,
        );
      }

      invoiceIds.push(invoice.id);
    });
  }

  return { closed: invoiceIds.length, invoiceIds };
}

/**
 * UC-073, cron diário 09:00: aviso das faturas que vencem em `days` dias.
 *
 * Quem já pagou NÃO recebe: "sua fatura vence em 3 dias" para quem quitou
 * ontem é o tipo de aviso que ensina a ignorar os avisos. É por isso que a
 * situação derivada é calculada antes de publicar.
 *
 * A repetição é barrada olhando o próprio `Outbox` do dia, e não uma tabela
 * nova: o cron roda uma vez por dia e o `dueDate` casa com um único dia, então
 * a única repetição possível é um retry — e ela morre aqui.
 */
export async function publishInvoicesDueSoon(
  ctx: Ctx,
  days = 3,
  reference = today(),
): Promise<{ published: number }> {
  const dueOn = addDays(reference, days);
  const notices = await invoiceNotices(ctx.prisma, { dueOn });

  let published = 0;
  for (const notice of notices) {
    if (notice.situation === 'PAID') continue;

    const scoped = { ...ctx, workspaceId: notice.workspaceId };
    const subject = subjectOf(InvoiceDueSoon, { workspaceId: notice.workspaceId });

    await withTransaction(scoped, async ({ tx }) => {
      const sentToday = await tx.outbox.findMany({
        where: { subject, createdAt: { gte: toDbDate(reference) } },
        select: { payload: true },
      });
      const already = sentToday.some((row) => {
        const envelope = row.payload as { data?: { invoiceId?: string } } | null;
        return envelope?.data?.invoiceId === notice.invoiceId;
      });
      if (already) return;

      await outbox(
        tx,
        InvoiceDueSoon,
        {
          invoiceId: notice.invoiceId,
          accountId: notice.accountId,
          accountName: notice.accountName,
          referenceMonth: notice.referenceMonth,
          dueDate: notice.dueDate,
          totalDueCents: notice.totalDueCents,
          remainingCents: notice.remainingCents,
          situation: notice.situation as 'OPEN' | 'CLOSED' | 'PARTIAL' | 'PAID',
          daysUntilDue: days,
        },
        scoped,
      );
      published += 1;
    });
  }

  return { published };
}

export interface InvoiceNotice {
  invoiceId: string;
  workspaceId: string;
  accountId: string;
  accountName: string;
  referenceMonth: string;
  dueDate: string;
  totalDueCents: number;
  remainingCents: number;
  situation: string;
}

/**
 * As faturas que o worker precisa anunciar, já com os derivados prontos.
 *
 * Serve aos dois crons: o de fechamento (UC-067) manda os ids que acabou de
 * fechar, e o de vencimento (UC-073) pede as que vencem em N dias. A situação
 * vem calculada porque é ela que decide se o aviso de vencimento sai: quem já
 * pagou não pode receber "sua fatura vence em 3 dias".
 */
export async function invoiceNotices(
  prisma: PrismaClient,
  where: { invoiceIds?: string[]; dueOn?: string },
): Promise<InvoiceNotice[]> {
  const invoices = await prisma.invoice.findMany({
    where: {
      ...(where.invoiceIds ? { id: { in: where.invoiceIds } } : {}),
      ...(where.dueOn ? { dueDate: toDbDate(where.dueOn) } : {}),
    },
    select: {
      id: true,
      workspaceId: true,
      accountId: true,
      account: { select: { name: true, deletedAt: true } },
    },
  });

  const notices: InvoiceNotice[] = [];
  // Agrupado por cartão: a corrente é por conta, e um workspace com três
  // cartões faria três leituras em vez de uma por fatura.
  const byAccount = new Map<string, { workspaceId: string; accountId: string }>();
  for (const invoice of invoices) {
    if (invoice.account.deletedAt) continue;
    byAccount.set(invoice.accountId, {
      workspaceId: invoice.workspaceId,
      accountId: invoice.accountId,
    });
  }

  const wanted = new Set(invoices.map((i) => i.id));
  const nameById = new Map(invoices.map((i) => [i.accountId, i.account.name]));

  for (const { workspaceId, accountId } of byAccount.values()) {
    const chain = await chainForAccount(prisma, workspaceId, accountId);
    for (const computed of chain) {
      if (!wanted.has(computed.id)) continue;
      notices.push({
        invoiceId: computed.id,
        workspaceId,
        accountId,
        accountName: nameById.get(accountId) ?? 'Cartão',
        referenceMonth: computed.referenceMonth,
        dueDate: computed.dueDate,
        totalDueCents: computed.totalDueCents,
        remainingCents: computed.remainingCents,
        situation: computed.situation,
      });
    }
  }

  return notices;
}
