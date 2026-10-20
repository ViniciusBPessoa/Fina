/**
 * UC-074 a UC-080, UC-083 a UC-085: os itens previstos e suas exceções.
 *
 * Duas invariantes atravessam o arquivo:
 *
 *   1. **A ocorrência não é gravada.** O banco guarda o ITEM (a regra) e as
 *      EXCEÇÕES (`PlannedOverride`). Um item mensal sem fim geraria linhas para
 *      sempre, e cada edição teria que reescrever o futuro. Quem produz as
 *      ocorrências é `expandOccurrences`, na leitura.
 *
 *   2. **A exceção é identificada pela data ORIGINAL.** `occurrenceDate` nunca
 *      é a data nova de um adiamento. É o que liga override, ocorrência e
 *      transação confirmada, e o que sustenta a idempotência (UC-084).
 */

import type {
  CreatePlannedItemInput,
  ListPlannedItemsQuery,
  PlannedItem,
  PlannedItemsResponse,
  UpdatePlannedItemInput,
  UpsertOverridesInput,
} from '@fina/contracts';
import { assertPlannedItemShape, plannedDates, type PlannedItemSpec } from '@fina/domain';
import type { Prisma, PrismaClient, PrismaTx } from '@fina/db';
import { uuidv7, type ISODate } from '@fina/utils';
import { audit } from '../audit';
import { ConflictError, NotFoundError, ValidationError, requireWorkspace, type Ctx } from '../ctx';
import { withTransaction } from '../transaction';
import { fromDbDate, toDbDate } from './db-dates';
import { emitPlannedItemChanged } from './planned-events';
import { assertPostable } from './postable';

const plannedItemSelect = {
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
  createdAt: true,
  account: { select: { name: true } },
  category: { select: { name: true } },
  // Quantas ocorrências já viraram transação. O filtro de `deletedAt` importa:
  // uma confirmação desfeita (UC-051) volta a contar como pendente.
  _count: { select: { transactions: { where: { deletedAt: null } } } },
} satisfies Prisma.PlannedItemSelect;

type PlannedItemRow = Prisma.PlannedItemGetPayload<{ select: typeof plannedItemSelect }>;

function toDto(row: PlannedItemRow): PlannedItem {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    accountId: row.accountId,
    accountName: row.account.name,
    categoryId: row.categoryId,
    categoryName: row.category.name,
    goalId: row.goalId,
    frequency: row.frequency,
    interval: row.interval,
    dayOfMonth: row.dayOfMonth,
    dayOfWeek: row.dayOfWeek,
    startDate: fromDbDate(row.startDate),
    endDate: row.endDate ? fromDbDate(row.endDate) : null,
    amountMode: row.amountMode,
    amountCents: row.amountCents,
    minCents: row.minCents,
    maxCents: row.maxCents,
    estimateFromLastN: row.estimateFromLastN,
    estimateMode: row.estimateMode,
    certainty: row.certainty,
    autoConfirm: row.autoConfirm,
    active: row.active,
    realizedCount: row._count.transactions,
    createdAt: row.createdAt.toISOString(),
  };
}

/** A forma que o `domain` entende. As datas viram texto; nada de `Date`. */
export function toSpec(row: {
  id: string;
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
}): PlannedItemSpec {
  return {
    id: row.id,
    frequency: row.frequency,
    interval: row.interval,
    dayOfMonth: row.dayOfMonth,
    dayOfWeek: row.dayOfWeek,
    startDate: fromDbDate(row.startDate),
    endDate: row.endDate ? fromDbDate(row.endDate) : null,
    amountMode: row.amountMode,
    amountCents: row.amountCents,
    minCents: row.minCents,
    maxCents: row.maxCents,
    estimateFromLastN: row.estimateFromLastN,
    estimateMode: row.estimateMode,
    certainty: row.certainty,
  };
}

// -------------------------------------------------------------------- leitura

/** UC-079: o pausado continua na lista, marcado, mas fora da previsão. */
export async function listPlannedItems(
  prisma: PrismaClient,
  workspaceId: string,
  query: ListPlannedItemsQuery = { includeInactive: false },
): Promise<PlannedItemsResponse> {
  const rows = await prisma.plannedItem.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      ...(query.includeInactive ? {} : { active: true }),
    },
    // Ativos primeiro: `desc` num booleano do Postgres põe `true` na frente.
    orderBy: [{ active: 'desc' }, { name: 'asc' }],
    select: plannedItemSelect,
  });

  return { items: rows.map(toDto) };
}

