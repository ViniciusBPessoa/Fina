/**
 * UC-030 a UC-037: contas, saldo, patrimônio e reconciliação.
 *
 * O saldo é calculado na LEITURA, nunca gravado (§8.6). Guardar um saldo
 * denormalizado significaria ter que corrigi-lo em toda edição, exclusão,
 * restauração e importação — e qualquer caminho esquecido produziria um número
 * errado que ninguém notaria até a conciliação do mês.
 *
 * O preço disso é uma agregação por leitura. Ela acontece em UMA consulta para
 * todas as contas do workspace, e o sinal final passa por `balanceFromBuckets`
 * do `domain`: o SQL agrupa, o domínio decide o sinal.
 */

import type {
  Account,
  AccountsResponse,
  CreateAccountInput,
  ReconcileAccountInput,
  UpdateAccountInput,
} from '@fina/contracts';
import {
  balanceFromBuckets,
  buildBalanceHistory,
  netWorth,
  type BalanceMovement,
  type BalancePoint,
} from '@fina/domain';
import type { PrismaClient, PrismaTx } from '@fina/db';
import { addDays, today, uuidv7, type ISODate } from '@fina/utils';
import { audit } from '../audit';
import { ConflictError, NotFoundError, ValidationError, requireWorkspace, type Ctx } from '../ctx';
import { isForeignKeyViolation, withTransaction } from '../transaction';
import { fromDbDate, toDbDate } from './db-dates';
import { emitTransactionEvent } from './transaction-events';

/** Uma linha da agregação de saldo, ainda sem sinal aplicado. */
interface BucketRow {
  id: string;
  inc_cleared: bigint;
  exp_cleared: bigint;
  out_cleared: bigint;
  in_cleared: bigint;
  inc_all: bigint;
  exp_all: bigint;
  out_all: bigint;
  in_all: bigint;
}

/**
 * Os oito totais de todas as contas do workspace, em uma consulta.
 *
 * `FILTER (WHERE ...)` é o que permite agregar o saldo efetivado e o projetado
 * no mesmo `GROUP BY`: sem ele seriam duas varreduras da mesma tabela.
 *
 * O `JOIN` carrega o corte do §8.6 — `date >= a."initialBalanceDate"` — porque
 * a data de corte é POR CONTA. É por isso que isto não vira um `groupBy` do
 * Prisma: não há como expressar uma condição que compara colunas de tabelas
 * diferentes no `where` dele.
 */
async function balanceBuckets(
  prisma: PrismaClient,
  workspaceId: string,
): Promise<Map<string, BucketRow>> {
  const rows = await prisma.$queryRaw<BucketRow[]>`
    SELECT a."id",
      COALESCE(SUM(t."amountCents") FILTER (WHERE t."status" = 'CLEARED' AND t."type" = 'INCOME'   AND t."accountId"   = a."id"), 0)::bigint AS inc_cleared,
      COALESCE(SUM(t."amountCents") FILTER (WHERE t."status" = 'CLEARED' AND t."type" = 'EXPENSE'  AND t."accountId"   = a."id"), 0)::bigint AS exp_cleared,
      COALESCE(SUM(t."amountCents") FILTER (WHERE t."status" = 'CLEARED' AND t."type" = 'TRANSFER' AND t."accountId"   = a."id"), 0)::bigint AS out_cleared,
      COALESCE(SUM(t."amountCents") FILTER (WHERE t."status" = 'CLEARED' AND t."type" = 'TRANSFER' AND t."toAccountId" = a."id"), 0)::bigint AS in_cleared,
      COALESCE(SUM(t."amountCents") FILTER (WHERE t."type" = 'INCOME'   AND t."accountId"   = a."id"), 0)::bigint AS inc_all,
      COALESCE(SUM(t."amountCents") FILTER (WHERE t."type" = 'EXPENSE'  AND t."accountId"   = a."id"), 0)::bigint AS exp_all,
      COALESCE(SUM(t."amountCents") FILTER (WHERE t."type" = 'TRANSFER' AND t."accountId"   = a."id"), 0)::bigint AS out_all,
      COALESCE(SUM(t."amountCents") FILTER (WHERE t."type" = 'TRANSFER' AND t."toAccountId" = a."id"), 0)::bigint AS in_all
    FROM "Account" a
    LEFT JOIN "Transaction" t
      ON  t."workspaceId" = a."workspaceId"
      AND t."deletedAt" IS NULL
      AND t."date" >= a."initialBalanceDate"
      AND (t."accountId" = a."id" OR t."toAccountId" = a."id")
    WHERE a."workspaceId" = ${workspaceId}
      AND a."deletedAt" IS NULL
    GROUP BY a."id"
  `;

  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * Quantos lançamentos JÁ tocaram cada conta — sem filtrar `deletedAt`.
 *
 * "Nunca teve transação" do UC-034 é literal: uma conta cujo único lançamento
 * foi apagado continua tendo história, e apagá-la levaria junto um registro que
 * o usuário ainda pode restaurar (UC-052).
 */
async function usageCounts(
  prisma: PrismaClient,
  workspaceId: string,
): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<Array<{ id: string; uses: bigint }>>`
    SELECT a."id", COUNT(t."id")::bigint AS uses
    FROM "Account" a
    LEFT JOIN "Transaction" t
      ON  t."workspaceId" = a."workspaceId"
      AND (t."accountId" = a."id" OR t."toAccountId" = a."id")
    WHERE a."workspaceId" = ${workspaceId}
      AND a."deletedAt" IS NULL
    GROUP BY a."id"
  `;

  return new Map(rows.map((row) => [row.id, Number(row.uses)]));
}

