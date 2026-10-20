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
  SimulationInput,
  SimulationResponse,
  UpsertSavingsPlanInput,
} from '@fina/contracts';
import {
  computeForecast,
  savingsPlan as computeSavingsPlan,
  simulate,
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
import { spendingByCategory } from './budgets';
import { chainForAccount } from './invoice-resolution';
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

/**
 * O saldo com que a janela começa — **sem os cartões**.
 *
 * Esta exclusão chegou na etapa 8 e não é um detalhe: o saldo de um cartão é a
 * dívida dele, e a partir da etapa 8 ela contém TODAS as compras já lançadas,
 * inclusive as parcelas de 2028. Somar isso ao saldo de abertura descontaria
 * hoje um dinheiro que só vai sair daqui a dois anos — e depois a fatura
 * entraria de novo, no mês do vencimento, descontando duas vezes.
 *
 * A previsão é de CAIXA. A dívida do cartão não é caixa: ela vira saída de
 * caixa no dia em que a fatura vence, e é exatamente assim que ela entra,
 * logo abaixo, em `cardOutflows`.
 */
async function openingBalance(prisma: PrismaClient, workspaceId: string): Promise<number> {
  const { accounts } = await listAccounts(prisma, workspaceId, { includeArchived: true });

  return accounts.reduce(
    (total, account) =>
      account.includeInTotal && account.type !== 'CREDIT_CARD'
        ? total + account.projectedBalanceCents
        : total,
    0,
  );
}

/**
 * As faturas de cartão como saída de caixa, no dia do vencimento (UC-089).
 *
 * Cada fatura contribui com `compras − pagamentos`, e **não** com o total
 * devido. O total devido carrega o saldo anterior, que é justamente o que a
 * fatura anterior já contribuiu: somar os dois cobraria a mesma dívida em dois
 * meses seguidos. Com `compras − pagamentos`, a soma da janela inteira é
 * exatamente o que falta pagar, sem repetição.
 *
 * Fatura vencida entra no PRIMEIRO mês da janela, não no mês em que venceu:
 * dinheiro que já devia ter saído é dinheiro que sai agora, e deixá-la fora da
 * janela a faria desaparecer da previsão.
 *
 * As PARCELAS não entram por aqui nem por `installments`: cada parcela resolve
 * a própria fatura quando é criada, então ela já está dentro das compras de
 * alguma fatura futura. Alimentar as duas listas contaria o carnê duas vezes.
 */
async function cardOutflows(
  prisma: PrismaClient,
  workspaceId: string,
  from: string,
  to: string,
): Promise<Array<{ dueDate: string; amountCents: number }>> {
  const cards = await prisma.account.findMany({
    where: { workspaceId, deletedAt: null, type: 'CREDIT_CARD' },
    select: { id: true },
  });
  if (cards.length === 0) return [];

  const firstDay = monthStart(from);
  const lastDay = monthEnd(to);
  const outflows: Array<{ dueDate: string; amountCents: number }> = [];

  for (const card of cards) {
    const chain = await chainForAccount(prisma, workspaceId, card.id);

    for (const invoice of chain) {
      const amountCents = invoice.purchasesCents - invoice.paymentsCents;
      if (amountCents <= 0) continue;
      if (invoice.dueDate > lastDay) continue;

      outflows.push({
        dueDate: invoice.dueDate < firstDay ? firstDay : invoice.dueDate,
        amountCents,
      });
    }
  }

  return outflows;
}

/**
 * O orçamento de categoria variável ainda não consumido (§9.6, UC-089).
 *
 * Só `VARIABLE`: gasto fixo já está previsto como lançamento previsto, e somar
 * o orçamento dele por cima contaria o aluguel duas vezes. No mês corrente
 * entra apenas o que sobrou do limite — o que já foi gasto saiu da conta e já
 * está no saldo de abertura. Nos meses à frente entra o limite inteiro.
 *
 * Um mês sem orçamento gravado não entra: o orçamento é a estimativa que a
 * pessoa fez, e inventar uma repetição do último mês seria colocar na
 * previsão um número que ninguém escreveu.
 */
async function variableBudgetsFor(
  prisma: PrismaClient,
  workspaceId: string,
  from: string,
  months: number,
): Promise<Array<{ month: string; remainingCents: number }>> {
  const keys = Array.from({ length: months }, (_, i) => addMonthsToKey(from, i));
  const currentMonth = today().slice(0, 7);

  const rows = await prisma.budget.findMany({
    where: {
      workspaceId,
      month: { in: keys.map((k) => toDbDate(`${k}-01`)) },
      category: { deletedAt: null, type: 'EXPENSE', nature: 'VARIABLE' },
    },
    select: { categoryId: true, limitCents: true, month: true },
  });
  if (rows.length === 0) return [];

  const spending =
    keys.includes(currentMonth) &&
    rows.some((r) => fromDbDate(r.month).slice(0, 7) === currentMonth)
      ? await spendingByCategory(
          prisma,
          workspaceId,
          monthStart(currentMonth),
          monthEnd(currentMonth),
        )
      : new Map<string, number>();

  const byMonth = new Map<string, number>();
  for (const row of rows) {
    const month = fromDbDate(row.month).slice(0, 7);
    // Mês passado dentro da janela não entra: ele já aconteceu, e o que foi
    // gasto nele já está no saldo de abertura.
    if (month < currentMonth) continue;

    const remaining =
      month === currentMonth
        ? Math.max(0, row.limitCents - (spending.get(row.categoryId) ?? 0))
        : row.limitCents;

    if (remaining > 0) byMonth.set(month, (byMonth.get(month) ?? 0) + remaining);
  }

  return [...byMonth].map(([month, remainingCents]) => ({ month, remainingCents }));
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

  const [openingBalanceCents, occurrences, openInvoices, variableBudgets] = await Promise.all([
    openingBalance(prisma, workspaceId),
    occurrencesFor(prisma, workspaceId, from, to),
    cardOutflows(prisma, workspaceId, from, to),
    variableBudgetsFor(prisma, workspaceId, from, query.months),
  ]);

  return {
    openingBalanceCents,
    from,
    months: query.months,
    occurrences,
    // `installments` fica vazio de propósito: toda parcela já está dentro da
    // fatura que ela resolveu, e `openInvoices` a traz. Ver `cardOutflows`.
    installments: [],
    openInvoices,
    variableBudgets,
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

// -------------------------------------------- simulação "e se" (etapa 11)

/**
 * UC-137: a previsão com e sem a hipótese, lado a lado.
 *
 * O QUE FAZ ESTA FUNÇÃO SER CONFIÁVEL é reusar `forecastInputs`. A comparação
 * só significa algo se os dois lados partirem do MESMO saldo de abertura, da
 * mesma janela, das mesmas ocorrências já previstas, das mesmas faturas em
 * aberto e dos mesmos orçamentos variáveis. Montar os dados de novo aqui —
 * mesmo com o cuidado de copiar a lógica — criaria um segundo jeito de montar
 * a previsão, e a primeira divergência entre os dois apareceria como um
 * "custo da decisão" errado que ninguém saberia explicar.
 *
 * As metas entram se existirem. `plan` pode ser nulo, e isso tem significado
 * definido em `projectGoalReach` (sem plano, o que se guarda é a sobra).
 */
export async function simulateWorkspaceForecast(
  prisma: PrismaClient,
  workspaceId: string,
  input: SimulationInput,
): Promise<SimulationResponse> {
  const [inputs, plan, goals, goalNames] = await Promise.all([
    forecastInputs(prisma, workspaceId, { months: input.months, scenario: input.scenario }),
    getSavingsPlan(prisma, workspaceId),
    goalSpecs(prisma, workspaceId),
    prisma.goal.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true, name: true },
    }),
  ]);

  const names = new Map(goalNames.map((g) => [g.id, g.name]));

  const result = simulate(
    { ...inputs, scenario: input.scenario },
    {
      items: input.items.map((item) => ({
        label: item.label,
        type: item.type,
        amountCents: item.amountCents,
        frequency: item.frequency,
        startDate: item.startDate,
        endDate: item.endDate ?? null,
      })),
      purchases: input.purchases,
      incomeDeltaPercent: input.incomeDeltaPercent,
    },
    {
      plan: plan
        ? {
            mode: plan.mode,
            amountCents: plan.amountCents,
            percent: plan.percent,
            startMonth: plan.startMonth,
            active: plan.active,
          }
        : null,
      goals,
    },
  );

  return {
    scenario: input.scenario,
    months: result.months,
    firstNegativeBaseline: result.firstNegativeBaseline,
    firstNegativeSimulated: result.firstNegativeSimulated,
    endBalanceDeltaCents: result.endBalanceDeltaCents,
    goals: result.goals.map((impact) => ({
      ...impact,
      goalName: names.get(impact.goalId) ?? '',
    })),
  };
}
