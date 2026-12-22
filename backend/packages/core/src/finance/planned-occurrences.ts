/**
 * UC-081, UC-082, UC-086, UC-087, UC-088: as ocorrências previstas.
 *
 * A leitura acontece em DUAS passadas pela mesma função pura, e isso é
 * deliberado. A primeira descobre quais datas o período tem; só então é
 * possível perguntar ao banco quais delas já viraram transação, sem adivinhar
 * uma janela. A segunda passada recebe essa resposta e deixa o `domain` decidir
 * a situação de cada uma — inclusive a regra de que existir transação vence o
 * "não vai acontecer". Uma função pura chamada duas vezes custa nada; a regra em
 * dois lugares custaria caro.
 */

import type {
  ConfirmOccurrenceInput,
  Occurrence,
  OccurrencesQuery,
  OccurrencesResponse,
  PlannedVsActual,
  PlannedVsActualRow,
  Transaction,
} from '@fina/contracts';
import {
  expandOccurrences,
  occurrenceAmount,
  plannedDates,
  type Occurrence as ComputedOccurrence,
  type PlannedItemSpec,
  type PlannedOverrideSpec,
} from '@fina/domain';
import type { PrismaClient, PrismaTx } from '@fina/db';
import { addDays, financialMonthRange, today, uuidv7, type ISODate } from '@fina/utils';
import { audit } from '../audit';
import { readSettings } from '../auth/profile';
import { ConflictError, NotFoundError, requireWorkspace, type Ctx } from '../ctx';
import { isUniqueViolation, withTransaction } from '../transaction';
import { fromDbDate, toDbDate } from './db-dates';
import { contributeToGoal } from './goals';
import { emitOccurrenceConfirmed, emitOccurrenceReminder } from './planned-events';
import { toSpec } from './planned-items';
import { assertPostable } from './postable';
import { assertInvoiceUnlocked, resolveInvoiceFor } from './invoice-resolution';
import { emitTransactionEvent } from './transaction-events';
import { readTransactionInTx } from './transactions';

/** Quantos meses de histórico a média de item `VARIABLE` considera (UC-075). */
const ESTIMATE_LOOKBACK_MONTHS = 24;

/**
 * Até quando o cron de confirmação automática volta no tempo.
 *
 * Sem limite, cadastrar hoje um item com `autoConfirm` e início há dois anos
 * criaria 24 transações na primeira execução do cron. Com o limite, ele
 * confirma o que é recente e o resto fica para confirmação manual — que é o que
 * a pessoa espera de um débito automático.
 */
const AUTO_CONFIRM_LOOKBACK_DAYS = 60;

/** Até quando o lembrete de atraso reclama de uma ocorrência (UC-087). */
const OVERDUE_LOOKBACK_DAYS = 30;

const itemSelect = {
  id: true,
  name: true,
  type: true,
  accountId: true,
  categoryId: true,
  goalId: true,
  frequency: true,
  interval: true,
  dayOfMonth: true,
  dayOfWeek: true,
  startDate: true,
  endDate: true,
  amountMode: true,
  amountCents: true,
  minCents: true,
  maxCents: true,
  estimateFromLastN: true,
  estimateMode: true,
  certainty: true,
  autoConfirm: true,
  active: true,
} as const;

interface ItemRow {
  id: string;
  name: string;
  type: 'INCOME' | 'EXPENSE';
  accountId: string;
  categoryId: string;
  goalId: string | null;
  frequency: PlannedItemSpec['frequency'];
  interval: number;
  dayOfMonth: number | null;
  dayOfWeek: number | null;
  startDate: Date;
  endDate: Date | null;
  amountMode: PlannedItemSpec['amountMode'];
  amountCents: number | null;
  minCents: number | null;
  maxCents: number | null;
  estimateFromLastN: number | null;
  estimateMode: PlannedItemSpec['estimateMode'];
  certainty: PlannedItemSpec['certainty'];
  autoConfirm: boolean;
  active: boolean;
}

interface RealizedRow {
  id: string;
  plannedItemId: string | null;
  plannedDate: Date | null;
  amountCents: number;
}