export interface ListAccountsOptions {
  includeArchived?: boolean;
}

/** UC-035. Saldo por conta e patrimônio consolidado. */
export async function listAccounts(
  prisma: PrismaClient,
  workspaceId: string,
  options: ListAccountsOptions = {},
): Promise<AccountsResponse> {
  const [rows, buckets, uses] = await Promise.all([
    prisma.account.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        ...(options.includeArchived ? {} : { archivedAt: null }),
      },
      include: { creditCardInfo: true },
      // `nulls: 'first'` porque no Postgres o ASC joga NULL para o fim: sem
      // isso as contas ARQUIVADAS (que têm data) apareceriam antes das ativas.
      orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { name: 'asc' }],
    }),
    balanceBuckets(prisma, workspaceId),
    usageCounts(prisma, workspaceId),
  ]);

  const accounts: Account[] = rows.map((row) => {
    const bucket = buckets.get(row.id);

    const balanceCents = balanceFromBuckets(row.initialBalanceCents, {
      incomeCents: Number(bucket?.inc_cleared ?? 0),
      expenseCents: Number(bucket?.exp_cleared ?? 0),
      transferOutCents: Number(bucket?.out_cleared ?? 0),
      transferInCents: Number(bucket?.in_cleared ?? 0),
    });

    const projectedBalanceCents = balanceFromBuckets(row.initialBalanceCents, {
      incomeCents: Number(bucket?.inc_all ?? 0),
      expenseCents: Number(bucket?.exp_all ?? 0),
      transferOutCents: Number(bucket?.out_all ?? 0),
      transferInCents: Number(bucket?.in_all ?? 0),
    });

    return {
      id: row.id,
      name: row.name,
      type: row.type,
      initialBalanceCents: row.initialBalanceCents,
      initialBalanceDate: fromDbDate(row.initialBalanceDate),
      currency: row.currency,
      color: row.color,
      icon: row.icon,
      includeInTotal: row.includeInTotal,
      archivedAt: row.archivedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      balanceCents,
      projectedBalanceCents,
      canDelete: (uses.get(row.id) ?? 0) === 0,
      creditCard: row.creditCardInfo
        ? {
            closingDay: row.creditCardInfo.closingDay,
            dueDay: row.creditCardInfo.dueDay,
            limitCents: row.creditCardInfo.limitCents,
            paymentAccountId: row.creditCardInfo.paymentAccountId,
          }
        : null,
    };
  });

  // Conta arquivada continua no patrimônio: o dinheiro não deixou de existir
  // por ela ter saído dos seletores (UC-033).
  //
  // O CAIXA é a mesma soma sem os cartões — a base da previsão (forecast.ts,
  // `openingBalance`). O patrimônio desconta a dívida inteira do cartão,
  // inclusive parcelas que só vencem daqui a dois anos; o caixa é o que está
  // nas contas hoje. Mostrar os dois sem nome ao lado da previsão fazia o
  // "saldo final" do mês sair MAIOR que o patrimônio com sobra negativa.
  const cash = accounts.filter((a) => a.type !== 'CREDIT_CARD');
  return {
    accounts,
    totals: {
      netWorthCents: netWorth(accounts),
      projectedNetWorthCents: netWorth(
        accounts.map((a) => ({
          balanceCents: a.projectedBalanceCents,
          includeInTotal: a.includeInTotal,
        })),
      ),
      cashCents: netWorth(cash),
      projectedCashCents: netWorth(
        cash.map((a) => ({
          balanceCents: a.projectedBalanceCents,
          includeInTotal: a.includeInTotal,
        })),
      ),
    },
  };
}

