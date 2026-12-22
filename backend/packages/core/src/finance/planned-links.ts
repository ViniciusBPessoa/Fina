/**
 * UC-142: "já lancei" — ligar um lançamento que existe a uma ocorrência prevista.
 *
 * O problema: quem paga o aluguel e o lança à mão, sem confirmar o previsto,
 * fica com o mesmo dinheiro em dois lugares. O lançamento já saiu do saldo e a
 * ocorrência continua pendente, atrasada para sempre, descontando de novo do
 * "livre até o fim do mês" (§24) e da previsão. Confirmar criaria um segundo
 * lançamento. Faltava dizer que os dois são a mesma coisa.
 *
 * O vínculo é o MESMO da confirmação (`plannedItemId` + `plannedDate`, sempre a
 * data original), e por isso todo mundo que já lê ocorrência entende sem mudar:
 * a grade, a previsão, o previsto × realizado, o cron. O lançamento não muda de
 * valor, de data, de conta nem de categoria.
 */

import type { LinkOccurrenceInput, Transaction } from '@fina/contracts';
import { audit } from '../audit';
import { ConflictError, NotFoundError, ValidationError, requireWorkspace, type Ctx } from '../ctx';
import { isUniqueViolation, withTransaction } from '../transaction';
import { fromDbDate, toDbDate } from './db-dates';
import { contributeToGoal } from './goals';
import { emitOccurrenceConfirmed, emitPlannedItemChanged } from './planned-events';
import {
  PLANNED_CONTRIBUTION_PREFIX,
  alreadyConfirmed,
  loadOpenOccurrence,
} from './planned-occurrences';
import { emitTransactionEvent } from './transaction-events';
import { readTransactionInTx } from './transactions';

const linkSelect = {
  id: true,
  type: true,
  date: true,
  amountCents: true,
  accountId: true,
  categoryId: true,
  plannedItemId: true,
  plannedDate: true,
} as const;

/** UC-142. */
export async function linkOccurrence(ctx: Ctx, input: LinkOccurrenceInput): Promise<Transaction> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const { item, plannedAmountCents } = await loadOpenOccurrence(
      tx,
      workspaceId,
      input.plannedItemId,
      input.date,
    );

    const transaction = await tx.transaction.findFirst({
      where: { id: input.transactionId, workspaceId, deletedAt: null },
      select: linkSelect,
    });
    if (!transaction) throw new NotFoundError('Lançamento');

    if (transaction.type !== item.type) {
      throw new ValidationError(
        item.type === 'EXPENSE'
          ? `"${item.name}" é uma saída, e este lançamento não é uma despesa.`
          : `"${item.name}" é uma entrada, e este lançamento não é uma receita.`,
        'TRANSACTION_TYPE_MISMATCH',
      );
    }
    if (transaction.plannedItemId) throw alreadyLinked();

    const month = fromDbDate(transaction.date).slice(0, 7);

    try {
      // O `where` repete a condição de propósito: dois cliques ao mesmo tempo
      // passam pela checagem de cima, e só um pode passar por aqui.
      const { count } = await tx.transaction.updateMany({
        where: { id: transaction.id, plannedItemId: null, deletedAt: null },
        data: {
          plannedItemId: item.id,
          plannedDate: toDbDate(input.date),
          updatedById: ctx.actorId,
        },
      });
      if (count === 0) throw alreadyLinked();
    } catch (error) {
      // A mesma unique parcial que protege a confirmação.
      if (isUniqueViolation(error)) throw alreadyConfirmed(input.date);
      throw error;
    }

    // UC-104: se o previsto é um aporte, o lançamento também passa a ser. A não
    // ser que a pessoa já o tenha anotado na meta: seria o mesmo dinheiro duas
    // vezes.
    if (item.goalId) {
      const noted = await tx.goalContribution.count({
        where: { goalId: item.goalId, transactionId: transaction.id },
      });
      if (noted === 0) {
        await contributeToGoal(txCtx, item.goalId, {
          amountCents: transaction.amountCents,
          date: fromDbDate(transaction.date),
          note: `${PLANNED_CONTRIBUTION_PREFIX}${item.name}`,
          transactionId: transaction.id,
        });
      }
    }

    await audit(
      tx,
      ctx,
      'Transaction',
      transaction.id,
      'UPDATE',
      { plannedItemId: null, plannedDate: null },
      { plannedItemId: item.id, plannedDate: input.date, plannedAmountCents },
    );

    // Os dois eventos da confirmação, com `updated` no lugar de `created`: o
    // lançamento já existia. `automatic: false` porque foi a pessoa quem agiu, e
    // ninguém é notificado do que acabou de fazer (§9.2).
    await emitTransactionEvent(txCtx, 'updated', {
      transactionIds: [transaction.id],
      accountIds: [transaction.accountId],
      categoryIds: [transaction.categoryId],
      months: [month],
    });
    await emitOccurrenceConfirmed(txCtx, {
      plannedItemId: item.id,
      itemName: item.name,
      occurrenceDate: input.date,
      transactionId: transaction.id,
      amountCents: transaction.amountCents,
      plannedAmountCents,
      accountId: transaction.accountId,
      // O lançamento pode estar sem categoria; a do previsto é a que vale para
      // quem escuta a confirmação.
      categoryId: transaction.categoryId ?? item.categoryId,
      month,
      automatic: false,
    });

    return readTransactionInTx(tx, transaction.id);
  });
}