/** A chave de uma ocorrência: item mais data original. */
const keyOf = (plannedItemId: string, occurrenceDate: ISODate): string =>
  `${plannedItemId}:${occurrenceDate}`;

function groupOverrides(
  rows: Array<{
    plannedItemId: string;
    occurrenceDate: Date;
    status: PlannedOverrideSpec['status'];
    amountCents: number | null;
    newDate: Date | null;
    note: string | null;
  }>,
): Map<string, PlannedOverrideSpec[]> {
  const byItem = new Map<string, PlannedOverrideSpec[]>();
  for (const row of rows) {
    const list = byItem.get(row.plannedItemId) ?? [];
    list.push({
      occurrenceDate: fromDbDate(row.occurrenceDate),
      status: row.status,
      amountCents: row.amountCents,
      newDate: row.newDate ? fromDbDate(row.newDate) : null,
    });
    byItem.set(row.plannedItemId, list);
  }
  return byItem;
}

/**
 * A média das últimas N realizações de cada item `VARIABLE` (UC-075).
 *
 * Uma consulta para todos os itens, cortada por data: `take` do Prisma é global,
 * não por grupo, então o corte de N acontece em memória — com o limite de
 * meses garantindo que o que vem do banco seja pequeno.
 */
async function estimatesFor(
  prisma: PrismaClient | PrismaTx,
  workspaceId: string,
  items: ItemRow[],
  reference: ISODate,
): Promise<Map<string, number>> {
  const variable = items.filter(
    (item) => item.amountMode === 'VARIABLE' && item.estimateFromLastN !== null,
  );
  if (variable.length === 0) return new Map();

  const since = addDays(reference, -30 * ESTIMATE_LOOKBACK_MONTHS);
  const rows = await prisma.transaction.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      plannedItemId: { in: variable.map((i) => i.id) },
      date: { gte: toDbDate(since) },
    },
    orderBy: { date: 'desc' },
    select: { plannedItemId: true, amountCents: true },
  });

  const byItem = new Map<string, number[]>();
  for (const row of rows) {
    if (!row.plannedItemId) continue;
    const list = byItem.get(row.plannedItemId) ?? [];
    list.push(row.amountCents);
    byItem.set(row.plannedItemId, list);
  }

  const estimates = new Map<string, number>();
  for (const item of variable) {
    const history = byItem.get(item.id) ?? [];
    const n = item.estimateFromLastN ?? 0;
    const sample = history.slice(0, n);
    if (sample.length === 0) continue;
    estimates.set(
      item.id,
      Math.round(sample.reduce((total, value) => total + value, 0) / sample.length),
    );
  }
  return estimates;
}

export interface Expansion {
  items: ItemRow[];
  /** Por item, as ocorrências já com situação e valor. */
  byItem: Map<string, ComputedOccurrence[]>;
  /** Por chave de ocorrência, a transação que a realizou. */
  realized: Map<string, RealizedRow>;
  /** Por chave de ocorrência, a observação da exceção. */
  notes: Map<string, string | null>;
}

/**
 * O núcleo compartilhado por tudo que lê ocorrências: a tela, o relatório, os
 * dois crons e a previsão da etapa 5. Ter um caminho só é o que garante que
 * eles nunca discordem sobre o que existe.
 */