export async function getAccount(
  prisma: PrismaClient,
  workspaceId: string,
  accountId: string,
): Promise<Account> {
  const { accounts } = await listAccounts(prisma, workspaceId, { includeArchived: true });
  const account = accounts.find((a: Account) => a.id === accountId);
  if (!account) throw new NotFoundError('Conta');
  return account;
}

/** A conta existe, é deste workspace e não foi apagada. */
export async function loadAccount(tx: PrismaTx, workspaceId: string, accountId: string) {
  const account = await tx.account.findFirst({
    where: { id: accountId, workspaceId, deletedAt: null },
  });
  if (!account) throw new NotFoundError('Conta');
  return account;
}

// ------------------------------------------------------------------- escrita

/** UC-030 e UC-031. */
export async function createAccount(ctx: Ctx, input: CreateAccountInput): Promise<{ id: string }> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async ({ tx }) => {
    if (input.creditCard?.paymentAccountId) {
      await assertPaymentAccount(tx, workspaceId, input.creditCard.paymentAccountId);
    }

    const id = uuidv7();
    await tx.account.create({
      data: {
        id,
        workspaceId,
        name: input.name,
        type: input.type,
        initialBalanceCents: input.initialBalanceCents,
        initialBalanceDate: toDbDate(input.initialBalanceDate),
        currency: input.currency,
        color: input.color ?? null,
        icon: input.icon ?? null,
        includeInTotal: input.includeInTotal,
        createdById: ctx.actorId,
        ...(input.type === 'CREDIT_CARD' && input.creditCard
          ? {
              creditCardInfo: {
                create: {
                  closingDay: input.creditCard.closingDay,
                  dueDay: input.creditCard.dueDay,
                  limitCents: input.creditCard.limitCents,
                  paymentAccountId: input.creditCard.paymentAccountId ?? null,
                },
              },
            }
          : {}),
      },
    });

    await audit(tx, ctx, 'Account', id, 'CREATE', null, input);
    return { id };
  });
}

/** UC-032. */
export async function updateAccount(
  ctx: Ctx,
  accountId: string,
  input: UpdateAccountInput,
): Promise<void> {
  const workspaceId = requireWorkspace(ctx);

  await withTransaction(ctx, async ({ tx }) => {
    const before = await loadAccount(tx, workspaceId, accountId);

    const { creditCard, initialBalanceDate, ...rest } = input;

    if (creditCard) {
      if (before.type !== 'CREDIT_CARD') {
        throw new ValidationError('Só conta do tipo cartão tem fatura', 'NOT_A_CREDIT_CARD');
      }
      if (creditCard.paymentAccountId) {
        await assertPaymentAccount(tx, workspaceId, creditCard.paymentAccountId);
      }

      // Alterar `closingDay` NÃO mexe em fatura já criada (UC-032): as datas
      // ficam congeladas na criação da fatura, e só as futuras usam o valor
      // novo. Por isso aqui é um update simples, sem tocar em Invoice.
      await tx.creditCardInfo.update({ where: { accountId }, data: creditCard });
    }

    await tx.account.update({
      where: { id: accountId },
      data: {
        ...rest,
        ...(initialBalanceDate ? { initialBalanceDate: toDbDate(initialBalanceDate) } : {}),
      },
    });

    await audit(tx, ctx, 'Account', accountId, 'UPDATE', before, { ...before, ...input });
  });
}

/** UC-033. Some dos seletores e dos totais do dia a dia; o histórico fica. */
export async function archiveAccount(
  ctx: Ctx,
  accountId: string,
  archived: boolean,
): Promise<void> {
  const workspaceId = requireWorkspace(ctx);

  await withTransaction(ctx, async ({ tx }) => {
    const before = await loadAccount(tx, workspaceId, accountId);

    await tx.account.update({
      where: { id: accountId },
      data: { archivedAt: archived ? new Date() : null },
    });

    await audit(
      tx,
      ctx,
      'Account',
      accountId,
      'UPDATE',
      { archivedAt: before.archivedAt },
      { archivedAt: archived ? new Date() : null },
    );
  });
}