export async function getPlannedItem(
  prisma: PrismaClient,
  workspaceId: string,
  plannedItemId: string,
): Promise<PlannedItem> {
  const row = await prisma.plannedItem.findFirst({
    where: { id: plannedItemId, workspaceId, deletedAt: null },
    select: plannedItemSelect,
  });
  if (!row) throw new NotFoundError('Previsto');
  return toDto(row);
}

// -------------------------------------------------------------------- escrita

interface PreparedItem {
  name: string;
  type: 'INCOME' | 'EXPENSE';
  accountId: string;
  categoryId: string;
  goalId: string | null;
  frequency: PlannedItemSpec['frequency'];
  interval: number;
  dayOfMonth: number | null;
  dayOfWeek: number | null;
  startDate: ISODate;
  endDate: ISODate | null;
  amountMode: PlannedItemSpec['amountMode'];
  amountCents: number | null;
  minCents: number | null;
  maxCents: number | null;
  estimateFromLastN: number | null;
  estimateMode: PlannedItemSpec['estimateMode'];
  certainty: PlannedItemSpec['certainty'];
  autoConfirm: boolean;
}

/**
 * Valida a forma final contra o banco — igual na criação e na edição, e na
 * edição sobre o registro JÁ mesclado. É o que impede um `PATCH` de um campo só
 * de produzir uma combinação que a criação teria recusado.
 */
async function prepare(
  tx: PrismaTx,
  workspaceId: string,
  data: PreparedItem,
  previousAccountId?: string,
): Promise<void> {
  const account = await tx.account.findFirst({
    where: { id: data.accountId, workspaceId, deletedAt: null },
  });
  if (!account) throw new NotFoundError('Conta');

  // Mesma leitura da etapa 3: conta arquivada só barra quando MUDOU, para que
  // corrigir um previsto antigo continue possível. Cartão barra sempre — um
  // previsto que aponta para cartão nunca conseguiria ser confirmado.
  if (data.accountId !== previousAccountId || account.type === 'CREDIT_CARD') {
    assertPostable(account);
  }

  const category = await tx.category.findFirst({
    where: { id: data.categoryId, workspaceId, deletedAt: null },
    select: { type: true },
  });
  if (!category) throw new NotFoundError('Categoria');
  if (category.type !== data.type) {
    throw new ValidationError(
      data.type === 'INCOME'
        ? 'Uma receita prevista precisa de categoria de receita'
        : 'Uma despesa prevista precisa de categoria de despesa',
      'CATEGORY_TYPE_MISMATCH',
    );
  }

  // A meta só passa a existir na etapa 5. Até lá nenhuma é encontrada, e um
  // previsto que aponta para meta inexistente é recusado — que é o correto.
  if (data.goalId) {
    const goal = await tx.goal.findFirst({
      where: { id: data.goalId, workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (!goal) throw new NotFoundError('Meta');
  }

  assertPlannedItemShape({ ...data, id: 'novo' });
}

/** UC-074, UC-075, UC-076, UC-077. */
export async function createPlannedItem(
  ctx: Ctx,
  input: CreatePlannedItemInput,
): Promise<PlannedItem> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const data: PreparedItem = {
      name: input.name,
      type: input.type,
      accountId: input.accountId,
      categoryId: input.categoryId,
      goalId: input.goalId ?? null,
      frequency: input.frequency,
      // `ONCE` ignora a repetição (§8.4): gravar 1 em vez do que veio evita um
      // registro que sugere uma regra inexistente.
      interval: input.frequency === 'ONCE' ? 1 : input.interval,
      dayOfMonth: input.frequency === 'ONCE' ? null : (input.dayOfMonth ?? null),
      dayOfWeek: input.frequency === 'WEEKLY' ? (input.dayOfWeek ?? null) : null,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      amountMode: input.amountMode,
      amountCents: input.amountCents ?? null,
      minCents: input.amountMode === 'RANGE' ? (input.minCents ?? null) : null,
      maxCents: input.amountMode === 'RANGE' ? (input.maxCents ?? null) : null,
      estimateFromLastN: input.amountMode === 'VARIABLE' ? (input.estimateFromLastN ?? null) : null,
      estimateMode: input.estimateMode,
      certainty: input.certainty,
      autoConfirm: input.autoConfirm,
    };

    await prepare(tx, workspaceId, data);

    const id = uuidv7();
    await tx.plannedItem.create({
      data: {
        id,
        workspaceId,
        ...data,
        startDate: toDbDate(data.startDate),
        endDate: data.endDate ? toDbDate(data.endDate) : null,
        createdById: ctx.actorId,
      },
    });

    await audit(tx, ctx, 'PlannedItem', id, 'CREATE', null, data);
    await emitPlannedItemChanged(txCtx, 'created', [id]);

    return readInTx(tx, id);
  });
}