export async function expand(
  prisma: PrismaClient | PrismaTx,
  workspaceId: string,
  from: ISODate,
  to: ISODate,
  filter: { plannedItemId?: string; autoConfirmOnly?: boolean; includeInactive?: boolean } = {},
): Promise<Expansion> {
  const items = (await prisma.plannedItem.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      ...(filter.includeInactive ? {} : { active: true }),
      ...(filter.plannedItemId ? { id: filter.plannedItemId } : {}),
      ...(filter.autoConfirmOnly ? { autoConfirm: true } : {}),
    },
    orderBy: { name: 'asc' },
    select: itemSelect,
  })) as ItemRow[];

  if (items.length === 0) {
    return { items, byItem: new Map(), realized: new Map(), notes: new Map() };
  }

  const ids = items.map((item) => item.id);

  const overrideRows = await prisma.plannedOverride.findMany({
    where: { plannedItemId: { in: ids } },
    select: {
      plannedItemId: true,
      occurrenceDate: true,
      status: true,
      amountCents: true,
      newDate: true,
      note: true,
    },
  });
  const overridesByItem = groupOverrides(overrideRows);

  const notes = new Map<string, string | null>();
  for (const row of overrideRows) {
    notes.set(keyOf(row.plannedItemId, fromDbDate(row.occurrenceDate)), row.note);
  }

  const specs = new Map(items.map((item) => [item.id, toSpec(item)]));
  const estimates = await estimatesFor(prisma, workspaceId, items, from);

  // Primeira passada: quais datas o período tem.
  const candidates = new Set<string>();
  for (const item of items) {
    const spec = specs.get(item.id);
    if (!spec) continue;
    for (const occurrence of expandOccurrences(spec, overridesByItem.get(item.id) ?? [], from, to, {
      estimatedCents: estimates.get(item.id) ?? null,
    })) {
      candidates.add(occurrence.occurrenceDate);
    }
  }

  const realizedRows =
    candidates.size === 0
      ? []
      : ((await prisma.transaction.findMany({
          where: {
            workspaceId,
            deletedAt: null,
            plannedItemId: { in: ids },
            plannedDate: { in: [...candidates].map(toDbDate) },
          },
          select: { id: true, plannedItemId: true, plannedDate: true, amountCents: true },
        })) as RealizedRow[]);

  const realized = new Map<string, RealizedRow>();
  const realizedDatesByItem = new Map<string, ISODate[]>();
  for (const row of realizedRows) {
    if (!row.plannedItemId || !row.plannedDate) continue;
    const date = fromDbDate(row.plannedDate);
    realized.set(keyOf(row.plannedItemId, date), row);
    const list = realizedDatesByItem.get(row.plannedItemId) ?? [];
    list.push(date);
    realizedDatesByItem.set(row.plannedItemId, list);
  }

  // Segunda passada: agora o `domain` sabe o que já aconteceu.
  const byItem = new Map<string, ComputedOccurrence[]>();
  for (const item of items) {
    const spec = specs.get(item.id);
    if (!spec) continue;
    byItem.set(
      item.id,
      expandOccurrences(spec, overridesByItem.get(item.id) ?? [], from, to, {
        realized: realizedDatesByItem.get(item.id) ?? [],
        estimatedCents: estimates.get(item.id) ?? null,
      }),
    );
  }

  return { items, byItem, realized, notes };
}

/**
 * A mesma expansão, começando no previsto mais antigo do espaço.
 *
 * Para quem precisa do atraso inteiro: conta vencida e não confirmada continua
 * sendo conta a pagar, tenha 10 ou 100 dias. O "livre até o fim do mês" (UC-141)
 * e a lista de atrasados (UC-143) usam esta porta para nunca discordarem sobre
 * o que está atrasado.
 */
export async function expandSinceFirst(
  prisma: PrismaClient | PrismaTx,
  workspaceId: string,
  latestStart: ISODate,
  to: ISODate,
): Promise<Expansion> {
  const oldest = await prisma.plannedItem.aggregate({
    where: { workspaceId, deletedAt: null, active: true },
    _min: { startDate: true },
  });
  const first = oldest._min.startDate ? fromDbDate(oldest._min.startDate) : latestStart;
  return expand(prisma, workspaceId, first < latestStart ? first : latestStart, to);
}

export function occurrenceDto(
  item: ItemRow,
  occurrence: ComputedOccurrence,
  expansion: Expansion,
): Occurrence {
  const key = keyOf(item.id, occurrence.occurrenceDate);
  const transaction = expansion.realized.get(key);

  return {
    plannedItemId: item.id,
    itemName: item.name,
    type: item.type,
    accountId: item.accountId,
    categoryId: item.categoryId,
    occurrenceDate: occurrence.occurrenceDate,
    date: occurrence.date,
    amountCents: occurrence.amountCents,
    minCents: occurrence.minCents,
    maxCents: occurrence.maxCents,
    certainty: occurrence.certainty,
    status: occurrence.status,
    postponed: occurrence.postponed,
    adjusted: occurrence.adjusted,
    estimated: occurrence.estimated,
    transactionId: transaction?.id ?? null,
    realizedAmountCents: transaction?.amountCents ?? null,
    note: expansion.notes.get(key) ?? null,
  };
}

