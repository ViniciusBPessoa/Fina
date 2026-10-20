/**
 * UC-046 a UC-055 e UC-058: o núcleo financeiro.
 *
 * Três invariantes atravessam todas as funções deste arquivo:
 *
 *   1. **Transferência é um registro** (UC-048). `accountId` é a origem,
 *      `toAccountId` é o destino, e não existe categoria. Nenhum relatório
 *      soma transferência como receita ou despesa.
 *
 *   2. **Nada escreve sem auditoria e sem outbox, na mesma transação** (§9.3).
 *      É o que garante que o histórico e o evento não se percam num caminho
 *      esquecido.
 *
 *   3. **Apagar é esconder** (UC-051). `deletedAt` tira o lançamento dos saldos
 *      e relatórios, mantém a auditoria e libera o `importHash` para
 *      reimportação. Só assim o "desfazer" do UC-052 é possível.
 */

import type {
  BulkResult,
  BulkTransactionInput,
  CreateTransactionInput,
  Paginated,
  Transaction,
  TransactionFilter,
  TransactionSummary,
  UpdateTransactionInput,
  AuditEntry,
} from '@fina/contracts';
import { paginationMeta } from '@fina/contracts';
import {
  assertCategoryMatchesType,
  assertTransactionShape,
  assertTransferAccounts,
  normalizeDescription,
} from '@fina/domain';
import type { Prisma, PrismaClient, PrismaTx } from '@fina/db';
import { today, uuidv7 } from '@fina/utils';
import { audit, auditBulk } from '../audit';
import { ConflictError, NotFoundError, ValidationError, requireWorkspace, type Ctx } from '../ctx';
import { isUniqueViolation, withTransaction } from '../transaction';
import { fromDbDate, toDbDate } from './db-dates';
import { assertNotCardSource, assertPostable } from './postable';
import { assertInvoiceUnlocked, resolveInvoiceFor } from './invoice-resolution';
import { emitTransactionEvent } from './transaction-events';

const transactionSelect = {
  id: true,
  type: true,
  status: true,
  date: true,
  amountCents: true,
  description: true,
  notes: true,
  accountId: true,
  toAccountId: true,
  categoryId: true,
  isAdjustment: true,
  plannedItemId: true,
  plannedDate: true,
  invoiceId: true,
  paysInvoiceId: true,
  installmentGroupId: true,
  installmentNumber: true,
  installmentGroup: { select: { installmentCount: true } },
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  account: { select: { name: true } },
  toAccount: { select: { name: true } },
  category: { select: { name: true, color: true } },
  tags: { select: { tag: { select: { id: true, name: true, color: true } } } },
} satisfies Prisma.TransactionSelect;

type TransactionRow = Prisma.TransactionGetPayload<{ select: typeof transactionSelect }>;

function toDto(row: TransactionRow): Transaction {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    date: fromDbDate(row.date),
    amountCents: row.amountCents,
    description: row.description,
    notes: row.notes,
    accountId: row.accountId,
    accountName: row.account.name,
    toAccountId: row.toAccountId,
    toAccountName: row.toAccount?.name ?? null,
    categoryId: row.categoryId,
    categoryName: row.category?.name ?? null,
    categoryColor: row.category?.color ?? null,
    tags: row.tags.map((link) => link.tag),
    isAdjustment: row.isAdjustment,
    plannedItemId: row.plannedItemId,
    plannedDate: row.plannedDate ? fromDbDate(row.plannedDate) : null,
    invoiceId: row.invoiceId,
    paysInvoiceId: row.paysInvoiceId,
    installmentGroupId: row.installmentGroupId,
    installmentNumber: row.installmentNumber,
    installmentCount: row.installmentGroup?.installmentCount ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
  };
}

// -------------------------------------------------------------------- leitura