/** UC-079 — vale para as ocorrências futuras; as confirmadas já são transações. */
export async function updatePlannedItem(
  ctx: Ctx,
  plannedItemId: string,
  input: UpdatePlannedItemInput,
): Promise<PlannedItem> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const current = await tx.plannedItem.findFirst({
      where: { id: plannedItemId, workspaceId, deletedAt: null },
    });
    if (!current) throw new NotFoundError('Previsto');

    const frequency = input.frequency ?? current.frequency;
    const amountMode = input.amountMode ?? current.amountMode;

    const merged: PreparedItem = {
      name: input.name ?? current.name,
      // `type` não é editável (§ contrato): trocar o sinal mudaria o de
      // ocorrências já confirmadas.
      type: current.type,
      accountId: input.accountId ?? current.accountId,
      categoryId: input.categoryId ?? current.categoryId,
      goalId: input.goalId === undefined ? current.goalId : (input.goalId ?? null),
      frequency,
      interval: frequency === 'ONCE' ? 1 : (input.interval ?? current.interval),
      dayOfMonth:
        frequency === 'ONCE'
          ? null
          : input.dayOfMonth === undefined
            ? current.dayOfMonth
            : (input.dayOfMonth ?? null),
      dayOfWeek:
        frequency === 'WEEKLY'
          ? input.dayOfWeek === undefined
            ? current.dayOfWeek
            : (input.dayOfWeek ?? null)
          : null,
      startDate: input.startDate ?? fromDbDate(current.startDate),
      endDate:
        input.endDate === undefined
          ? current.endDate
            ? fromDbDate(current.endDate)
            : null
          : (input.endDate ?? null),
      amountMode,
      amountCents:
        input.amountCents === undefined ? current.amountCents : (input.amountCents ?? null),
      minCents:
        amountMode === 'RANGE'
          ? input.minCents === undefined
            ? current.minCents
            : (input.minCents ?? null)
          : null,
      maxCents:
        amountMode === 'RANGE'
          ? input.maxCents === undefined
            ? current.maxCents
            : (input.maxCents ?? null)
          : null,
      estimateFromLastN:
        amountMode === 'VARIABLE'
          ? input.estimateFromLastN === undefined
            ? current.estimateFromLastN
            : (input.estimateFromLastN ?? null)
          : null,
      estimateMode: input.estimateMode ?? current.estimateMode,
      certainty: input.certainty ?? current.certainty,
      autoConfirm: input.autoConfirm ?? current.autoConfirm,
    };

    await prepare(tx, workspaceId, merged, current.accountId);

    await tx.plannedItem.update({
      where: { id: plannedItemId },
      data: {
        ...merged,
        startDate: toDbDate(merged.startDate),
        endDate: merged.endDate ? toDbDate(merged.endDate) : null,
      },
    });

    await audit(tx, ctx, 'PlannedItem', plannedItemId, 'UPDATE', current, merged);
    await emitPlannedItemChanged(txCtx, 'updated', [plannedItemId]);

    return readInTx(tx, plannedItemId);
  });
}

/** UC-079 — pausar tira da previsão sem apagar o histórico. */
export async function pausePlannedItem(
  ctx: Ctx,
  plannedItemId: string,
  active: boolean,
): Promise<PlannedItem> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const current = await tx.plannedItem.findFirst({
      where: { id: plannedItemId, workspaceId, deletedAt: null },
      select: { id: true, active: true },
    });
    if (!current) throw new NotFoundError('Previsto');

    if (current.active !== active) {
      await tx.plannedItem.update({ where: { id: plannedItemId }, data: { active } });
      await audit(
        tx,
        ctx,
        'PlannedItem',
        plannedItemId,
        'UPDATE',
        { active: current.active },
        { active },
      );
      await emitPlannedItemChanged(txCtx, 'paused', [plannedItemId]);
    }

    return readInTx(tx, plannedItemId);
  });
}