/** UC-034. Só some de verdade a conta que nunca teve lançamento. */
export async function deleteAccount(ctx: Ctx, accountId: string): Promise<void> {
  const workspaceId = requireWorkspace(ctx);

  await withTransaction(ctx, async ({ tx }) => {
    const before = await loadAccount(tx, workspaceId, accountId);

    const used = await tx.transaction.count({
      where: {
        workspaceId,
        // Destino de transferência conta como uso: sem isto, apagar a conta
        // destino deixaria transferências apontando para o nada.
        OR: [{ accountId }, { toAccountId: accountId }],
      },
    });

    if (used > 0) {
      throw new ConflictError(
        `Esta conta tem ${used} lançamento${used > 1 ? 's' : ''} e não pode ser apagada. Arquive: ela some dos seletores e o histórico continua nos relatórios.`,
        'ACCOUNT_HAS_TRANSACTIONS',
      );
    }

    try {
      await tx.account.update({ where: { id: accountId }, data: { deletedAt: new Date() } });
    } catch (error) {
      // Meta, previsto ou importação ainda apontando para ela
      if (isForeignKeyViolation(error)) {
        throw new ConflictError(
          'Esta conta ainda está em uso em outro lugar do sistema. Arquive em vez de apagar.',
          'ACCOUNT_IN_USE',
        );
      }
      throw error;
    }

    await audit(tx, ctx, 'Account', accountId, 'DELETE', before, null);
  });
}

async function assertPaymentAccount(
  tx: PrismaTx,
  workspaceId: string,
  paymentAccountId: string,
): Promise<void> {
  const account = await loadAccount(tx, workspaceId, paymentAccountId);
  if (account.type === 'CREDIT_CARD') {
    throw new ValidationError(
      'A fatura não pode ser paga por outro cartão',
      'PAYMENT_ACCOUNT_IS_CARD',
    );
  }
}

// ------------------------------------------------------------- reconciliação

export interface ReconcileResult {
  /** `false` quando o saldo já batia: nenhuma transação foi criada. */
  created: boolean;
  differenceCents: number;
  transactionId?: string;
}

/**
 * UC-037. "O banco diz que eu tenho X" vira UMA transação de ajuste com
 * exatamente a diferença.
 *
 * Diferença zero não cria nada — e isso não é detalhe: quem confere o saldo
 * toda semana geraria dezenas de lançamentos de R$ 0,00 que só poluiriam o
 * extrato. É também assim que conta de investimento é mantida em dia, já que
 * rendimento não tem lançamento de origem.
 */
export async function reconcileAccount(
  ctx: Ctx,
  accountId: string,
  input: ReconcileAccountInput,
): Promise<ReconcileResult> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;
    const account = await loadAccount(tx, workspaceId, accountId);

    if (account.archivedAt) {
      throw new ConflictError('Conta arquivada não recebe lançamento', 'ACCOUNT_ARCHIVED');
    }
    if (account.type === 'CREDIT_CARD') {
      throw new ConflictError(
        'Cartão não se acerta por saldo: o que vale é a fatura, que chega na etapa 8',
        'CREDIT_CARD_NOT_READY',
      );
    }

    const initialDate = fromDbDate(account.initialBalanceDate);
    if (input.date < initialDate) {
      throw new ValidationError(
        `A data do acerto não pode ser anterior à data do saldo inicial (${initialDate})`,
        'BEFORE_INITIAL_BALANCE',
      );
    }

    const movements = await movementsOf(tx, workspaceId, accountId, { to: input.date });
    const current = balanceOf(account, movements, input.date);
    const differenceCents = input.targetBalanceCents - current;

    if (differenceCents === 0) return { created: false, differenceCents: 0 };

    const type = differenceCents > 0 ? 'INCOME' : 'EXPENSE';
    const categoryId = await adjustmentCategoryId(tx, workspaceId, type);

    const id = uuidv7();
    await tx.transaction.create({
      data: {
        id,
        workspaceId,
        type,
        status: 'CLEARED',
        date: toDbDate(input.date),
        amountCents: Math.abs(differenceCents),
        description: 'Ajuste de saldo',
        accountId,
        categoryId,
        isAdjustment: true,
        createdById: ctx.actorId,
      },
    });

    await audit(tx, ctx, 'Transaction', id, 'CREATE', null, {
      reconcile: { accountId, targetBalanceCents: input.targetBalanceCents, date: input.date },
      differenceCents,
    });

    await emitTransactionEvent(txCtx, 'created', {
      transactionIds: [id],
      accountIds: [accountId],
      categoryIds: [categoryId],
      months: [input.date.slice(0, 7)],
    });

    return { created: true, differenceCents, transactionId: id };
  });
}