/** O `where` do filtro da URL (UC-055), reaproveitado pela listagem e pelos totais. */
function whereOf(workspaceId: string, filter: TransactionFilter): Prisma.TransactionWhereInput {
  const and: Prisma.TransactionWhereInput[] = [];

  if (filter.from || filter.to) {
    and.push({
      date: {
        ...(filter.from ? { gte: toDbDate(filter.from) } : {}),
        ...(filter.to ? { lte: toDbDate(filter.to) } : {}),
      },
    });
  }

  // Conta: origem OU destino. Quem filtra por "Nubank" quer ver também as
  // transferências que CAÍRAM ali, não só as que saíram.
  if (filter.accountId) {
    and.push({ OR: [{ accountId: filter.accountId }, { toAccountId: filter.accountId }] });
  }

  if (filter.categoryId) and.push({ categoryId: filter.categoryId });
  // Transferência fora: ela NÃO pode ter categoria (§8.4), então listá-la
  // como "sem categoria" criaria uma pendência que ninguém consegue resolver.
  if (filter.uncategorized) {
    and.push({ categoryId: null, type: { in: ['INCOME', 'EXPENSE'] } });
  }
  if (filter.tagId) and.push({ tags: { some: { tagId: filter.tagId } } });
  if (filter.type) and.push({ type: filter.type });
  if (filter.status) and.push({ status: filter.status });

  if (filter.q) {
    and.push({
      OR: [
        { description: { contains: filter.q, mode: 'insensitive' } },
        { notes: { contains: filter.q, mode: 'insensitive' } },
      ],
    });
  }

  if (filter.minCents !== undefined || filter.maxCents !== undefined) {
    and.push({
      amountCents: {
        ...(filter.minCents !== undefined ? { gte: filter.minCents } : {}),
        ...(filter.maxCents !== undefined ? { lte: filter.maxCents } : {}),
      },
    });
  }

  return { workspaceId, deletedAt: null, AND: and };
}

function orderOf(sort: TransactionFilter['sort']): Prisma.TransactionOrderByWithRelationInput[] {
  switch (sort) {
    case 'date:asc':
      return [{ date: 'asc' }, { createdAt: 'asc' }];
    case 'amount:desc':
      return [{ amountCents: 'desc' }, { date: 'desc' }];
    case 'amount:asc':
      return [{ amountCents: 'asc' }, { date: 'desc' }];
    default:
      // Empate no mesmo dia desempata pela ordem de criação — e como o id é
      // UUID v7, a ordem de criação é a própria ordem do id.
      return [{ date: 'desc' }, { createdAt: 'desc' }];
  }
}

export interface TransactionList extends Paginated<Transaction> {
  summary: TransactionSummary;
}

/** UC-055. */
/**
 * Lançamentos por um `where` do Prisma, já no formato da API.
 *
 * Existe para a fatura (etapa 8), que lista por `invoiceId` — um recorte que
 * não é filtro de tela e por isso não entra no `TransactionFilter` da URL. O
 * que ela garante é que a fatura devolva EXATAMENTE o mesmo DTO da tela de
 * lançamentos, com etiqueta, categoria e parcela, sem uma segunda montagem.
 */
export async function readTransactionsBy(
  prisma: PrismaClient,
  where: Prisma.TransactionWhereInput,
  take = 500,
): Promise<Transaction[]> {
  const rows = await prisma.transaction.findMany({
    where,
    select: transactionSelect,
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    take,
  });
  return rows.map(toDto);
}

export async function listTransactions(
  prisma: PrismaClient,
  workspaceId: string,
  filter: TransactionFilter,
): Promise<TransactionList> {
  const where = whereOf(workspaceId, filter);

  const [rows, total, grouped] = await Promise.all([
    prisma.transaction.findMany({
      where,
      select: transactionSelect,
      orderBy: orderOf(filter.sort),
      skip: (filter.page - 1) * filter.pageSize,
      take: filter.pageSize,
    }),
    prisma.transaction.count({ where }),
    // Os totais são do RECORTE inteiro, não da página: é o que responde
    // "quanto eu gastei com isso" sem mandar somar a tabela na mão.
    prisma.transaction.groupBy({ by: ['type'], where, _sum: { amountCents: true } }),
  ]);

  const sumOf = (type: 'INCOME' | 'EXPENSE' | 'TRANSFER'): number =>
    grouped.find((g) => g.type === type)?._sum.amountCents ?? 0;

  const incomeCents = sumOf('INCOME');
  const expenseCents = sumOf('EXPENSE');

  return {
    data: rows.map(toDto),
    meta: paginationMeta(filter.page, filter.pageSize, total),
    summary: {
      incomeCents,
      expenseCents,
      // Transferência fica fora do líquido: é dinheiro mudando de lugar (UC-048)
      transferCents: sumOf('TRANSFER'),
      netCents: incomeCents - expenseCents,
      count: total,
    },
  };
}