// -------------------------------------------------------------------- leitura

/** UC-081. */
export async function listOccurrences(
  prisma: PrismaClient,
  workspaceId: string,
  query: OccurrencesQuery,
): Promise<OccurrencesResponse> {
  const expansion = await expand(prisma, workspaceId, query.from, query.to, {
    plannedItemId: query.plannedItemId,
  });

  const occurrences: Occurrence[] = [];
  for (const item of expansion.items) {
    for (const occurrence of expansion.byItem.get(item.id) ?? []) {
      occurrences.push(occurrenceDto(item, occurrence, expansion));
    }
  }

  occurrences.sort((a, b) => a.date.localeCompare(b.date) || a.itemName.localeCompare(b.itemName));

  let plannedIncomeCents = 0;
  let plannedExpenseCents = 0;
  let pendingCount = 0;
  let realizedCount = 0;
  let skippedCount = 0;

  for (const occurrence of occurrences) {
    if (occurrence.status === 'REALIZED') realizedCount += 1;
    else if (occurrence.status === 'SKIPPED') skippedCount += 1;
    else {
      pendingCount += 1;
      if (occurrence.type === 'INCOME') plannedIncomeCents += occurrence.amountCents;
      else plannedExpenseCents += occurrence.amountCents;
    }
  }

  return {
    occurrences,
    totals: {
      plannedIncomeCents,
      plannedExpenseCents,
      pendingCount,
      realizedCount,
      skippedCount,
    },
  };
}

/**
 * UC-088 — previsto × realizado do mês, respeitando o `monthStartDay` de quem
 * pergunta (UC-011): quem recebe dia 5 quer o mês começando no dia 5.
 */
export async function plannedVsActual(ctx: Ctx, month: string): Promise<PlannedVsActual> {
  const workspaceId = requireWorkspace(ctx);

  const user = await ctx.prisma.user.findUnique({
    where: { id: ctx.actorId },
    select: { settings: true },
  });
  const { monthStartDay } = readSettings(user?.settings);
  const { start: from, end: to } = financialMonthRange(`${month}-01`, monthStartDay);

  // Inclui os pausados: o relatório é histórico, e um item pausado no meio do
  // mês ainda tem o que foi confirmado antes da pausa.
  const expansion = await expand(ctx.prisma, workspaceId, from, to, { includeInactive: true });

  const categoryNames = new Map(
    (
      await ctx.prisma.category.findMany({
        where: { workspaceId, id: { in: expansion.items.map((i) => i.categoryId) } },
        select: { id: true, name: true },
      })
    ).map((c) => [c.id, c.name]),
  );

  const rows: PlannedVsActualRow[] = [];
  const totals = {
    plannedIncomeCents: 0,
    actualIncomeCents: 0,
    plannedExpenseCents: 0,
    actualExpenseCents: 0,
    pendingIncomeCents: 0,
    pendingExpenseCents: 0,
  };

  for (const item of expansion.items) {
    const occurrences = expansion.byItem.get(item.id) ?? [];
    if (occurrences.length === 0) continue;

    let plannedCents = 0;
    let realizedPlannedCents = 0;
    let actualCents = 0;
    let pendingCents = 0;
    let skippedCents = 0;
    let realized = 0;
    let pending = 0;
    let skipped = 0;

    for (const occurrence of occurrences) {
      plannedCents += occurrence.amountCents;

      switch (occurrence.status) {
        case 'REALIZED': {
          realized += 1;
          realizedPlannedCents += occurrence.amountCents;
          const transaction = expansion.realized.get(keyOf(item.id, occurrence.occurrenceDate));
          actualCents += transaction?.amountCents ?? 0;
          break;
        }
        case 'SKIPPED':
          skipped += 1;
          skippedCents += occurrence.amountCents;
          break;
        default:
          pending += 1;
          pendingCents += occurrence.amountCents;
      }
    }

    rows.push({
      plannedItemId: item.id,
      itemName: item.name,
      type: item.type,
      categoryId: item.categoryId,
      categoryName: categoryNames.get(item.categoryId) ?? '',
      plannedCents,
      realizedPlannedCents,
      actualCents,
      differenceCents: actualCents - realizedPlannedCents,
      pendingCents,
      skippedCents,
      occurrences: occurrences.length,
      realized,
      pending,
      skipped,
    });

    if (item.type === 'INCOME') {
      totals.plannedIncomeCents += plannedCents;
      totals.actualIncomeCents += actualCents;
      totals.pendingIncomeCents += pendingCents;
    } else {
      totals.plannedExpenseCents += plannedCents;
      totals.actualExpenseCents += actualCents;
      totals.pendingExpenseCents += pendingCents;
    }
  }

  rows.sort((a, b) => a.type.localeCompare(b.type) || b.plannedCents - a.plannedCents);

  return { month, from, to, rows, totals };
}

