/**
 * UC-143: as saídas previstas que passaram da data, e o que pode já ter sido
 * pago sem confirmação.
 *
 * SÓ LEITURA, e só sugestão. Vincular sozinho pareceria mágica até o dia em que
 * ligasse o Pix de R$ 480 da oficina ao condomínio de R$ 480: a conta sumiria
 * da previsão sem ter sido paga, e ninguém saberia por quê. Quem vincula é a
 * pessoa (UC-142).
 *
 * A regra de parecença é a da importação (UC-112), lida ao contrário: lá a linha
 * do extrato procura a ocorrência, aqui a ocorrência procura o lançamento.
 */

import type { OverdueOccurrence, OverdueOccurrencesResponse } from '@fina/contracts';
import {
  MATCH_WINDOW_DAYS,
  amountTolerance,
  daysBetween,
  likelyTransactions,
  type MatchCandidate,
} from '@fina/domain';
import type { Prisma, PrismaClient } from '@fina/db';
import { addDays, today, type ISODate } from '@fina/utils';
import { toDbDate } from './db-dates';
import { expandSinceFirst, occurrenceDto } from './planned-occurrences';
import { readTransactionsBy } from './transactions';

/** Quantas sugestões por ocorrência. Mais que isso deixa de ser sugestão. */
const MAX_SUGGESTIONS = 5;

/** O recorte do banco: folgado de propósito, porque quem decide é o `domain`. */
function nearby(occurrence: MatchCandidate): Prisma.TransactionWhereInput {
  const tolerance = amountTolerance(occurrence.amountCents);
  return {
    accountId: occurrence.accountId,
    date: {
      gte: toDbDate(addDays(occurrence.date, -MATCH_WINDOW_DAYS)),
      lte: toDbDate(addDays(occurrence.date, MATCH_WINDOW_DAYS)),
    },
    amountCents: {
      gte: occurrence.amountCents - tolerance,
      lte: occurrence.amountCents + tolerance,
    },
  };
}

/** UC-143. `reference` só muda nos testes. */
export async function listOverdueOutflows(
  prisma: PrismaClient,
  workspaceId: string,
  reference: ISODate = today(),
): Promise<OverdueOccurrencesResponse> {
  const yesterday = addDays(reference, -1);
  const expansion = await expandSinceFirst(prisma, workspaceId, yesterday, yesterday);

  const overdue = expansion.items
    .filter((item) => item.type === 'EXPENSE')
    .flatMap((item) =>
      (expansion.byItem.get(item.id) ?? [])
        .filter((occurrence) => occurrence.status === 'PENDING')
        .map((occurrence) => occurrenceDto(item, occurrence, expansion)),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.itemName.localeCompare(b.itemName));
  if (overdue.length === 0) return { occurrences: [] };

  const estimated = overdue.filter((occurrence) => occurrence.amountCents > 0);
  const [accounts, transactions] = await Promise.all([
    prisma.account.findMany({
      where: { workspaceId, id: { in: overdue.map((occurrence) => occurrence.accountId) } },
      select: { id: true, name: true },
    }),
    estimated.length === 0
      ? []
      : readTransactionsBy(prisma, {
          workspaceId,
          deletedAt: null,
          type: 'EXPENSE',
          // Já ligado a um previsto é de outra ocorrência, e o acerto de saldo
          // (UC-037) não é pagamento de nada.
          plannedItemId: null,
          isAdjustment: false,
          OR: estimated.map(nearby),
        }),
  ]);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));

  // O filtro acima já garantiu que são despesas; aqui o tipo fica dito.
  const payments = transactions.map((transaction) => ({
    ...transaction,
    type: 'EXPENSE' as const,
  }));

  return {
    occurrences: overdue.map((occurrence): OverdueOccurrence => ({
      ...occurrence,
      accountName: accountNames.get(occurrence.accountId) ?? '',
      daysLate: daysBetween(occurrence.date, reference),
      likelyTransactions: likelyTransactions(occurrence, payments).slice(0, MAX_SUGGESTIONS),
    })),
  };
}
