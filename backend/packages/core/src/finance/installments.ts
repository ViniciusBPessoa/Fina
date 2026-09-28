/**
 * Parcelamento (UC-061, UC-062, UC-063).
 *
 * A invariante deste arquivo é uma só, e o teste dela é o critério de aceite:
 * **a soma das parcelas é exatamente o total da compra.** `splitInstallments`
 * garante isso na criação; `updateInstallments` garante depois, regravando o
 * `totalCents` do grupo a partir das parcelas que sobraram — porque editar "da
 * terceira em diante" muda a soma, e um grupo dizendo R$ 1.200 com parcelas
 * somando R$ 1.350 seria uma mentira gravada.
 *
 * Cada parcela é uma transação de verdade, com a própria data, e por isso
 * resolve a PRÓPRIA fatura (§9.6): a de março entra na fatura de março, a de
 * abril na de abril. Uma só transação com "3×" num campo apareceria inteira no
 * mês da compra e sumiria dos dois meses seguintes.
 */

import type {
  CreateInstallmentsInput,
  InstallmentGroupDto,
  InstallmentsChangeResult,
  InstallmentsResult,
  UpdateInstallmentsInput,
} from '@fina/contracts';
import { installmentDates, splitInstallments } from '@fina/domain';
import { normalizeDescription } from '@fina/domain';
import { uuidv7 } from '@fina/utils';
import type { PrismaClient, PrismaTx } from '@fina/db';
import { audit, auditBulk } from '../audit';
import { ConflictError, NotFoundError, requireWorkspace, type Ctx } from '../ctx';
import { withTransaction } from '../transaction';
import { fromDbDate, toDbDate } from './db-dates';
import { assertInvoiceUnlocked, resolveInvoiceFor } from './invoice-resolution';
import { emitTransactionEvent } from './transaction-events';
import { readTransactionsBy } from './transactions';

/**
 * UC-061.
 *
 * Todas as parcelas nascem na MESMA transação de banco. Metade de um carnê
 * gravado seria pior que nenhum: a fatura do mês fecharia com um valor que não
 * corresponde a compra nenhuma, e não haveria como saber quais faltaram.
 */
export async function createInstallments(
  ctx: Ctx,
  input: CreateInstallmentsInput,
): Promise<InstallmentsResult> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const account = await tx.account.findFirst({
      where: { id: input.accountId, workspaceId, deletedAt: null },
      select: { id: true, name: true, type: true, archivedAt: true },
    });
    if (!account) throw new NotFoundError('Conta');
    if (account.archivedAt) {
      throw new ConflictError(
        `"${account.name}" está arquivada e não recebe lançamento.`,
        'ACCOUNT_ARCHIVED',
      );
    }
    if (account.type !== 'CREDIT_CARD') {
      throw new ConflictError(
        'Parcelamento é do cartão. Em conta comum, lance um por mês ou cadastre um previsto.',
        'INSTALLMENTS_REQUIRE_CARD',
      );
    }

    if (input.categoryId) {
      const category = await tx.category.findFirst({
        where: { id: input.categoryId, workspaceId, deletedAt: null, type: 'EXPENSE' },
        select: { id: true },
      });
      if (!category) throw new NotFoundError('Categoria de despesa');
    }
    if (input.tagIds.length > 0) {
      const found = await tx.tag.count({
        where: { workspaceId, deletedAt: null, id: { in: input.tagIds } },
      });
      if (found !== new Set(input.tagIds).size) throw new NotFoundError('Etiqueta');
    }

    // Os dois cálculos puros, antes de qualquer escrita: se `100,00 / 300` for
    // recusado, nada foi gravado.
    const amounts = splitInstallments(input.totalCents, input.count);
    const dates = installmentDates(input.date, input.count);

    const groupId = uuidv7();
    const description = normalizeDescription(input.description);

    await tx.installmentGroup.create({
      data: {
        id: groupId,
        workspaceId,
        totalCents: input.totalCents,
        installmentCount: input.count,
        firstDate: toDbDate(input.date),
        description,
      },
    });

    const transactionIds: string[] = [];
    const months = new Set<string>();

    for (let index = 0; index < input.count; index += 1) {
      const date = dates[index]!;
      const invoiceId = await resolveInvoiceFor(tx, workspaceId, account.id, date);
      await assertInvoiceUnlocked(tx, workspaceId, invoiceId);

      const id = uuidv7();
      await tx.transaction.create({
        data: {
          id,
          workspaceId,
          type: 'EXPENSE',
          status: input.status,
          date: toDbDate(date),
          amountCents: amounts[index]!,
          // A descrição carrega "2/5" porque é o que a pessoa procura no
          // extrato — e sem isso cinco linhas iguais em cinco meses seguidos
          // seriam indistinguíveis de cinco compras repetidas.
          description: `${description} (${index + 1}/${input.count})`,
          notes: input.notes ?? null,
          accountId: account.id,
          categoryId: input.categoryId ?? null,
          invoiceId,
          installmentGroupId: groupId,
          installmentNumber: index + 1,
          createdById: ctx.actorId,
          ...(input.tagIds.length > 0
            ? { tags: { create: input.tagIds.map((tagId) => ({ tagId })) } }
            : {}),
        },
      });

      transactionIds.push(id);
      months.add(date.slice(0, 7));
    }

    await audit(tx, ctx, 'InstallmentGroup', groupId, 'CREATE', null, {
      description,
      totalCents: input.totalCents,
      count: input.count,
      firstDate: input.date,
    });

    // UM evento para o carnê inteiro, como no lote do UC-054: cinco parcelas
    // de uma compra são um fato, não cinco.
    await emitTransactionEvent(txCtx, 'created', {
      transactionIds,
      accountIds: [account.id],
      categoryIds: [input.categoryId ?? null],
      months: [...months],
      bulk: true,
    });

    return { groupId, transactionIds, amountsCents: amounts };
  });
}