export async function getTransaction(
  prisma: PrismaClient,
  workspaceId: string,
  transactionId: string,
): Promise<Transaction> {
  const row = await prisma.transaction.findFirst({
    where: { id: transactionId, workspaceId },
    select: transactionSelect,
  });
  if (!row) throw new NotFoundError('Lançamento');
  return toDto(row);
}

/** UC-058. A linha do tempo: quem mexeu, quando, antes e depois. */
export async function transactionHistory(
  prisma: PrismaClient,
  workspaceId: string,
  transactionId: string,
): Promise<AuditEntry[]> {
  const exists = await prisma.transaction.count({ where: { id: transactionId, workspaceId } });
  if (!exists) throw new NotFoundError('Lançamento');

  const entries = await prisma.auditLog.findMany({
    where: { workspaceId, entity: 'Transaction', entityId: transactionId },
    orderBy: { at: 'desc' },
    take: 100,
  });

  // `AuditLog.userId` não tem FK para User de propósito (§8.3): o histórico
  // financeiro não pode depender de quem ainda está no espaço. Por isso os
  // nomes vêm de uma consulta separada, e quem saiu vira "usuário removido".
  const userIds = [...new Set(entries.map((e) => e.userId))];
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, name: true },
  });
  const nameById = new Map(users.map((u) => [u.id, u.name]));

  return entries.map((entry) => ({
    id: entry.id,
    action: entry.action,
    at: entry.at.toISOString(),
    userId: entry.userId,
    userName: nameById.get(entry.userId) ?? 'usuário removido',
    requestId: entry.requestId,
    before: entry.before ?? null,
    after: entry.after ?? null,
  }));
}

// -------------------------------------------------------------- preparação

interface PreparedData {
  type: 'INCOME' | 'EXPENSE' | 'TRANSFER';
  status: 'PENDING' | 'CLEARED';
  date: string;
  amountCents: number;
  description: string;
  notes: string | null;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
}

/**
 * Valida a forma final do lançamento contra o banco.
 *
 * Roda igual na criação e na edição — na edição, sobre o registro JÁ mesclado.
 * É isso que impede um `PATCH` de só um campo de produzir uma combinação que a
 * criação teria recusado.
 */
async function prepare(
  tx: PrismaTx,
  workspaceId: string,
  data: PreparedData,
  previous?: { accountId: string; toAccountId: string | null },
): Promise<{ invoiceId: string | null }> {
  const account = await tx.account.findFirst({
    where: { id: data.accountId, workspaceId, deletedAt: null },
  });
  if (!account) throw new NotFoundError('Conta');

  // Conta arquivada só barra quando ela MUDOU: corrigir um lançamento antigo
  // de uma conta já arquivada continua sendo possível (UC-049).
  if (data.accountId !== previous?.accountId) assertPostable(account);

  if (data.type === 'TRANSFER') {
    assertNotCardSource(account);

    const target = await tx.account.findFirst({
      where: { id: data.toAccountId ?? '', workspaceId, deletedAt: null },
    });
    if (!target) throw new NotFoundError('Conta de destino');

    if (data.toAccountId !== previous?.toAccountId) assertPostable(target);

    assertTransferAccounts(account, target);
  }

  if (data.categoryId) {
    const category = await tx.category.findFirst({
      where: { id: data.categoryId, workspaceId, deletedAt: null },
      select: { type: true },
    });
    if (!category) throw new NotFoundError('Categoria');
    assertCategoryMatchesType(data.type, category.type);
  }

  assertTransactionShape(data);

  // Compra ou estorno em conta de cartão: a fatura é resolvida aqui, no mesmo
  // lugar em que a forma é validada (UC-060). Fica AQUI e não no chamador
  // porque criar, editar, confirmar um previsto e importar passam todos por
  // esta função — e nenhum deles pode produzir compra sem fatura.
  //
  // Vale para os dois tipos: o estorno (UC-064) é uma RECEITA na conta do
  // cartão, e ele só abate a fatura por estar dentro dela. Tratado como
  // receita comum, viraria dinheiro que entrou no mês.
  if (data.type !== 'TRANSFER' && account.type === 'CREDIT_CARD') {
    return { invoiceId: await resolveInvoiceFor(tx, workspaceId, data.accountId, data.date) };
  }

  return { invoiceId: null };
}

