/**
 * UC-100 a UC-104: metas e aportes.
 *
 * A invariante deste arquivo: **a conclusão é detectada no aporte**, em um
 * lugar só. `contributeToGoal` é esse lugar, e tanto o aporte feito na tela
 * quanto o que nasce junto com a confirmação de um previsto (UC-104, inclusive
 * pelo cron) passam por ele. Se a detecção morasse no endpoint, a meta fechada
 * por um previsto automático nunca publicaria `goal.completed` — e o usuário
 * só descobriria olhando.
 *
 * O acumulado NÃO é uma coluna. É a soma dos aportes, na leitura, pelo mesmo
 * motivo do saldo (§8.6): uma coluna precisaria ser corrigida a cada aporte
 * apagado, e a primeira correção esquecida deixaria a meta mentindo para
 * sempre.
 */

import type {
  AddGoalContributionInput,
  CreateGoalInput,
  Goal,
  GoalContributionResult,
  GoalProjection,
  GoalsResponse,
  ListGoalsQuery,
  UpdateGoalInput,
} from '@fina/contracts';
import { projectGoal, type GoalContributionSpec } from '@fina/domain';
import { GoalCompleted } from '@fina/events';
import type { Prisma, PrismaClient, PrismaTx } from '@fina/db';
import { today, uuidv7, type ISODate } from '@fina/utils';
import { audit } from '../audit';
import { NotFoundError, ValidationError, requireWorkspace, type Ctx, type TxCtx } from '../ctx';
import { outbox } from '../outbox';
import { withTransaction } from '../transaction';
import { fromDbDate, toDbDate } from './db-dates';

const goalSelect = {
  id: true,
  workspaceId: true,
  name: true,
  targetCents: true,
  deadline: true,
  priority: true,
  accountId: true,
  color: true,
  icon: true,
  completedAt: true,
  createdAt: true,
} satisfies Prisma.GoalSelect;

type GoalRow = Prisma.GoalGetPayload<{ select: typeof goalSelect }>;

/**
 * O percentual NÃO é limitado a 100.
 *
 * Quem guardou mais que o alvo merece ver 120%, não um 100% que esconde a
 * folga. Quem desenha a barra é que decide o que fazer com o excedente.
 */
function toDto(row: GoalRow, accumulatedCents: number): Goal {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    targetCents: row.targetCents,
    deadline: row.deadline ? fromDbDate(row.deadline) : null,
    priority: row.priority,
    accountId: row.accountId,
    color: row.color,
    icon: row.icon,
    accumulatedCents,
    progressPercent:
      row.targetCents > 0 ? Math.round((accumulatedCents * 100) / row.targetCents) : 0,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Soma os aportes de vários objetivos numa consulta só. */
async function accumulatedByGoal(
  db: PrismaClient | PrismaTx,
  goalIds: string[],
): Promise<Map<string, number>> {
  if (goalIds.length === 0) return new Map();

  const rows = await db.goalContribution.groupBy({
    by: ['goalId'],
    where: { goalId: { in: goalIds } },
    _sum: { amountCents: true },
  });

  return new Map(rows.map((r) => [r.goalId, r._sum.amountCents ?? 0]));
}

async function readInTx(tx: PrismaTx, goalId: string): Promise<Goal> {
  const row = await tx.goal.findFirstOrThrow({ where: { id: goalId }, select: goalSelect });
  const sums = await accumulatedByGoal(tx, [goalId]);
  return toDto(row, sums.get(goalId) ?? 0);
}

// -------------------------------------------------------------------- leitura

export async function listGoals(
  prisma: PrismaClient,
  workspaceId: string,
  query: ListGoalsQuery = { includeCompleted: 'false' },
): Promise<GoalsResponse> {
  const rows = await prisma.goal.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      ...(query.includeCompleted === 'true' ? {} : { completedAt: null }),
    },
    // A ordem da disputa pela sobra (UC-105), para a tela não reordenar.
    orderBy: [{ priority: 'asc' }, { deadline: 'asc' }, { name: 'asc' }],
    select: goalSelect,
  });

  const sums = await accumulatedByGoal(
    prisma,
    rows.map((r) => r.id),
  );
  const goals = rows.map((row) => toDto(row, sums.get(row.id) ?? 0));

  return {
    goals,
    totals: {
      targetCents: goals.reduce((acc, g) => acc + g.targetCents, 0),
      accumulatedCents: goals.reduce((acc, g) => acc + g.accumulatedCents, 0),
    },
  };
}