interface GroupParcel {
  id: string;
  installmentNumber: number | null;
  amountCents: number;
  date: Date;
  invoiceId: string | null;
  categoryId: string | null;
  accountId: string;
}

async function loadGroup(
  tx: PrismaTx,
  workspaceId: string,
  groupId: string,
): Promise<{ description: string; installmentCount: number; parcels: GroupParcel[] }> {
  const group = await tx.installmentGroup.findFirst({
    where: { id: groupId, workspaceId },
    select: { description: true, installmentCount: true },
  });
  if (!group) throw new NotFoundError('Parcelamento');

  const parcels = await tx.transaction.findMany({
    where: { workspaceId, installmentGroupId: groupId, deletedAt: null },
    orderBy: { installmentNumber: 'asc' },
    select: {
      id: true,
      installmentNumber: true,
      amountCents: true,
      date: true,
      invoiceId: true,
      categoryId: true,
      accountId: true,
    },
  });

  return { ...group, parcels };
}

/** `true` quando a parcela está numa fatura que já foi paga (UC-071). */
async function isLocked(
  tx: PrismaTx,
  workspaceId: string,
  invoiceId: string | null,
): Promise<boolean> {
  if (!invoiceId) return false;
  try {
    await assertInvoiceUnlocked(tx, workspaceId, invoiceId);
    return false;
  } catch {
    return true;
  }
}

/**
 * UC-062. "Esta e as próximas".
 *
 * As parcelas em fatura PAGA são puladas, não recusadas — e o resultado diz
 * quantas. Recusar a operação inteira obrigaria a pessoa a desfazer um
 * pagamento só para corrigir a categoria das parcelas futuras; silenciar faria
 * ela acreditar que o carnê inteiro foi corrigido.
 */
export async function updateInstallments(
  ctx: Ctx,
  groupId: string,
  input: UpdateInstallmentsInput,
): Promise<InstallmentsChangeResult> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;
    const group = await loadGroup(tx, workspaceId, groupId);

    const from = input.from ?? 1;
    const target = group.parcels.filter((p) => (p.installmentNumber ?? 0) >= from);

    const changed: string[] = [];
    const months = new Set<string>();
    let skipped = 0;

    for (const parcel of target) {
      if (await isLocked(tx, workspaceId, parcel.invoiceId)) {
        skipped += 1;
        continue;
      }

      const description =
        input.description === undefined
          ? undefined
          : `${normalizeDescription(input.description)} (${parcel.installmentNumber}/${group.installmentCount})`;

      await tx.transaction.update({
        where: { id: parcel.id },
        data: {
          ...(description !== undefined ? { description } : {}),
          ...(input.notes !== undefined ? { notes: input.notes ?? null } : {}),
          ...(input.categoryId !== undefined ? { categoryId: input.categoryId ?? null } : {}),
          ...(input.amountCents !== undefined ? { amountCents: input.amountCents } : {}),
          ...(input.tagIds
            ? { tags: { deleteMany: {}, create: input.tagIds.map((tagId) => ({ tagId })) } }
            : {}),
          updatedById: ctx.actorId,
        },
      });

      changed.push(parcel.id);
      months.add(fromDbDate(parcel.date).slice(0, 7));
    }

    if (changed.length === 0) {
      return { affected: 0, skipped };
    }

    // O total do grupo volta a ser a soma real das parcelas. Sem isto, mudar o
    // valor "desta em diante" deixaria o grupo afirmando um total que nenhuma
    // soma de parcelas produz.
    if (input.amountCents !== undefined) {
      const sum = group.parcels.reduce(
        (total, p) => total + (changed.includes(p.id) ? input.amountCents! : p.amountCents),
        0,
      );
      await tx.installmentGroup.update({ where: { id: groupId }, data: { totalCents: sum } });
    }
    if (input.description !== undefined) {
      await tx.installmentGroup.update({
        where: { id: groupId },
        data: { description: normalizeDescription(input.description) },
      });
    }

    await auditBulk(tx, ctx, 'Transaction', {
      ids: changed,
      changes: { groupId, from, ...input },
    });

    await emitTransactionEvent(txCtx, 'updated', {
      transactionIds: changed,
      accountIds: target.map((p) => p.accountId),
      categoryIds: [input.categoryId ?? null, ...target.map((p) => p.categoryId)],
      months: [...months],
      bulk: true,
    });

    return { affected: changed.length, skipped };
  });
}