/** As etiquetas precisam existir e ser deste workspace. */
async function assertTags(tx: PrismaTx, workspaceId: string, tagIds: string[]): Promise<void> {
  if (tagIds.length === 0) return;
  const found = await tx.tag.count({
    where: { workspaceId, deletedAt: null, id: { in: tagIds } },
  });
  if (found !== new Set(tagIds).size) throw new NotFoundError('Etiqueta');
}

const monthOf = (date: string): string => date.slice(0, 7);

// -------------------------------------------------------------------- escrita

/**
 * O que só o próprio `core` informa: ligações que a API nunca aceita no corpo.
 *
 * `paysInvoiceId` vem de `payInvoice` e as parcelas vêm de
 * `createInstallments`. Deixar isso entrar pelo `POST /transactions` abriria
 * caminho para um pagamento apontar para a fatura de outro cartão, ou para uma
 * transação órfã dizer que é a parcela 3 de um carnê que não existe.
 */
export interface TransactionExtras {
  paysInvoiceId?: string | null;
  installmentGroupId?: string | null;
  installmentNumber?: number | null;
}

/** UC-046, UC-047, UC-048. */
export async function createTransaction(
  ctx: Ctx,
  input: CreateTransactionInput,
  extras: TransactionExtras = {},
): Promise<Transaction> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const data: PreparedData = {
      type: input.type,
      status: input.status,
      date: input.date,
      amountCents: input.amountCents,
      description: normalizeDescription(input.description),
      notes: input.notes ?? null,
      accountId: input.accountId,
      toAccountId: input.type === 'TRANSFER' ? (input.toAccountId ?? null) : null,
      categoryId: input.type === 'TRANSFER' ? null : (input.categoryId ?? null),
    };

    const { invoiceId } = await prepare(tx, workspaceId, data);
    await assertTags(tx, workspaceId, input.tagIds);

    // Pagar uma fatura já quitada seria criar dinheiro em cima de uma fatura
    // trancada; comprar numa fatura paga é o UC-071.
    await assertInvoiceUnlocked(tx, workspaceId, invoiceId ?? extras.paysInvoiceId);

    const id = uuidv7();
    await tx.transaction.create({
      data: {
        id,
        workspaceId,
        ...data,
        date: toDbDate(data.date),
        invoiceId,
        paysInvoiceId: extras.paysInvoiceId ?? null,
        installmentGroupId: extras.installmentGroupId ?? null,
        installmentNumber: extras.installmentNumber ?? null,
        createdById: ctx.actorId,
        ...(input.tagIds.length > 0
          ? { tags: { create: input.tagIds.map((tagId) => ({ tagId })) } }
          : {}),
      },
    });

    await audit(tx, ctx, 'Transaction', id, 'CREATE', null, { ...data, invoiceId });
    await emitTransactionEvent(txCtx, 'created', {
      transactionIds: [id],
      accountIds: [data.accountId, data.toAccountId],
      categoryIds: [data.categoryId],
      months: [monthOf(data.date)],
    });

    return readInTx(tx, id);
  });
}