export async function getGoal(
  prisma: PrismaClient,
  workspaceId: string,
  goalId: string,
): Promise<Goal> {
  const row = await prisma.goal.findFirst({
    where: { id: goalId, workspaceId, deletedAt: null },
    select: goalSelect,
  });
  if (!row) throw new NotFoundError('Meta');

  const sums = await accumulatedByGoal(prisma, [goalId]);
  return toDto(row, sums.get(goalId) ?? 0);
}

/** UC-102. `referenceMonth` é o mês do usuário, não UTC. */
export async function goalProjection(
  prisma: PrismaClient,
  workspaceId: string,
  goalId: string,
  referenceMonth?: string,
): Promise<GoalProjection> {
  const goal = await prisma.goal.findFirst({
    where: { id: goalId, workspaceId, deletedAt: null },
    select: { id: true, targetCents: true, deadline: true },
  });
  if (!goal) throw new NotFoundError('Meta');

  const rows = await prisma.goalContribution.findMany({
    where: { goalId },
    select: { amountCents: true, date: true },
    orderBy: { date: 'asc' },
  });

  const contributions: GoalContributionSpec[] = rows.map((r) => ({
    date: fromDbDate(r.date),
    amountCents: r.amountCents,
  }));

  const projection = projectGoal(
    contributions,
    goal.targetCents,
    goal.deadline ? fromDbDate(goal.deadline) : null,
    referenceMonth ?? today().slice(0, 7),
  );

  return { goalId, ...projection };
}

// -------------------------------------------------------------------- escrita

async function assertAccount(
  tx: PrismaTx,
  workspaceId: string,
  accountId: string | null | undefined,
): Promise<void> {
  if (!accountId) return;
  const account = await tx.account.findFirst({
    where: { id: accountId, workspaceId, deletedAt: null },
    select: { id: true },
  });
  if (!account) throw new NotFoundError('Conta');
}

/** UC-100. */
export async function createGoal(ctx: Ctx, input: CreateGoalInput): Promise<Goal> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;
    await assertAccount(tx, workspaceId, input.accountId);

    const id = uuidv7();
    const data = {
      name: input.name,
      targetCents: input.targetCents,
      deadline: input.deadline ?? null,
      priority: input.priority,
      accountId: input.accountId ?? null,
      color: input.color ?? null,
      icon: input.icon ?? null,
    };

    await tx.goal.create({
      data: {
        id,
        workspaceId,
        ...data,
        deadline: data.deadline ? toDbDate(data.deadline) : null,
        createdById: ctx.actorId,
      },
    });

    await audit(tx, ctx, 'Goal', id, 'CREATE', null, data);
    return readInTx(tx, id);
  });
}

export async function updateGoal(ctx: Ctx, goalId: string, input: UpdateGoalInput): Promise<Goal> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const current = await tx.goal.findFirst({
      where: { id: goalId, workspaceId, deletedAt: null },
      select: goalSelect,
    });
    if (!current) throw new NotFoundError('Meta');

    if (input.accountId !== undefined) await assertAccount(tx, workspaceId, input.accountId);

    const data = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.targetCents !== undefined ? { targetCents: input.targetCents } : {}),
      ...(input.deadline !== undefined
        ? { deadline: input.deadline ? toDbDate(input.deadline) : null }
        : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.accountId !== undefined ? { accountId: input.accountId ?? null } : {}),
      ...(input.color !== undefined ? { color: input.color ?? null } : {}),
      ...(input.icon !== undefined ? { icon: input.icon ?? null } : {}),
    };

    await tx.goal.update({ where: { id: goalId }, data });
    await audit(tx, ctx, 'Goal', goalId, 'UPDATE', current, data);

    return readInTx(tx, goalId);
  });
}

/**
 * Apagar é lógico. Os aportes continuam apontando para a meta, e um previsto
 * que aponta para ela também — por isso a meta apagada sai da listagem mas o
 * histórico dos aportes não é reescrito.
 */
export async function deleteGoal(ctx: Ctx, goalId: string): Promise<void> {
  const workspaceId = requireWorkspace(ctx);

  await withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const current = await tx.goal.findFirst({
      where: { id: goalId, workspaceId, deletedAt: null },
      select: goalSelect,
    });
    if (!current) throw new NotFoundError('Meta');

    await tx.goal.update({ where: { id: goalId }, data: { deletedAt: new Date() } });
    await audit(tx, ctx, 'Goal', goalId, 'DELETE', current, null);
  });
}

// -------------------------------------------------------------------- aportes

export interface ContributionInput {
  amountCents: number;
  date: ISODate;
  note?: string | null;
  transactionId?: string | null;
}