/**
 * A categoria de sistema _Ajuste de saldo_ (§8.4).
 *
 * Criada sob demanda se faltar: um workspace que nasceu antes desta etapa, ou
 * cuja categoria foi removida direto no banco, não pode ficar impedido de
 * fechar o saldo por causa de uma linha de catálogo.
 */
async function adjustmentCategoryId(
  tx: PrismaTx,
  workspaceId: string,
  type: 'INCOME' | 'EXPENSE',
): Promise<string> {
  const existing = await tx.category.findFirst({
    where: { workspaceId, isSystem: true, type, name: 'Ajuste de saldo', deletedAt: null },
    select: { id: true },
  });
  if (existing) return existing.id;

  const id = uuidv7();
  await tx.category.create({
    data: {
      id,
      workspaceId,
      name: 'Ajuste de saldo',
      type,
      nature: type === 'EXPENSE' ? 'OCCASIONAL' : null,
      essential: type === 'EXPENSE',
      isSystem: true,
      sortOrder: 999,
    },
  });
  return id;
}

// ---------------------------------------------------------------- histórico

/** Os movimentos que tocam uma conta, no formato que o `domain` espera. */
async function movementsOf(
  db: PrismaTx | PrismaClient,
  workspaceId: string,
  accountId: string,
  range: { from?: ISODate; to?: ISODate } = {},
): Promise<BalanceMovement[]> {
  const rows = await db.transaction.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      OR: [{ accountId }, { toAccountId: accountId }],
      ...(range.from || range.to
        ? {
            date: {
              ...(range.from ? { gte: toDbDate(range.from) } : {}),
              ...(range.to ? { lte: toDbDate(range.to) } : {}),
            },
          }
        : {}),
    },
    select: {
      type: true,
      status: true,
      date: true,
      amountCents: true,
      accountId: true,
      toAccountId: true,
    },
    orderBy: { date: 'asc' },
  });

  return rows.map((row) => ({
    type: row.type,
    status: row.status,
    date: fromDbDate(row.date),
    amountCents: row.amountCents,
    accountId: row.accountId,
    toAccountId: row.toAccountId,
  }));
}

function balanceOf(
  account: { id: string; initialBalanceCents: number; initialBalanceDate: Date },
  movements: BalanceMovement[],
  until: ISODate,
): number {
  const buckets = { incomeCents: 0, expenseCents: 0, transferOutCents: 0, transferInCents: 0 };
  const initialDate = fromDbDate(account.initialBalanceDate);

  for (const movement of movements) {
    if (movement.status !== 'CLEARED') continue;
    if (movement.date < initialDate || movement.date > until) continue;

    if (movement.type === 'TRANSFER') {
      if (movement.accountId === account.id) buckets.transferOutCents += movement.amountCents;
      else buckets.transferInCents += movement.amountCents;
    } else if (movement.type === 'INCOME') {
      buckets.incomeCents += movement.amountCents;
    } else {
      buckets.expenseCents += movement.amountCents;
    }
  }

  return balanceFromBuckets(account.initialBalanceCents, buckets);
}

/** UC-036. */
export async function accountBalanceHistory(
  prisma: PrismaClient,
  workspaceId: string,
  accountId: string,
  range: { from?: ISODate; to?: ISODate } = {},
): Promise<{ points: BalancePoint[] }> {
  const account = await prisma.account.findFirst({
    where: { id: accountId, workspaceId, deletedAt: null },
    select: { id: true, initialBalanceCents: true, initialBalanceDate: true },
  });
  if (!account) throw new NotFoundError('Conta');

  const to = range.to ?? today();
  const from = range.from ?? addDays(to, -90);

  if (from > to) {
    throw new ValidationError('O início do período é posterior ao fim', 'RANGE_INVERTED');
  }

  // Todos os movimentos até `to`, porque o saldo em `from` depende do que veio
  // antes dele — a série não pode começar do zero no meio da vida da conta.
  const movements = await movementsOf(prisma, workspaceId, accountId, { to });

  const points = buildBalanceHistory(
    {
      id: account.id,
      initialBalanceCents: account.initialBalanceCents,
      initialBalanceDate: fromDbDate(account.initialBalanceDate),
    },
    movements,
    { from, to },
  );

  return { points };
}