// ---------------------------------------------------------------- confirmação

export interface ConfirmOptions {
  /** `true` = veio do cron (UC-086). Só isso vira notificação (§6.2). */
  automatic?: boolean;
}

/** A observação do aporte que nasce de um previsto. O desfazer a reconhece (UC-142). */
export const PLANNED_CONTRIBUTION_PREFIX = 'Previsto: ';

export interface OpenOccurrence {
  item: ItemRow;
  override: PlannedOverrideSpec | null;
  plannedAmountCents: number;
}

/**
 * A ocorrência que ainda pode acontecer, ou o motivo de não poder.
 *
 * Confirmar (UC-082) e vincular (UC-142) dizem a mesma coisa sobre a ocorrência
 * e por isso recusam pelos mesmos motivos. Que ela já tenha acontecido NÃO é
 * visto aqui: quem garante é a unique parcial, na escrita.
 */
export async function loadOpenOccurrence(
  tx: PrismaTx,
  workspaceId: string,
  plannedItemId: string,
  date: ISODate,
): Promise<OpenOccurrence> {
  const item = (await tx.plannedItem.findFirst({
    where: { id: plannedItemId, workspaceId, deletedAt: null },
    select: itemSelect,
  })) as ItemRow | null;
  if (!item) throw new NotFoundError('Previsto');

  if (!item.active) {
    throw new ConflictError(
      `"${item.name}" está pausado. Retome o previsto antes de confirmar.`,
      'PLANNED_ITEM_PAUSED',
    );
  }

  const spec = toSpec(item);

  const overrideRow = await tx.plannedOverride.findUnique({
    where: {
      plannedItemId_occurrenceDate: { plannedItemId: item.id, occurrenceDate: toDbDate(date) },
    },
  });

  const override: PlannedOverrideSpec | null = overrideRow
    ? {
        occurrenceDate: fromDbDate(overrideRow.occurrenceDate),
        status: overrideRow.status,
        amountCents: overrideRow.amountCents,
        newDate: overrideRow.newDate ? fromDbDate(overrideRow.newDate) : null,
      }
    : null;

  if (override?.status === 'SKIPPED') {
    throw new ConflictError(
      'Esta ocorrência está marcada como "não vai acontecer". Desfaça a marcação antes de confirmar.',
      'OCCURRENCE_SKIPPED',
    );
  }

  // A data precisa ser uma ocorrência DE VERDADE deste item, senão a unique
  // parcial passaria a proteger uma chave que o planejamento nunca gerou.
  // `plannedDates` é consultada, e não `expandOccurrences`: aqui interessa a
  // grade original, que é justamente onde a identidade vive.
  if (plannedDates(spec, date, date).length === 0) {
    throw new NotFoundError('Ocorrência');
  }

  const estimates = await estimatesFor(tx, workspaceId, [item], date);
  const plannedAmountCents = occurrenceAmount(spec, override, estimates.get(item.id) ?? null);

  return { item, override, plannedAmountCents };
}

/** O 409 de quem chegou depois, com a mesma frase nos dois caminhos. */
export function alreadyConfirmed(date: ISODate): ConflictError {
  return new ConflictError(
    `A ocorrência de ${date} já foi confirmada.`,
    'OCCURRENCE_ALREADY_CONFIRMED',
  );
}

/**
 * UC-082 — a ocorrência vira transação com o valor REAL.
 *
 * `plannedDate` recebe a data ORIGINAL, nunca a nova de um adiamento: é a
 * unique parcial `(plannedItemId, plannedDate)` que impede confirmar duas vezes,
 * e é ela que torna o cron do UC-086 seguro em reexecução.
 */