/**
 * UC-063. Cancelar o parcelamento.
 *
 * "Apaga as parcelas ainda não vencidas; as que já entraram em fatura fechada
 * permanecem." Uma parcela em fatura fechada já foi cobrada pelo banco:
 * apagá-la faria o extrato do Fina discordar do extrato do cartão justamente
 * no mês que a pessoa vai conferir.
 *
 * O grupo continua existindo enquanto sobrar parcela, para que "2/5" continue
 * fazendo sentido no que ficou.
 */
export async function deleteInstallments(
  ctx: Ctx,
  groupId: string,
): Promise<InstallmentsChangeResult> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;
    const group = await loadGroup(tx, workspaceId, groupId);

    const invoiceStatus = new Map<string, boolean>();
    const removed: string[] = [];
    const months = new Set<string>();
    let skipped = 0;

    for (const parcel of group.parcels) {
      let closed = false;
      if (parcel.invoiceId) {
        const cached = invoiceStatus.get(parcel.invoiceId);
        if (cached === undefined) {
          const invoice = await tx.invoice.findUnique({
            where: { id: parcel.invoiceId },
            select: { status: true },
          });
          closed = invoice?.status === 'CLOSED';
          invoiceStatus.set(parcel.invoiceId, closed);
        } else {
          closed = cached;
        }
      }

      if (closed) {
        skipped += 1;
        continue;
      }

      await tx.transaction.update({
        where: { id: parcel.id },
        data: { deletedAt: new Date(), updatedById: ctx.actorId },
      });
      removed.push(parcel.id);
      months.add(fromDbDate(parcel.date).slice(0, 7));
    }

    if (removed.length === 0) {
      throw new ConflictError(
        'Todas as parcelas já entraram em faturas fechadas e não podem ser canceladas.',
        'INSTALLMENTS_ALL_CLOSED',
      );
    }

    // O total do grupo passa a ser o que de fato sobrou: o que já foi cobrado.
    const remaining = group.parcels
      .filter((p) => !removed.includes(p.id))
      .reduce((total, p) => total + p.amountCents, 0);

    await tx.installmentGroup.update({
      where: { id: groupId },
      data: { totalCents: remaining },
    });

    await auditBulk(tx, ctx, 'Transaction', {
      ids: removed,
      changes: { groupId, action: 'cancelInstallments', skipped },
    });

    await emitTransactionEvent(txCtx, 'deleted', {
      transactionIds: removed,
      accountIds: group.parcels.map((p) => p.accountId),
      categoryIds: group.parcels.map((p) => p.categoryId),
      months: [...months],
      bulk: true,
    });

    return { affected: removed.length, skipped };
  });
}

export async function getInstallmentGroup(
  prisma: PrismaClient,
  workspaceId: string,
  groupId: string,
): Promise<InstallmentGroupDto> {
  const group = await prisma.installmentGroup.findFirst({
    where: { id: groupId, workspaceId },
    select: {
      id: true,
      description: true,
      totalCents: true,
      installmentCount: true,
      firstDate: true,
    },
  });
  if (!group) throw new NotFoundError('Parcelamento');

  return {
    ...group,
    firstDate: fromDbDate(group.firstDate),
    transactions: await readTransactionsBy(prisma, {
      workspaceId,
      installmentGroupId: groupId,
      deletedAt: null,
    }),
  };
}