/** UC-080 — soft delete. As transações que ele gerou permanecem. */
export async function deletePlannedItem(ctx: Ctx, plannedItemId: string): Promise<void> {
  const workspaceId = requireWorkspace(ctx);

  await withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const current = await tx.plannedItem.findFirst({
      where: { id: plannedItemId, workspaceId, deletedAt: null },
    });
    if (!current) throw new NotFoundError('Previsto');

    await tx.plannedItem.update({
      where: { id: plannedItemId },
      data: { deletedAt: new Date(), active: false },
    });

    await audit(tx, ctx, 'PlannedItem', plannedItemId, 'DELETE', current, null);
    await emitPlannedItemChanged(txCtx, 'deleted', [plannedItemId]);
  });
}

// ------------------------------------------------------------------ overrides

export interface OverrideResult {
  saved: number;
  cleared: number;
}

/**
 * UC-078, UC-083, UC-084, UC-085 — as quatro ações numa função, porque no banco
 * são a mesma coisa: uma exceção numa data.
 *
 * `ADJUSTED` sem valor APAGA a exceção. É o que a célula esvaziada da grade
 * significa: "volte a usar o valor do item".
 */
export async function upsertOverrides(
  ctx: Ctx,
  plannedItemId: string,
  input: UpsertOverridesInput,
): Promise<OverrideResult> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const item = await tx.plannedItem.findFirst({
      where: { id: plannedItemId, workspaceId, deletedAt: null },
    });
    if (!item) throw new NotFoundError('Previsto');

    const spec = toSpec(item);

    // Exceção só existe sobre ocorrência que existe. Sem esta checagem a tabela
    // acumula linhas órfãs que nunca são aplicadas, e o usuário acha que salvou.
    for (const entry of input.entries) {
      if (plannedDates(spec, entry.occurrenceDate, entry.occurrenceDate).length === 0) {
        throw new ValidationError(
          `${entry.occurrenceDate} não é uma data deste previsto`,
          'NOT_AN_OCCURRENCE',
        );
      }
    }

    // Ocorrência já confirmada virou transação: mudar o plano dela não muda
    // nada, e dar a impressão de que mudou é pior que recusar.
    const realized = await tx.transaction.findMany({
      where: {
        plannedItemId,
        deletedAt: null,
        plannedDate: { in: input.entries.map((e) => toDbDate(e.occurrenceDate)) },
      },
      select: { plannedDate: true },
    });
    if (realized.length > 0) {
      const datas = realized
        .map((r) => (r.plannedDate ? fromDbDate(r.plannedDate) : '?'))
        .join(', ');
      throw new ConflictError(
        `${datas} já foi confirmada. Desfaça a confirmação antes de mudar o previsto.`,
        'OCCURRENCE_ALREADY_REALIZED',
      );
    }

    let saved = 0;
    let cleared = 0;

    for (const entry of input.entries) {
      const occurrenceDate = toDbDate(entry.occurrenceDate);
      const clearing = entry.status === 'ADJUSTED' && (entry.amountCents ?? null) === null;

      if (clearing) {
        const { count } = await tx.plannedOverride.deleteMany({
          where: { plannedItemId, occurrenceDate },
        });
        cleared += count;
        continue;
      }

      await tx.plannedOverride.upsert({
        where: { plannedItemId_occurrenceDate: { plannedItemId, occurrenceDate } },
        create: {
          id: uuidv7(),
          plannedItemId,
          occurrenceDate,
          status: entry.status,
          amountCents: entry.amountCents ?? null,
          newDate: entry.newDate ? toDbDate(entry.newDate) : null,
          note: entry.note ?? null,
          createdById: ctx.actorId,
        },
        update: {
          status: entry.status,
          amountCents: entry.amountCents ?? null,
          newDate: entry.newDate ? toDbDate(entry.newDate) : null,
          note: entry.note ?? null,
        },
      });
      saved += 1;
    }

    await audit(tx, ctx, 'PlannedItem', plannedItemId, 'UPDATE', null, {
      overrides: input.entries,
      saved,
      cleared,
    });
    await emitPlannedItemChanged(txCtx, 'overrides', [plannedItemId]);

    return { saved, cleared };
  });
}

async function readInTx(tx: PrismaTx, plannedItemId: string): Promise<PlannedItem> {
  const row = await tx.plannedItem.findUniqueOrThrow({
    where: { id: plannedItemId },
    select: plannedItemSelect,
  });
  return toDto(row);
}
