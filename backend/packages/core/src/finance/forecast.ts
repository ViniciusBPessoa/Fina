/**
 * UC-089 a UC-095, UC-105: previsão de fluxo de caixa e plano de poupança.
 *
 * Três decisões sustentam este arquivo:
 *
 *   1. **A previsão reusa `expand`**, o mesmo núcleo que a grade e os crons do
 *      planejamento usam. É o que garante que a tela de planejamento e a de
 *      previsão nunca discordem sobre quais ocorrências existem.
 *
 *   2. **A ocorrência entra no mês em que o dinheiro MOVE**, `occurrence.date`,
 *      não na data original. Uma conta adiada de 30/01 para 05/02 pesa em
 *      fevereiro, que é quando ela sai da conta — mesmo que a identidade dela
 *      continue sendo 30/01 (§9.6).
 *
 *   3. **O saldo de abertura é o patrimônio PROJETADO de hoje**, o mesmo
 *      número que a tela de contas mostra. Usar o saldo "limpo" ignoraria
 *      lançamentos pendentes que já vão cair, e a previsão começaria de um
 *      ponto que o usuário não reconhece.
 */

import type {
  ForecastComparison,
  ForecastQuery,
  ForecastResponse,
  SavingsPlan,
  SavingsPlanStatus,
  SavingsStatusQuery,
  UpsertSavingsPlanInput,
} from '@fina/contracts';
import {
  computeForecast,
  savingsPlan as computeSavingsPlan,
  addMonthsToKey,
  type ForecastOccurrence,
  type ForecastScenario,
  type SavingsGoalSpec,
  type SavingsPlanSpec,
} from '@fina/domain';
import { ForecastNegativeBalance, ForecastSavingsAtRisk } from '@fina/events';
import type { PrismaClient } from '@fina/db';
import { today } from '@fina/utils';
import { audit } from '../audit';
import { requireWorkspace, type Ctx } from '../ctx';
import { outbox } from '../outbox';
import { withTransaction } from '../transaction';
import { fromDbDate, toDbDate } from './db-dates';
import { listAccounts } from './accounts';
import { expand } from './planned-occurrences';

/** Quantos meses o cron de alerta olha à frente (§9.7). */
const ALERT_HORIZON_MONTHS = 3;

const monthStart = (month: string): string => `${month}-01`;