export async function confirmOccurrence(
  ctx: Ctx,
  input: ConfirmOccurrenceInput,
  options: ConfirmOptions = {},
): Promise<Transaction> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const { item, override, plannedAmountCents } = await loadOpenOccurrence(
      tx,
      workspaceId,
      input.plannedItemId,
      input.date,
    );

    // Onde o dinheiro andou: o que o usuário informou, a data nova do adiamento
    // ou a própria data da ocorrência — nesta ordem.
    const paidDate = input.paidDate ?? override?.newDate ?? input.date;

    const accountId = input.accountId ?? item.accountId;
    const account = await tx.account.findFirst({
      where: { id: accountId, workspaceId, deletedAt: null },
    });
    if (!account) throw new NotFoundError('Conta');
    assertPostable(account);

    // Previsto que cai num cartão (a assinatura, a mensalidade) resolve a
    // fatura como qualquer outra compra. Sem isto, a confirmação — inclusive a
    // do cron — criaria compra de cartão sem fatura, invisível para o UC-065.
    const invoiceId =
      account.type === 'CREDIT_CARD'
        ? await resolveInvoiceFor(tx, workspaceId, accountId, paidDate)
        : null;
    if (invoiceId) await assertInvoiceUnlocked(tx, workspaceId, invoiceId);

    const id = uuidv7();
    try {
      await tx.transaction.create({
        data: {
          id,
          workspaceId,
          type: item.type,
          status: 'CLEARED',
          date: toDbDate(paidDate),
          amountCents: input.amountCents,
          description: item.name,
          notes: input.notes ?? null,
          accountId,
          categoryId: item.categoryId,
          invoiceId,
          plannedItemId: item.id,
          plannedDate: toDbDate(input.date),
          createdById: ctx.actorId,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw alreadyConfirmed(input.date);
      }
      throw error;
    }

    // UC-104: o aporte na meta nasce junto com a transação, na mesma escrita —
    // e por `contributeToGoal`, não por um create solto, para que a conclusão
    // da meta (UC-103) seja detectada também quando quem confirmou foi o cron.
    if (item.goalId) {
      await contributeToGoal(
        txCtx,
        item.goalId,
        {
          amountCents: input.amountCents,
          date: paidDate,
          note: `${PLANNED_CONTRIBUTION_PREFIX}${item.name}`,
          transactionId: id,
        },
        { automatic: options.automatic ?? false },
      );
    }

    const month = paidDate.slice(0, 7);

    await audit(tx, ctx, 'Transaction', id, 'CREATE', null, {
      plannedItemId: item.id,
      plannedDate: input.date,
      amountCents: input.amountCents,
      plannedAmountCents,
      automatic: options.automatic ?? false,
    });

    // DOIS eventos, de propósito. `transaction.created` é o que o alerta de
    // orçamento e o dashboard escutam (etapa 7): para eles isto é uma transação
    // como qualquer outra. `planned.occurrence_confirmed` é o que a notificação
    // e a previsão escutam, e carrega o que só a confirmação sabe — quanto
    // estava previsto e se foi o cron que agiu.
    await emitTransactionEvent(txCtx, 'created', {
      transactionIds: [id],
      accountIds: [accountId],
      categoryIds: [item.categoryId],
      months: [month],
    });

    await emitOccurrenceConfirmed(txCtx, {
      plannedItemId: item.id,
      itemName: item.name,
      occurrenceDate: input.date,
      transactionId: id,
      amountCents: input.amountCents,
      plannedAmountCents,
      accountId,
      categoryId: item.categoryId,
      month,
      automatic: options.automatic ?? false,
    });

    return readTransactionInTx(tx, id);
  });
}

// ------------------------------------------------------------------ crons

/** Os workspaces que têm algo a processar. Evita varrer quem não planeja. */
export async function workspacesWithPlanning(prisma: PrismaClient): Promise<string[]> {
  const rows = await prisma.plannedItem.findMany({
    where: { deletedAt: null, active: true },
    distinct: ['workspaceId'],
    select: { workspaceId: true },
  });
  return rows.map((row) => row.workspaceId);
}