/** UC-049 e UC-050 — efetivar é só um `PATCH` de `status`. */
export async function updateTransaction(
  ctx: Ctx,
  transactionId: string,
  input: UpdateTransactionInput,
): Promise<Transaction> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const before = await tx.transaction.findFirst({
      where: { id: transactionId, workspaceId, deletedAt: null },
      include: { tags: { select: { tagId: true } } },
    });
    if (!before) throw new NotFoundError('Lançamento');

    const type = input.type ?? before.type;

    const data: PreparedData = {
      type,
      status: input.status ?? before.status,
      date: input.date ?? fromDbDate(before.date),
      amountCents: input.amountCents ?? before.amountCents,
      description: normalizeDescription(input.description ?? before.description),
      notes: input.notes === undefined ? before.notes : (input.notes ?? null),
      accountId: input.accountId ?? before.accountId,
      // Ao virar transferência, o que não foi informado não é herdado: os dois
      // campos são exclusivos por tipo e arrastar o antigo produziria a
      // combinação que a CHECK constraint recusa.
      toAccountId:
        type === 'TRANSFER'
          ? input.toAccountId === undefined
            ? before.toAccountId
            : (input.toAccountId ?? null)
          : null,
      categoryId:
        type === 'TRANSFER'
          ? null
          : input.categoryId === undefined
            ? before.categoryId
            : (input.categoryId ?? null),
    };

    // UC-071, ANTES de qualquer coisa: o que está numa fatura paga não muda.
    // A checagem é sobre a fatura de ORIGEM — mesmo que a edição fosse tirar o
    // lançamento dela, a fatura paga já foi conferida e quitada daquele jeito.
    await assertInvoiceUnlocked(tx, workspaceId, before.invoiceId);

    const { invoiceId } = await prepare(tx, workspaceId, data, {
      accountId: before.accountId,
      toAccountId: before.toAccountId,
    });
    if (input.tagIds) await assertTags(tx, workspaceId, input.tagIds);

    // Mudar a data ou a conta RE-RESOLVE a fatura (UC-049), e a fatura de
    // destino também não pode estar paga: empurrar uma compra para dentro de
    // uma fatura já quitada mudaria um total que a pessoa já pagou.
    if (invoiceId !== before.invoiceId) {
      await assertInvoiceUnlocked(tx, workspaceId, invoiceId);
    }

    await tx.transaction.update({
      where: { id: transactionId },
      data: {
        ...data,
        date: toDbDate(data.date),
        invoiceId,
        updatedById: ctx.actorId,
        ...(input.tagIds
          ? {
              // Substitui o conjunto inteiro: o front manda a lista final, não
              // um delta, e assim não existe estado intermediário inválido.
              tags: {
                deleteMany: {},
                create: input.tagIds.map((tagId) => ({ tagId })),
              },
            }
          : {}),
      },
    });

    await audit(tx, ctx, 'Transaction', transactionId, 'UPDATE', toAuditShape(before), {
      ...data,
      invoiceId,
    });
    await emitTransactionEvent(txCtx, 'updated', {
      transactionIds: [transactionId],
      // As duas pontas: a conta de onde saiu e a conta para onde foi
      accountIds: [before.accountId, before.toAccountId, data.accountId, data.toAccountId],
      categoryIds: [before.categoryId, data.categoryId],
      months: [monthOf(fromDbDate(before.date)), monthOf(data.date)],
    });

    return readInTx(tx, transactionId);
  });
}

/** UC-051. */
export async function deleteTransaction(ctx: Ctx, transactionId: string): Promise<void> {
  const workspaceId = requireWorkspace(ctx);

  await withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const before = await tx.transaction.findFirst({
      where: { id: transactionId, workspaceId, deletedAt: null },
    });
    if (!before) throw new NotFoundError('Lançamento');

    // UC-071. Apagar uma compra de fatura paga mudaria o total que já foi
    // quitado — e a fatura passaria a mostrar crédito que o banco não deu.
    await assertInvoiceUnlocked(tx, workspaceId, before.invoiceId);

    await tx.transaction.update({
      where: { id: transactionId },
      data: { deletedAt: new Date(), updatedById: ctx.actorId },
    });

    await audit(tx, ctx, 'Transaction', transactionId, 'DELETE', toAuditShape(before), null);
    await emitTransactionEvent(txCtx, 'deleted', {
      transactionIds: [transactionId],
      accountIds: [before.accountId, before.toAccountId],
      categoryIds: [before.categoryId],
      months: [monthOf(fromDbDate(before.date))],
    });
  });
}