/** Último dia do mês, sem passar por fuso. */
function monthEnd(month: string): string {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const day = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, '0')}`;
}

/**
 * As ocorrências do período, no formato que o domínio espera.
 *
 * `SKIPPED` e `REALIZED` ficam de fora: a primeira não vai acontecer, e a
 * segunda já virou transação — e transação já está no saldo de abertura.
 * Contar de novo seria somar o mesmo dinheiro duas vezes.
 */
async function occurrencesFor(
  prisma: PrismaClient,
  workspaceId: string,
  from: string,
  to: string,
): Promise<ForecastOccurrence[]> {
  const expansion = await expand(prisma, workspaceId, monthStart(from), monthEnd(to));
  const typeById = new Map(expansion.items.map((i) => [i.id, i.type]));

  const result: ForecastOccurrence[] = [];
  for (const [itemId, occurrences] of expansion.byItem) {
    const type = typeById.get(itemId);
    if (!type) continue;

    for (const occurrence of occurrences) {
      if (occurrence.status !== 'PENDING') continue;
      result.push({
        date: occurrence.date,
        type,
        amountCents: occurrence.amountCents,
        minCents: occurrence.minCents,
        maxCents: occurrence.maxCents,
        certainty: occurrence.certainty,
      });
    }
  }
  return result;
}

async function openingBalance(prisma: PrismaClient, workspaceId: string): Promise<number> {
  const accounts = await listAccounts(prisma, workspaceId, { includeArchived: true });
  return accounts.totals.projectedNetWorthCents;
}

/**
 * Tudo que a previsão precisa, buscado UMA vez.
 *
 * Separado de `computeForecast` porque os três cenários leem exatamente os
 * mesmos dados: pedir três vezes seria triplicar a consulta para variar só um
 * parâmetro puro.
 */
async function forecastInputs(prisma: PrismaClient, workspaceId: string, query: ForecastQuery) {
  const from = query.from ?? today().slice(0, 7);
  const to = addMonthsToKey(from, query.months - 1);

  const [openingBalanceCents, occurrences] = await Promise.all([
    openingBalance(prisma, workspaceId),
    occurrencesFor(prisma, workspaceId, from, to),
  ]);

  return {
    openingBalanceCents,
    from,
    months: query.months,
    occurrences,
    // Etapa 8 preenche parcelas e faturas; etapa 7, o orçamento variável. Até
    // lá chegam vazios de propósito — a forma já está no lugar.
    installments: [],
    openInvoices: [],
    variableBudgets: [],
  };
}

export async function computeWorkspaceForecast(
  prisma: PrismaClient,
  workspaceId: string,
  query: ForecastQuery,
): Promise<ForecastResponse> {
  const inputs = await forecastInputs(prisma, workspaceId, query);
  return computeForecast({ ...inputs, scenario: query.scenario });
}

/** UC-090: os três de uma vez, que é como o gráfico desenha. */
export async function forecastComparison(
  prisma: PrismaClient,
  workspaceId: string,
  query: ForecastQuery,
): Promise<ForecastComparison> {
  const inputs = await forecastInputs(prisma, workspaceId, query);
  const run = (scenario: ForecastScenario) => computeForecast({ ...inputs, scenario });
  const expected = run('expected');

  return {
    months: expected.months.map((m) => m.month),
    conservative: run('conservative'),
    expected,
    optimistic: run('optimistic'),
  };
}

// ------------------------------------------------------------ plano

function planToDto(row: {
  workspaceId: string;
  mode: SavingsPlanSpec['mode'];
  amountCents: number | null;
  percent: number | null;
  startMonth: Date;
  active: boolean;
}): SavingsPlan {
  return {
    workspaceId: row.workspaceId,
    mode: row.mode,
    amountCents: row.amountCents,
    percent: row.percent,
    startMonth: fromDbDate(row.startMonth).slice(0, 7),
    active: row.active,
  };
}

export async function getSavingsPlan(
  prisma: PrismaClient,
  workspaceId: string,
): Promise<SavingsPlan | null> {
  const row = await prisma.savingsPlan.findUnique({ where: { workspaceId } });
  return row ? planToDto(row) : null;
}

/** UC-092. Um por workspace, por isso `upsert` e não `create`. */
export async function upsertSavingsPlan(
  ctx: Ctx,
  input: UpsertSavingsPlanInput,
): Promise<SavingsPlan> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const before = await tx.savingsPlan.findUnique({ where: { workspaceId } });

    const data = {
      mode: input.mode,
      // O campo que não pertence ao modo é zerado, não deixado para trás: um
      // plano FIXED com `percent` antigo guardado confundiria a próxima edição.
      amountCents: input.mode === 'FIXED' ? (input.amountCents ?? null) : null,
      percent: input.mode === 'PERCENT_OF_INCOME' ? (input.percent ?? null) : null,
      startMonth: toDbDate(`${input.startMonth}-01`),
      active: input.active,
    };

    const row = await tx.savingsPlan.upsert({
      where: { workspaceId },
      create: { workspaceId, ...data },
      update: data,
    });

    await audit(tx, ctx, 'SavingsPlan', workspaceId, before ? 'UPDATE' : 'CREATE', before, data);

    return planToDto(row);
  });
}

async function goalSpecs(prisma: PrismaClient, workspaceId: string): Promise<SavingsGoalSpec[]> {
  const goals = await prisma.goal.findMany({
    where: { workspaceId, deletedAt: null },
    select: { id: true, targetCents: true, deadline: true, priority: true, completedAt: true },
  });
  if (goals.length === 0) return [];

  const sums = await prisma.goalContribution.groupBy({
    by: ['goalId'],
    where: { goalId: { in: goals.map((g) => g.id) } },
    _sum: { amountCents: true },
  });
  const accumulated = new Map(sums.map((s) => [s.goalId, s._sum.amountCents ?? 0]));

  return goals.map((g) => ({
    id: g.id,
    targetCents: g.targetCents,
    deadline: g.deadline ? fromDbDate(g.deadline) : null,
    priority: g.priority,
    accumulatedCents: accumulated.get(g.id) ?? 0,
    completed: g.completedAt !== null,
  }));
}

/** UC-093 e UC-105. */
export async function savingsPlanStatus(
  prisma: PrismaClient,
  workspaceId: string,
  query: SavingsStatusQuery,
): Promise<SavingsPlanStatus> {
  const [plan, goals, forecast] = await Promise.all([
    getSavingsPlan(prisma, workspaceId),
    goalSpecs(prisma, workspaceId),
    computeWorkspaceForecast(prisma, workspaceId, {
      months: query.months,
      from: query.from,
      // O plano é avaliado contra o cenário ESPERADO: cobrar a meta pelo pior
      // caso assustaria sem motivo, e pelo melhor esconderia o problema.
      scenario: 'expected',
    }),
  ]);

  const names = new Map(
    (
      await prisma.goal.findMany({
        where: { workspaceId, deletedAt: null },
        select: { id: true, name: true },
      })
    ).map((g) => [g.id, g.name]),
  );

  const status = computeSavingsPlan(
    forecast,
    plan
      ? {
          mode: plan.mode,
          amountCents: plan.amountCents,
          percent: plan.percent,
          startMonth: plan.startMonth,
          active: plan.active,
        }
      : null,
    goals,
  );

  return {
    plan,
    months: status.months,
    goals: status.goals.map((g) => ({ ...g, goalName: names.get(g.goalId) ?? '' })),
    uncoveredGoalIds: status.uncoveredGoalIds,
  };
}

// ------------------------------------------------------------ alertas

export interface ForecastAlertResult {
  negativeBalance: boolean;
  savingsAtRisk: boolean;
}

/**
 * Já saiu este alerta neste mês, para este workspace?
 *
 * A resposta vem do próprio `Outbox`, sem tabela nova: o subject já carrega o
 * workspace (`fina.ws.{id}.forecast.negative_balance`) e a linha permanece
 * depois de publicada. Uma tabela de controle seria um segundo lugar para a
 * mesma verdade ficar desatualizado.
 */
async function alreadyAlertedThisMonth(
  prisma: PrismaClient,
  workspaceId: string,
  eventName: string,
  reference: string,
): Promise<boolean> {
  const existing = await prisma.outbox.findFirst({
    where: {
      subject: `fina.ws.${workspaceId}.${eventName}`,
      createdAt: { gte: new Date(`${reference}-01T00:00:00.000Z`) },
    },
    select: { id: true },
  });
  return existing !== null;
}

/** UC-094 e UC-095, chamados pelo cron `forecast.alerts` (§9.7). */
export async function publishForecastAlerts(
  ctx: Ctx,
  prisma: PrismaClient,
  reference: string = today().slice(0, 7),
): Promise<ForecastAlertResult> {
  const workspaceId = requireWorkspace(ctx);
  const query = { months: ALERT_HORIZON_MONTHS, scenario: 'expected' as const, from: reference };

  const [forecast, status] = await Promise.all([
    computeWorkspaceForecast(prisma, workspaceId, query),
    savingsPlanStatus(prisma, workspaceId, { months: ALERT_HORIZON_MONTHS, from: reference }),
  ]);

  const negativeMonth = forecast.firstNegativeMonth
    ? forecast.months.find((m) => m.month === forecast.firstNegativeMonth)
    : undefined;
  const riskMonth = status.months.find((m) => m.shortfallCents > 0);

  const [alertedNegative, alertedSavings] = await Promise.all([
    negativeMonth
      ? alreadyAlertedThisMonth(prisma, workspaceId, ForecastNegativeBalance.name, reference)
      : Promise.resolve(true),
    riskMonth
      ? alreadyAlertedThisMonth(prisma, workspaceId, ForecastSavingsAtRisk.name, reference)
      : Promise.resolve(true),
  ]);

  const result: ForecastAlertResult = { negativeBalance: false, savingsAtRisk: false };

  if (negativeMonth && !alertedNegative) {
    await withTransaction(ctx, async (txCtx) => {
      await outbox(
        txCtx.tx,
        ForecastNegativeBalance,
        {
          scenario: 'expected',
          month: negativeMonth.month,
          closingBalanceCents: negativeMonth.closingBalanceCents,
          horizonMonths: ALERT_HORIZON_MONTHS,
        },
        txCtx,
      );
    });
    result.negativeBalance = true;
  }

  if (riskMonth && !alertedSavings) {
    await withTransaction(ctx, async (txCtx) => {
      await outbox(
        txCtx.tx,
        ForecastSavingsAtRisk,
        {
          month: riskMonth.month,
          targetCents: riskMonth.targetCents,
          coveredCents: riskMonth.coveredCents,
          shortfallCents: riskMonth.shortfallCents,
          uncoveredGoalIds: status.uncoveredGoalIds,
        },
        txCtx,
      );
    });
    result.savingsAtRisk = true;
  }

  return result;
}

/** Os workspaces que têm o que prever — os demais o cron nem visita. */
export async function workspacesWithForecast(prisma: PrismaClient): Promise<string[]> {
  const rows = await prisma.workspace.findMany({
    where: {
      deletedAt: null,
      OR: [
        { plannedItems: { some: { active: true, deletedAt: null } } },
        { goals: { some: { deletedAt: null, completedAt: null } } },
      ],
    },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}