/**
 * O ÚNICO caminho que grava um aporte (UC-101, UC-103).
 *
 * Detecta a conclusão aqui dentro, na mesma transação, porque é o único ponto
 * por onde todos os aportes passam: o da tela, o que nasce da confirmação de
 * um previsto e o que o cron cria sozinho. A comparação é feita contra a soma
 * recém-gravada, não contra um acumulado em memória — dois aportes simultâneos
 * na mesma meta precisam que o segundo enxergue o primeiro.
 */
export async function contributeToGoal(
  txCtx: TxCtx,
  goalId: string,
  input: ContributionInput,
  options: { automatic?: boolean } = {},
): Promise<{ contributionId: string; completedNow: boolean }> {
  const { tx } = txCtx;

  const goal = await tx.goal.findFirst({
    where: { id: goalId, deletedAt: null },
    select: { id: true, name: true, targetCents: true, completedAt: true, workspaceId: true },
  });
  if (!goal) throw new NotFoundError('Meta');

  const contributionId = uuidv7();
  await tx.goalContribution.create({
    data: {
      id: contributionId,
      goalId,
      transactionId: input.transactionId ?? null,
      amountCents: input.amountCents,
      date: toDbDate(input.date),
      note: input.note ?? null,
    },
  });

  const sum = await tx.goalContribution.aggregate({
    where: { goalId },
    _sum: { amountCents: true },
  });
  const accumulatedCents = sum._sum.amountCents ?? 0;

  // Só fecha uma vez: uma meta já concluída que recebe mais aporte não volta a
  // publicar `goal.completed`.
  const completedNow = !goal.completedAt && accumulatedCents >= goal.targetCents;

  if (completedNow) {
    await tx.goal.update({ where: { id: goalId }, data: { completedAt: new Date() } });
    await outbox(
      tx,
      GoalCompleted,
      {
        goalId,
        goalName: goal.name,
        targetCents: goal.targetCents,
        accumulatedCents,
        contributionId,
        automatic: options.automatic ?? false,
      },
      txCtx,
    );
  }

  return { contributionId, completedNow };
}

/** UC-101 pela tela. */
export async function addGoalContribution(
  ctx: Ctx,
  goalId: string,
  input: AddGoalContributionInput,
): Promise<GoalContributionResult> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const goal = await tx.goal.findFirst({
      where: { id: goalId, workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (!goal) throw new NotFoundError('Meta');

    // A transação vinculada precisa ser do mesmo workspace — sem esta checagem
    // um aporte poderia apontar para o lançamento de outra casa.
    if (input.transactionId) {
      const transaction = await tx.transaction.findFirst({
        where: { id: input.transactionId, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!transaction) throw new NotFoundError('Lançamento');
    }

    const { contributionId, completedNow } = await contributeToGoal(txCtx, goalId, {
      amountCents: input.amountCents,
      date: input.date,
      note: input.note ?? null,
      transactionId: input.transactionId ?? null,
    });

    await audit(tx, ctx, 'GoalContribution', contributionId, 'CREATE', null, {
      goalId,
      amountCents: input.amountCents,
      date: input.date,
    });

    const row = await tx.goalContribution.findFirstOrThrow({
      where: { id: contributionId },
      select: {
        id: true,
        goalId: true,
        transactionId: true,
        amountCents: true,
        date: true,
        note: true,
        createdAt: true,
      },
    });

    return {
      contribution: {
        id: row.id,
        goalId: row.goalId,
        transactionId: row.transactionId,
        amountCents: row.amountCents,
        date: fromDbDate(row.date),
        note: row.note,
        createdAt: row.createdAt.toISOString(),
      },
      goal: await readInTx(tx, goalId),
      completedNow,
    };
  });
}

/** Remove um aporte. Não reabre meta já concluída — ver o comentário. */
export async function deleteGoalContribution(
  ctx: Ctx,
  goalId: string,
  contributionId: string,
): Promise<void> {
  const workspaceId = requireWorkspace(ctx);

  await withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const row = await tx.goalContribution.findFirst({
      where: { id: contributionId, goalId, goal: { workspaceId, deletedAt: null } },
      select: { id: true, amountCents: true, date: true, transactionId: true },
    });
    if (!row) throw new NotFoundError('Aporte');

    if (row.transactionId) {
      throw new ValidationError(
        'Este aporte veio de um lançamento. Apague o lançamento para desfazê-lo.',
        'CONTRIBUTION_FROM_TRANSACTION',
      );
    }

    await tx.goalContribution.delete({ where: { id: contributionId } });
    await audit(tx, ctx, 'GoalContribution', contributionId, 'DELETE', row, null);
  });
}