/** UC-052. Desfazer, desde que o mundo em volta ainda exista. */
export async function restoreTransaction(ctx: Ctx, transactionId: string): Promise<Transaction> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const before = await tx.transaction.findFirst({
      where: { id: transactionId, workspaceId, deletedAt: { not: null } },
    });
    if (!before) throw new NotFoundError('Lançamento apagado');

    const account = await tx.account.findFirst({
      where: { id: before.accountId, workspaceId, deletedAt: null },
      select: { name: true },
    });
    if (!account) {
      throw new ConflictError(
        'A conta deste lançamento não existe mais. Recrie a conta antes de restaurar.',
        'RESTORE_ACCOUNT_GONE',
      );
    }

    if (before.categoryId) {
      const category = await tx.category.count({
        where: { id: before.categoryId, workspaceId, deletedAt: null },
      });
      if (!category) {
        throw new ConflictError(
          'A categoria deste lançamento não existe mais. Recrie a categoria antes de restaurar.',
          'RESTORE_CATEGORY_GONE',
        );
      }
    }

    try {
      await tx.transaction.update({
        where: { id: transactionId },
        data: { deletedAt: null, updatedById: ctx.actorId },
      });
    } catch (error) {
      // Os uniques parciais do §8.4 só valem enquanto `deletedAt IS NULL`:
      // restaurar pode colidir com algo criado no lugar dele.
      if (isUniqueViolation(error)) {
        throw new ConflictError(
          'Já existe um lançamento ocupando o lugar deste. Apague o novo antes de restaurar.',
          'RESTORE_CONFLICT',
        );
      }
      throw error;
    }

    await audit(tx, ctx, 'Transaction', transactionId, 'RESTORE', null, toAuditShape(before));
    // `updated` e não `created`: a transação não nasceu agora, o que mudou foi
    // ela voltar a contar nos saldos e relatórios.
    await emitTransactionEvent(txCtx, 'updated', {
      transactionIds: [transactionId],
      accountIds: [before.accountId, before.toAccountId],
      categoryIds: [before.categoryId],
      months: [monthOf(fromDbDate(before.date))],
    });

    return readInTx(tx, transactionId);
  });
}

/** UC-053. Mesma coisa, hoje — o formulário abre em seguida para ajustar. */
export async function duplicateTransaction(ctx: Ctx, transactionId: string): Promise<Transaction> {
  const workspaceId = requireWorkspace(ctx);

  const source = await ctx.prisma.transaction.findFirst({
    where: { id: transactionId, workspaceId, deletedAt: null },
    include: { tags: { select: { tagId: true } } },
  });
  if (!source) throw new NotFoundError('Lançamento');

  // O que NÃO se copia: tudo que identifica a ocorrência original — a
  // confirmação de um previsto, a linha do extrato importado, o ajuste de
  // saldo. A cópia é um lançamento novo e comum.
  return createTransaction(ctx, {
    type: source.type,
    status: source.status,
    date: today(),
    amountCents: source.amountCents,
    description: source.description,
    notes: source.notes,
    accountId: source.accountId,
    toAccountId: source.toAccountId,
    categoryId: source.categoryId,
    tagIds: source.tags.map((t) => t.tagId),
  });
}

/**
 * UC-054. Recategorizar, efetivar, etiquetar ou apagar vários.
 *
 * UM registro de auditoria (`action=BULK`) e UM evento para o lote inteiro —
 * não um por item. Cinquenta lançamentos recategorizados não são cinquenta
 * fatos para quem lê o histórico: são um.
 */