export interface AutoConfirmResult {
  confirmed: number;
  /**
   * Bateram no unique parcial. Costuma ser ZERO mesmo quando o cron roda duas
   * vezes: a expansão já devolve a ocorrência como realizada e ela é ignorada
   * antes de qualquer escrita. Este contador só sobe na corrida de verdade —
   * duas réplicas confirmando a mesma ocorrência no mesmo instante.
   */
  alreadyDone: number;
  failed: number;
}

/**
 * UC-086 — confirma sozinho o que é automático, num workspace.
 *
 * Uma transação por ocorrência, de propósito: a idempotência é por ocorrência,
 * e uma que falhe não pode desfazer as que deram certo.
 *
 * A proteção contra duplicar tem duas camadas. A de cima é esta leitura, que
 * enxerga o que já virou transação e não tenta de novo. A de baixo é o unique
 * parcial `(plannedItemId, plannedDate)`, que é a garantia de verdade — a de
 * cima é otimização, e nenhuma corrida passa pela de baixo.
 */
export async function autoConfirmDue(
  ctx: Ctx,
  reference: ISODate = today(),
): Promise<AutoConfirmResult> {
  const workspaceId = requireWorkspace(ctx);
  const from = addDays(reference, -AUTO_CONFIRM_LOOKBACK_DAYS);

  const expansion = await expand(ctx.prisma, workspaceId, from, reference, {
    autoConfirmOnly: true,
  });

  const result: AutoConfirmResult = { confirmed: 0, alreadyDone: 0, failed: 0 };

  for (const item of expansion.items) {
    for (const occurrence of expansion.byItem.get(item.id) ?? []) {
      if (occurrence.status !== 'PENDING') continue;

      try {
        await confirmOccurrence(
          ctx,
          {
            plannedItemId: item.id,
            date: occurrence.occurrenceDate,
            amountCents: occurrence.amountCents,
          },
          { automatic: true },
        );
        result.confirmed += 1;
      } catch (error) {
        // Rodar duas vezes no mesmo dia é esperado, não é erro: a segunda
        // execução encontra a transação já criada e segue.
        if (error instanceof ConflictError && error.code === 'OCCURRENCE_ALREADY_CONFIRMED') {
          result.alreadyDone += 1;
        } else {
          result.failed += 1;
        }
      }
    }
  }

  return result;
}

export interface ReminderResult {
  due: number;
  overdue: number;
}

/**
 * UC-087 — o que vence hoje e o que já venceu sem ser confirmado.
 *
 * Um evento por workspace com a LISTA, não um por ocorrência: senão a pessoa
 * recebe cinco avisos de manhã em vez de um resumo.
 */
export async function publishReminders(
  ctx: Ctx,
  reference: ISODate = today(),
): Promise<ReminderResult> {
  const workspaceId = requireWorkspace(ctx);
  const from = addDays(reference, -OVERDUE_LOOKBACK_DAYS);

  const expansion = await expand(ctx.prisma, workspaceId, from, reference);

  const due: Array<{
    plannedItemId: string;
    itemName: string;
    occurrenceDate: string;
    date: string;
    amountCents: number;
    type: 'INCOME' | 'EXPENSE';
  }> = [];
  const overdue: typeof due = [];

  for (const item of expansion.items) {
    for (const occurrence of expansion.byItem.get(item.id) ?? []) {
      if (occurrence.status !== 'PENDING') continue;

      const entry = {
        plannedItemId: item.id,
        itemName: item.name,
        occurrenceDate: occurrence.occurrenceDate,
        date: occurrence.date,
        amountCents: occurrence.amountCents,
        type: item.type,
      };

      if (occurrence.date === reference) due.push(entry);
      else if (occurrence.date < reference) overdue.push(entry);
    }
  }

  if (due.length === 0 && overdue.length === 0) return { due: 0, overdue: 0 };

  await withTransaction(ctx, async (txCtx) => {
    if (due.length > 0) await emitOccurrenceReminder(txCtx, 'due', due);
    if (overdue.length > 0) await emitOccurrenceReminder(txCtx, 'overdue', overdue);
  });

  return { due: due.length, overdue: overdue.length };
}