/**
 * UC-142, o desfazer. O lançamento fica onde está e a ocorrência volta a
 * pendente.
 *
 * Vale para qualquer vínculo, inclusive o que nasceu da confirmação ou da
 * importação: o que se desfaz é "este dinheiro é aquela ocorrência", e quem
 * confirmou a ocorrência errada precisa disto. Quem quer desfazer o PAGAMENTO
 * apaga o lançamento, como sempre (UC-051).
 */
export async function unlinkOccurrence(ctx: Ctx, transactionId: string): Promise<Transaction> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const transaction = await tx.transaction.findFirst({
      where: { id: transactionId, workspaceId, deletedAt: null },
      select: linkSelect,
    });
    if (!transaction) throw new NotFoundError('Lançamento');
    if (!transaction.plannedItemId || !transaction.plannedDate) {
      throw new ConflictError(
        'Este lançamento não está ligado a nenhum previsto.',
        'TRANSACTION_NOT_LINKED',
      );
    }

    await tx.transaction.update({
      where: { id: transaction.id },
      data: { plannedItemId: null, plannedDate: null, updatedById: ctx.actorId },
    });

    // O aporte que nasceu do vínculo sai com ele. O que a pessoa anotou à mão
    // para este lançamento fica. Meta já concluída não reabre, como em
    // `deleteGoalContribution`.
    const contributions = await tx.goalContribution.findMany({
      where: { transactionId: transaction.id, note: { startsWith: PLANNED_CONTRIBUTION_PREFIX } },
      select: { id: true, goalId: true, amountCents: true, date: true },
    });
    for (const contribution of contributions) {
      await tx.goalContribution.delete({ where: { id: contribution.id } });
      await audit(tx, ctx, 'GoalContribution', contribution.id, 'DELETE', contribution, null);
    }

    await audit(
      tx,
      ctx,
      'Transaction',
      transaction.id,
      'UPDATE',
      {
        plannedItemId: transaction.plannedItemId,
        plannedDate: fromDbDate(transaction.plannedDate),
      },
      { plannedItemId: null, plannedDate: null },
    );

    await emitTransactionEvent(txCtx, 'updated', {
      transactionIds: [transaction.id],
      accountIds: [transaction.accountId],
      categoryIds: [transaction.categoryId],
      months: [fromDbDate(transaction.date).slice(0, 7)],
    });
    await emitPlannedItemChanged(txCtx, 'overrides', [transaction.plannedItemId]);

    return readTransactionInTx(tx, transaction.id);
  });
}

function alreadyLinked(): ConflictError {
  return new ConflictError(
    'Este lançamento já está ligado a um previsto. Desfaça esse vínculo antes.',
    'TRANSACTION_ALREADY_LINKED',
  );
}