export async function bulkTransactions(ctx: Ctx, input: BulkTransactionInput): Promise<BulkResult> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const rows = await tx.transaction.findMany({
      where: { id: { in: input.ids }, workspaceId, deletedAt: null },
      select: {
        id: true,
        type: true,
        date: true,
        accountId: true,
        toAccountId: true,
        categoryId: true,
        invoiceId: true,
      },
    });
    if (rows.length === 0) throw new NotFoundError('Lançamento');

    // UC-071 vale para o lote inteiro, e recusa o lote inteiro: aplicar em
    // 48 de 50 deixaria a pessoa achando que recategorizou tudo.
    for (const invoiceId of new Set(rows.map((r) => r.invoiceId))) {
      await assertInvoiceUnlocked(tx, workspaceId, invoiceId);
    }

    const ids = rows.map((r) => r.id);
    let affected = 0;
    let action: 'updated' | 'deleted' = 'updated';
    const categoryIds: Array<string | null> = rows.map((r) => r.categoryId);

    switch (input.action.kind) {
      case 'setCategory': {
        const categoryId = input.action.categoryId;

        const transfers = rows.filter((r) => r.type === 'TRANSFER').length;
        if (transfers > 0) {
          throw new ConflictError(
            `${transfers} dos lançamentos selecionados são transferências, que não têm categoria. Tire-as da seleção.`,
            'TRANSFER_WITH_CATEGORY',
          );
        }

        const category = await tx.category.findFirst({
          where: { id: categoryId, workspaceId, deletedAt: null },
          select: { type: true },
        });
        if (!category) throw new NotFoundError('Categoria');

        const wrong = rows.filter((r) => r.type !== category.type).length;
        if (wrong > 0) {
          throw new ValidationError(
            `${wrong} dos lançamentos selecionados não são de ${category.type === 'INCOME' ? 'receita' : 'despesa'}`,
            'CATEGORY_TYPE_MISMATCH',
          );
        }

        const result = await tx.transaction.updateMany({
          where: { id: { in: ids } },
          data: { categoryId, updatedById: ctx.actorId },
        });
        affected = result.count;
        categoryIds.push(categoryId);
        break;
      }

      case 'setStatus': {
        const result = await tx.transaction.updateMany({
          where: { id: { in: ids } },
          data: { status: input.action.status, updatedById: ctx.actorId },
        });
        affected = result.count;
        break;
      }

      case 'addTag': {
        const { tagId } = input.action;
        await assertTags(tx, workspaceId, [tagId]);
        const result = await tx.transactionTag.createMany({
          data: ids.map((id) => ({ transactionId: id, tagId })),
          // Marcar de novo quem já tem a etiqueta não é erro, é no-op
          skipDuplicates: true,
        });
        affected = result.count;
        break;
      }

      case 'removeTag': {
        const { tagId } = input.action;
        const result = await tx.transactionTag.deleteMany({
          where: { transactionId: { in: ids }, tagId },
        });
        affected = result.count;
        break;
      }

      case 'delete': {
        const result = await tx.transaction.updateMany({
          where: { id: { in: ids } },
          data: { deletedAt: new Date(), updatedById: ctx.actorId },
        });
        affected = result.count;
        action = 'deleted';
        break;
      }
    }

    const auditId = await auditBulk(tx, ctx, 'Transaction', {
      ids,
      changes: { action: input.action, affected },
    });

    await emitTransactionEvent(txCtx, action, {
      transactionIds: ids,
      accountIds: rows.flatMap((r) => [r.accountId, r.toAccountId]),
      categoryIds,
      months: rows.map((r) => monthOf(fromDbDate(r.date))),
      bulk: true,
    });

    return { affected, auditId };
  });
}

// ------------------------------------------------------------------ auxiliares

/**
 * Exportada para a confirmação de previsto (etapa 4), que cria uma transação e
 * precisa devolvê-la no mesmo formato. Uma segunda cópia do mapeamento é a
 * garantia de que os dois formatos divergem no primeiro campo novo.
 */
export async function readTransactionInTx(
  tx: PrismaTx,
  transactionId: string,
): Promise<Transaction> {
  return readInTx(tx, transactionId);
}

async function readInTx(tx: PrismaTx, transactionId: string): Promise<Transaction> {
  const row = await tx.transaction.findUniqueOrThrow({
    where: { id: transactionId },
    select: transactionSelect,
  });
  return toDto(row);
}

/** O `before` do log fica com a data já em `YYYY-MM-DD`, não com um `Date`. */
function toAuditShape(row: {
  type: string;
  status: string;
  date: Date;
  amountCents: number;
  description: string;
  notes: string | null;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
}): Record<string, unknown> {
  return {
    type: row.type,
    status: row.status,
    date: fromDbDate(row.date),
    amountCents: row.amountCents,
    description: row.description,
    notes: row.notes,
    accountId: row.accountId,
    toAccountId: row.toAccountId,
    categoryId: row.categoryId,
  };
}
