/**
 * UC-117 a UC-122: painel e relatórios.
 *
 * Tudo calculado na leitura, sem read model (§8.6). A consequência que
 * importa: um lançamento novo aparece no painel IMEDIATAMENTE, porque não
 * existe cache para ficar velho. Quando o volume justificar, o corte está
 * documentado na §9.5.
 *
 * Duas escolhas que se repetem em todo relatório:
 *
 *   · **Transferência não é receita nem despesa.** Dinheiro trocando de bolso
 *     dentro da casa não muda nada; somá-la inflaria as duas pontas e faria a
 *     taxa de poupança mentir.
 *
 *   · **O mês é o do usuário.** Todo recorte passa por `periodOf`, que aplica
 *     o `monthStartDay`. Quem recebe no dia 5 tem "março" de 5/3 a 4/4.
 */

import type {
  ByCategoryQuery,
  ByCategoryResponse,
  ByNatureResponse,
  CashflowResponse,
  CategorySlice,
  ExportQuery,
  NetWorthResponse,
  MonthCloseResponse,
  SavingsRateResponse,
  SummaryResponse,
  UpcomingItem,
  VariationQuery,
  VariationResponse,
} from '@fina/contracts';
import {
  addMonthsToKey,
  averageSlices,
  computeVariations,
  savingsRate,
  type PeriodSlice,
} from '@fina/domain';
import type { PrismaClient } from '@fina/db';
import { today, type ISODate } from '@fina/utils';
import { listAccounts } from './accounts';
import { listBudgets, periodOf } from './budgets';
import { fromDbDate, toDbDate } from './db-dates';
import { computeWorkspaceForecast, savingsPlanStatus } from './forecast';
import { freeUntilMonthEnd } from './free-until-month-end';
import { chainForAccount } from './invoice-resolution';
import { listGoals } from './goals';
import { listOccurrences } from './planned-occurrences';

const UPCOMING_LIMIT = 8;
const TOP_TRANSACTIONS = 5;

/** Percentual inteiro de uma parte sobre um total, sem dividir por zero. */
const share = (part: number, total: number): number =>
  total > 0 ? Math.round((part * 100) / total) : 0;

interface Totals {
  incomeCents: number;
  expenseCents: number;
}

/** Receita e despesa do período. Transferência fora, de propósito. */
async function totalsIn(
  prisma: PrismaClient,
  workspaceId: string,
  from: ISODate,
  to: ISODate,
): Promise<Totals> {
  const rows = await prisma.transaction.groupBy({
    by: ['type'],
    where: {
      workspaceId,
      deletedAt: null,
      type: { in: ['INCOME', 'EXPENSE'] },
      date: { gte: toDbDate(from), lte: toDbDate(to) },
    },
    _sum: { amountCents: true },
  });

  const byType = new Map(rows.map((r) => [r.type, r._sum.amountCents ?? 0]));
  return {
    incomeCents: byType.get('INCOME') ?? 0,
    expenseCents: byType.get('EXPENSE') ?? 0,
  };
}

/** As fatias por categoria, já com o gasto das filhas somado nas mães. */
async function slicesFor(
  prisma: PrismaClient,
  workspaceId: string,
  from: ISODate,
  to: ISODate,
  options: { type?: 'INCOME' | 'EXPENSE'; parentId?: string | null } = {},
): Promise<{ slices: CategorySlice[]; totalCents: number }> {
  const type = options.type ?? 'EXPENSE';

  const [categories, rows] = await Promise.all([
    prisma.category.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true, name: true, parentId: true, color: true },
    }),
    prisma.transaction.groupBy({
      by: ['categoryId'],
      where: {
        workspaceId,
        deletedAt: null,
        type,
        date: { gte: toDbDate(from), lte: toDbDate(to) },
      },
      _sum: { amountCents: true },
      _count: { _all: true },
    }),
  ]);

  const direct = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.categoryId) continue;
    direct.set(row.categoryId, row._sum.amountCents ?? 0);
    counts.set(row.categoryId, row._count._all);
  }

  const parentOf = new Map(categories.map((c) => [c.id, c.parentId]));
  const rolled = new Map<string, number>();
  const rolledCounts = new Map<string, number>();

  for (const [categoryId, amount] of direct) {
    let current: string | null = categoryId;
    const visited = new Set<string>();
    while (current && !visited.has(current)) {
      visited.add(current);
      rolled.set(current, (rolled.get(current) ?? 0) + amount);
      rolledCounts.set(current, (rolledCounts.get(current) ?? 0) + (counts.get(categoryId) ?? 0));
      current = parentOf.get(current) ?? null;
    }
  }

  // Sem `parentId`, mostra as RAÍZES; com ele, as filhas daquela categoria.
  // É o drill-down do UC-118: clicar em "Alimentação" abre supermercado,
  // delivery e restaurantes.
  const visible = categories.filter((c) =>
    options.parentId === undefined || options.parentId === null
      ? c.parentId === null
      : c.parentId === options.parentId,
  );

  const totalCents = visible.reduce((acc, c) => acc + (rolled.get(c.id) ?? 0), 0);

  const slices = visible
    .map((c) => ({
      categoryId: c.id,
      categoryName: c.name,
      parentId: c.parentId,
      color: c.color,
      amountCents: rolled.get(c.id) ?? 0,
      percent: share(rolled.get(c.id) ?? 0, totalCents),
      transactionCount: rolledCounts.get(c.id) ?? 0,
    }))
    .filter((s) => s.amountCents > 0)
    .sort((a, b) => b.amountCents - a.amountCents);

  return { slices, totalCents };
}

/** UC-117: o painel inteiro numa resposta. */
export async function reportSummary(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  month?: string,
): Promise<SummaryResponse> {
  const target = month ?? today().slice(0, 7);
  const { from, to } = await periodOf(prisma, userId, target);

  const [accounts, totals, categorias, budgets, goals, ocorrencias, forecast, savings, free] =
    await Promise.all([
      listAccounts(prisma, workspaceId, { includeArchived: true }),
      totalsIn(prisma, workspaceId, from, to),
      slicesFor(prisma, workspaceId, from, to, { type: 'EXPENSE' }),
      listBudgets(prisma, workspaceId, userId, target),
      listGoals(prisma, workspaceId, { includeCompleted: 'false' }),
      listOccurrences(prisma, workspaceId, { from, to }),
      computeWorkspaceForecast(prisma, workspaceId, {
        months: 6,
        from: target,
        scenario: 'expected',
      }),
      savingsPlanStatus(prisma, workspaceId, { months: 6, from: target }),
      freeUntilMonthEnd(prisma, workspaceId, userId),
    ]);

  // Previsto do mês: tudo que estava previsto, realizado ou não. É o par do
  // realizado nas barras de "previsto × realizado".
  let plannedIncomeCents = 0;
  let plannedExpenseCents = 0;
  const upcoming: UpcomingItem[] = [];

  for (const occurrence of ocorrencias.occurrences) {
    if (occurrence.status === 'SKIPPED') continue;
    if (occurrence.type === 'INCOME') plannedIncomeCents += occurrence.amountCents;
    else plannedExpenseCents += occurrence.amountCents;

    if (occurrence.status === 'PENDING') {
      upcoming.push({
        plannedItemId: occurrence.plannedItemId,
        name: occurrence.itemName,
        date: occurrence.date,
        amountCents: occurrence.amountCents,
        type: occurrence.type,
        certainty: occurrence.certainty,
      });
    }
  }

  upcoming.sort((a, b) => a.date.localeCompare(b.date));

  const natureza = await natureBreakdown(prisma, workspaceId, from, to);

  return {
    month: target,
    period: { from, to },
    netWorthCents: accounts.totals.netWorthCents,
    projectedNetWorthCents: accounts.totals.projectedNetWorthCents,
    cashCents: accounts.totals.cashCents,
    projectedCashCents: accounts.totals.projectedCashCents,
    freeUntilMonthEnd: free,
    incomeCents: totals.incomeCents,
    expenseCents: totals.expenseCents,
    leftoverCents: totals.incomeCents - totals.expenseCents,
    plannedIncomeCents,
    plannedExpenseCents,
    byCategory: categorias.slices,
    byNature: natureza.byNature,
    essentialCents: natureza.essential.amountCents,
    nonEssentialCents: natureza.nonEssential.amountCents,
    upcoming: upcoming.slice(0, UPCOMING_LIMIT),
    budgets: budgets.budgets,
    goals: goals.goals,
    savingsMonths: savings.months,
    forecastMonths: forecast.months,
    firstNegativeMonth: forecast.firstNegativeMonth,
  };
}

/** UC-118. */
export async function reportByCategory(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  query: ByCategoryQuery,
): Promise<ByCategoryResponse> {
  const target = query.month ?? today().slice(0, 7);
  const { from, to } = await periodOf(prisma, userId, target);

  const [{ slices, totalCents }, top] = await Promise.all([
    slicesFor(prisma, workspaceId, from, to, {
      type: query.type,
      parentId: query.parentId ?? null,
    }),
    prisma.transaction.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        type: query.type,
        date: { gte: toDbDate(from), lte: toDbDate(to) },
      },
      orderBy: { amountCents: 'desc' },
      take: TOP_TRANSACTIONS,
      select: {
        id: true,
        date: true,
        description: true,
        amountCents: true,
        category: { select: { name: true } },
      },
    }),
  ]);

  return {
    month: target,
    totalCents,
    slices,
    topTransactions: top.map((t) => ({
      id: t.id,
      date: t.date.toISOString().slice(0, 10),
      description: t.description,
      categoryName: t.category?.name ?? null,
      amountCents: t.amountCents,
    })),
  };
}

/** UC-120: fixas × variáveis × eventuais, e essenciais × o resto. */
async function natureBreakdown(
  prisma: PrismaClient,
  workspaceId: string,
  from: ISODate,
  to: ISODate,
) {
  const [categories, rows] = await Promise.all([
    prisma.category.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true, nature: true, essential: true },
    }),
    prisma.transaction.groupBy({
      by: ['categoryId'],
      where: {
        workspaceId,
        deletedAt: null,
        type: 'EXPENSE',
        date: { gte: toDbDate(from), lte: toDbDate(to) },
      },
      _sum: { amountCents: true },
    }),
  ]);

  const byId = new Map(categories.map((c) => [c.id, c]));
  const porNatureza = new Map<string | null, number>();
  let essential = 0;
  let nonEssential = 0;
  let totalCents = 0;

  for (const row of rows) {
    const amount = row._sum.amountCents ?? 0;
    const category = row.categoryId ? byId.get(row.categoryId) : undefined;
    const nature = category?.nature ?? null;

    porNatureza.set(nature, (porNatureza.get(nature) ?? 0) + amount);
    if (category?.essential) essential += amount;
    else nonEssential += amount;
    totalCents += amount;
  }

  return {
    totalCents,
    byNature: [...porNatureza.entries()]
      .map(([nature, amountCents]) => ({
        nature: nature as ByNatureResponse['byNature'][number]['nature'],
        amountCents,
        percent: share(amountCents, totalCents),
      }))
      .sort((a, b) => b.amountCents - a.amountCents),
    essential: { amountCents: essential, percent: share(essential, totalCents) },
    nonEssential: { amountCents: nonEssential, percent: share(nonEssential, totalCents) },
  };
}

export async function reportByNature(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  month?: string,
): Promise<ByNatureResponse> {
  const target = month ?? today().slice(0, 7);
  const { from, to } = await periodOf(prisma, userId, target);
  const breakdown = await natureBreakdown(prisma, workspaceId, from, to);

  return { month: target, ...breakdown };
}

/** Receita e despesa de cada um dos últimos N meses. */
async function monthlyTotals(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  months: number,
  endMonth: string,
): Promise<Array<{ month: string } & Totals>> {
  const keys = Array.from({ length: months }, (_, i) =>
    addMonthsToKey(endMonth, -(months - 1 - i)),
  );

  return Promise.all(
    keys.map(async (month) => {
      const { from, to } = await periodOf(prisma, userId, month);
      return { month, ...(await totalsIn(prisma, workspaceId, from, to)) };
    }),
  );
}

/**
 * UC-119: o patrimônio mês a mês.
 *
 * Calculado de trás para frente, a partir do patrimônio de HOJE: o valor no
 * fim de um mês é o de hoje menos tudo que entrou e saiu depois dele. É exato
 * e custa uma consulta por mês, em vez de reconstruir o saldo de cada conta
 * em cada data.
 *
 * Transferência não entra: mover dinheiro entre as próprias contas não muda o
 * patrimônio.
 */
export async function reportNetWorth(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  months: number,
): Promise<NetWorthResponse> {
  const endMonth = today().slice(0, 7);
  const [accounts, totals] = await Promise.all([
    listAccounts(prisma, workspaceId, { includeArchived: true }),
    monthlyTotals(prisma, workspaceId, userId, months, endMonth),
  ]);

  let running = accounts.totals.netWorthCents;
  const points: NetWorthResponse['points'] = [];

  for (let i = totals.length - 1; i >= 0; i -= 1) {
    const m = totals[i]!;
    points.unshift({ month: m.month, netWorthCents: running });
    running -= m.incomeCents - m.expenseCents;
  }

  const first = points[0]?.netWorthCents ?? 0;
  const last = points[points.length - 1]?.netWorthCents ?? 0;

  return { points, changeCents: last - first };
}

/** UC-121. */
export async function reportSavingsRate(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  months: number,
): Promise<SavingsRateResponse> {
  const totals = await monthlyTotals(prisma, workspaceId, userId, months, today().slice(0, 7));

  const points = totals.map((m) => ({
    month: m.month,
    incomeCents: m.incomeCents,
    expenseCents: m.expenseCents,
    savedCents: m.incomeCents - m.expenseCents,
    percent: savingsRate(m.incomeCents, m.expenseCents),
  }));

  // A média ignora os meses sem renda: incluí-los como zero puxaria o número
  // para baixo por um mês em que não havia o que poupar.
  const comRenda = points.filter((p) => p.percent !== null);
  const averagePercent =
    comRenda.length > 0
      ? Math.round(comRenda.reduce((acc, p) => acc + (p.percent ?? 0), 0) / comRenda.length)
      : null;

  return { points, averagePercent };
}

export async function reportCashflow(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  months: number,
): Promise<CashflowResponse> {
  const totals = await monthlyTotals(prisma, workspaceId, userId, months, today().slice(0, 7));

  return {
    points: totals.map((m) => ({
      month: m.month,
      incomeCents: m.incomeCents,
      expenseCents: m.expenseCents,
      netCents: m.incomeCents - m.expenseCents,
    })),
  };
}

// --------------------------------------------------------------------- CSV

/**
 * Escapa um campo de CSV.
 *
 * O `﻿` no início do arquivo (não aqui) é o que faz o Excel brasileiro
 * abrir o arquivo em UTF-8; sem ele, todo acento vira caractere estranho e o
 * usuário conclui que o sistema está quebrado.
 */
function csvField(value: string | number | null): string {
  if (value === null) return '';
  const text = String(value);
  return /[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(header: string[], rows: Array<Array<string | number | null>>): string {
  const lines = [header.join(';'), ...rows.map((r) => r.map(csvField).join(';'))];
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** UC-122. Respeita os MESMOS filtros da tela. */
export async function exportCsv(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  query: ExportQuery,
): Promise<{ filename: string; content: string }> {
  const target = query.month ?? today().slice(0, 7);

  switch (query.report) {
    case 'transactions': {
      const { from, to } = await periodOf(prisma, userId, target);
      const rows = await prisma.transaction.findMany({
        where: {
          workspaceId,
          deletedAt: null,
          date: { gte: toDbDate(from), lte: toDbDate(to) },
          ...(query.type ? { type: query.type } : {}),
          ...(query.accountId
            ? { OR: [{ accountId: query.accountId }, { toAccountId: query.accountId }] }
            : {}),
          ...(query.categoryId ? { categoryId: query.categoryId } : {}),
          ...(query.search
            ? { description: { contains: query.search, mode: 'insensitive' as const } }
            : {}),
        },
        orderBy: { date: 'asc' },
        select: {
          date: true,
          description: true,
          type: true,
          amountCents: true,
          status: true,
          account: { select: { name: true } },
          category: { select: { name: true } },
        },
      });

      return {
        filename: `lancamentos-${target}.csv`,
        content: toCsv(
          ['Data', 'Descrição', 'Tipo', 'Conta', 'Categoria', 'Situação', 'Valor'],
          rows.map((t) => [
            t.date.toISOString().slice(0, 10),
            t.description,
            t.type,
            t.account.name,
            t.category?.name ?? null,
            t.status,
            (t.amountCents / 100).toFixed(2).replace('.', ','),
          ]),
        ),
      };
    }

    case 'by-category': {
      const report = await reportByCategory(prisma, workspaceId, userId, {
        month: target,
        type: query.type ?? 'EXPENSE',
      });
      return {
        filename: `por-categoria-${target}.csv`,
        content: toCsv(
          ['Categoria', 'Valor', 'Percentual', 'Lançamentos'],
          report.slices.map((s) => [
            s.categoryName,
            (s.amountCents / 100).toFixed(2).replace('.', ','),
            `${s.percent}%`,
            s.transactionCount,
          ]),
        ),
      };
    }

    case 'by-nature': {
      const report = await reportByNature(prisma, workspaceId, userId, target);
      return {
        filename: `por-natureza-${target}.csv`,
        content: toCsv(
          ['Natureza', 'Valor', 'Percentual'],
          report.byNature.map((n) => [
            n.nature ?? 'Sem classificação',
            (n.amountCents / 100).toFixed(2).replace('.', ','),
            `${n.percent}%`,
          ]),
        ),
      };
    }

    case 'net-worth': {
      const report = await reportNetWorth(prisma, workspaceId, userId, query.months);
      return {
        filename: 'patrimonio.csv',
        content: toCsv(
          ['Mês', 'Patrimônio'],
          report.points.map((p) => [p.month, (p.netWorthCents / 100).toFixed(2).replace('.', ',')]),
        ),
      };
    }

    case 'savings-rate': {
      const report = await reportSavingsRate(prisma, workspaceId, userId, query.months);
      return {
        filename: 'taxa-de-poupanca.csv',
        content: toCsv(
          ['Mês', 'Entrou', 'Saiu', 'Guardou', 'Taxa'],
          report.points.map((p) => [
            p.month,
            (p.incomeCents / 100).toFixed(2).replace('.', ','),
            (p.expenseCents / 100).toFixed(2).replace('.', ','),
            (p.savedCents / 100).toFixed(2).replace('.', ','),
            p.percent === null ? '—' : `${p.percent}%`,
          ]),
        ),
      };
    }
  }
}

// -------------------------------------------- o que mudou (etapa 11)

/** Os meses que servem de base, e como a tela deve chamá-los. */
function baselineMonths(month: string, baseline: 'previous' | 'average3'): string[] {
  return baseline === 'previous'
    ? [addMonthsToKey(month, -1)]
    : [addMonthsToKey(month, -1), addMonthsToKey(month, -2), addMonthsToKey(month, -3)];
}

/**
 * UC-138: o relatório que responde "por que este mês foi pior?".
 *
 * A diferença entre este relatório e o `by-category` não é o dado, é a
 * ORDENAÇÃO: lá as categorias vêm pelo tamanho, aqui pela mudança. Ordenado
 * por tamanho, o aluguel lidera todo mês e não informa nada, porque ele é
 * igual todo mês.
 *
 * Os `drivers` são a parte que transforma o número em explicação. "Mercado
 * +R$ 430" ainda é um número; "mercado +R$ 430, e foram estas duas compras de
 * R$ 300" é a resposta. Eles são sempre do período ATUAL — o que explica a
 * alta é o que foi gasto agora, não o que não foi gasto antes.
 */
export async function reportVariation(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  query: VariationQuery,
): Promise<VariationResponse> {
  const target = query.month ?? today().slice(0, 7);
  const months = baselineMonths(target, query.baseline);

  const [current, ...baselines] = await Promise.all([
    periodOf(prisma, userId, target).then((period) =>
      slicesFor(prisma, workspaceId, period.from, period.to, { type: query.type }),
    ),
    ...months.map((month) =>
      periodOf(prisma, userId, month).then((period) =>
        slicesFor(prisma, workspaceId, period.from, period.to, { type: query.type }),
      ),
    ),
  ]);

  const toPeriodSlice = (slices: CategorySlice[]): PeriodSlice[] =>
    slices.map((slice) => ({
      categoryId: slice.categoryId,
      categoryName: slice.categoryName,
      parentId: slice.parentId,
      color: slice.color,
      amountCents: slice.amountCents,
      transactionCount: slice.transactionCount,
    }));

  const summary = computeVariations(
    toPeriodSlice(current!.slices),
    query.baseline === 'previous'
      ? toPeriodSlice(baselines[0]!.slices)
      : averageSlices(baselines.map((b) => toPeriodSlice(b.slices))),
    { minDeltaCents: query.minDeltaCents },
  );

  const drivers = await driversFor(
    prisma,
    workspaceId,
    userId,
    target,
    query.type,
    summary.categories.map((c) => c.categoryId),
  );

  return {
    month: target,
    baseline: query.baseline,
    baselineLabel: query.baseline === 'previous' ? months[0]! : `média de ${months.length} meses`,
    currentTotalCents: summary.currentTotalCents,
    baselineTotalCents: summary.baselineTotalCents,
    deltaCents: summary.deltaCents,
    percent: summary.percent,
    categories: summary.categories.map((category) => ({
      ...category,
      drivers: drivers.get(category.categoryId) ?? [],
    })),
  };
}

/** Quantos lançamentos explicam a variação de cada categoria. */
const DRIVERS_PER_CATEGORY = 2;

/**
 * Os maiores lançamentos do período, agrupados pela categoria RAIZ.
 *
 * A subida à raiz existe porque as fatias comparadas são as raízes: a
 * variação aparece em "Alimentação", e a compra que a explica está em
 * "Alimentação › Supermercado". Sem subir, as categorias com variação não
 * teriam lançamento nenhum para mostrar e a explicação ficaria vazia
 * justamente nas árvores bem organizadas.
 */
async function driversFor(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  month: string,
  type: 'INCOME' | 'EXPENSE',
  categoryIds: readonly string[],
): Promise<
  Map<string, Array<{ id: string; date: ISODate; description: string; amountCents: number }>>
> {
  const out = new Map<
    string,
    Array<{ id: string; date: ISODate; description: string; amountCents: number }>
  >();
  if (categoryIds.length === 0) return out;

  const { from, to } = await periodOf(prisma, userId, month);
  const wanted = new Set(categoryIds);

  const [categories, transactions] = await Promise.all([
    prisma.category.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true, parentId: true },
    }),
    prisma.transaction.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        type,
        categoryId: { not: null },
        date: { gte: toDbDate(from), lte: toDbDate(to) },
      },
      orderBy: { amountCents: 'desc' },
      select: { id: true, date: true, description: true, amountCents: true, categoryId: true },
    }),
  ]);

  const parentOf = new Map(categories.map((c) => [c.id, c.parentId]));

  const rootOf = (categoryId: string): string => {
    let current = categoryId;
    const seen = new Set<string>();
    while (!wanted.has(current)) {
      const parent = parentOf.get(current) ?? null;
      if (!parent || seen.has(parent)) return current;
      seen.add(parent);
      current = parent;
    }
    return current;
  };

  for (const transaction of transactions) {
    const root = rootOf(transaction.categoryId!);
    if (!wanted.has(root)) continue;

    const list = out.get(root) ?? [];
    if (list.length >= DRIVERS_PER_CATEGORY) continue;

    list.push({
      id: transaction.id,
      date: fromDbDate(transaction.date),
      description: transaction.description,
      amountCents: transaction.amountCents,
    });
    out.set(root, list);
  }

  return out;
}

// ------------------------------------------------ fecho do mês (etapa 11)

/**
 * UC-139: o fecho do mês num lugar só.
 *
 * POR QUE ISTO EXISTE, e não é por falta de tela. Tudo que o fecho precisa já
 * existia — confirmar previstos está no planejamento, categorizar está nos
 * lançamentos, a fatura está no cartão, o veredito está nos relatórios. O que
 * não existia era a SEQUÊNCIA. Ninguém visita cinco telas em ordem por
 * disciplina própria uma vez por mês, e a consequência é que nenhuma delas é
 * visitada: o mês fecha sozinho, com previsto pendente e lançamento sem
 * categoria, e os relatórios do mês seguinte saem errados por isso.
 *
 * É a única feature da etapa que não acrescenta informação nenhuma. Ela
 * acrescenta ORDEM, e é a que tem mais chance de mudar o uso: um aplicativo
 * de finanças que não é aberto não serve para nada, e o que faz abrir não é
 * recurso, é um ritual curto com fim visível.
 *
 * O passo com zero pendências continua na lista, marcado como feito. Esconder
 * o que está resolvido deixaria a tela sempre com o mesmo tamanho de
 * problema, e é justamente ver o riscado que dá a sensação de ter terminado.
 */
export async function reportMonthClose(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  month?: string,
): Promise<MonthCloseResponse> {
  const target = month ?? today().slice(0, 7);
  const { from, to } = await periodOf(prisma, userId, target);
  const reference = today();

  const previousMonth = addMonthsToKey(target, -1);
  const previousPeriod = await periodOf(prisma, userId, previousMonth);

  const [occurrences, uncategorized, pending, invoices, totals, previousTotals, plan] =
    await Promise.all([
      listOccurrences(prisma, workspaceId, { from, to }),

      prisma.transaction.count({
        where: {
          workspaceId,
          deletedAt: null,
          // Transferência não tem categoria por regra (§8.4): contá-la aqui
          // criaria uma pendência que é impossível resolver.
          type: { in: ['INCOME', 'EXPENSE'] },
          categoryId: null,
          date: { gte: toDbDate(from), lte: toDbDate(to) },
        },
      }),

      prisma.transaction.aggregate({
        where: {
          workspaceId,
          deletedAt: null,
          status: 'PENDING',
          // Só o que JÁ venceu. Lançamento pendente com data futura está
          // pendente porque ainda não chegou a hora — não é pendência.
          date: { gte: toDbDate(from), lte: toDbDate(min(to, reference)) },
        },
        _count: { _all: true },
        _sum: { amountCents: true },
      }),

      unpaidInvoicesIn(prisma, workspaceId, from, to),

      totalsIn(prisma, workspaceId, from, to),
      totalsIn(prisma, workspaceId, previousPeriod.from, previousPeriod.to),
      prisma.savingsPlan.findUnique({ where: { workspaceId } }),
    ]);

  const leftoverCents = totals.incomeCents - totals.expenseCents;

  const steps: MonthCloseResponse['steps'] = [
    {
      key: 'occurrences',
      count: occurrences.totals.pendingCount,
      amountCents:
        occurrences.totals.pendingCount > 0 ? occurrences.totals.plannedExpenseCents : null,
    },
    {
      key: 'uncategorized',
      count: uncategorized,
      // Não há valor a mostrar aqui: o problema é a classificação, não o
      // dinheiro, e somar o que está sem categoria não ajudaria a resolver.
      amountCents: null,
    },
    {
      key: 'pending',
      count: pending._count._all,
      amountCents: pending._count._all > 0 ? (pending._sum.amountCents ?? 0) : null,
    },
    {
      key: 'invoices',
      count: invoices.count,
      amountCents: invoices.owedCents,
    },
  ];

  return {
    month: target,
    period: { from, to },
    // O mês do calendário pode ter acabado e o mês FINANCEIRO não: quem tem
    // `monthStartDay` 5 só fecha março no dia 5 de abril.
    closed: to < reference,
    steps,
    pendingSteps: steps.filter((step) => step.count > 0).length,
    incomeCents: totals.incomeCents,
    expenseCents: totals.expenseCents,
    leftoverCents,
    savingsPercent:
      totals.incomeCents > 0 ? Math.round((leftoverCents * 100) / totals.incomeCents) : null,
    savingsTargetCents: plan?.active
      ? plan.mode === 'FIXED'
        ? (plan.amountCents ?? 0)
        : Math.round((totals.incomeCents * (plan.percent ?? 0)) / 100)
      : null,
    previousLeftoverCents: previousTotals.incomeCents - previousTotals.expenseCents,
  };
}

const min = (a: ISODate, b: ISODate): ISODate => (a < b ? a : b);

/**
 * Faturas do período que ainda não foram pagas por inteiro.
 *
 * Usa `chainForAccount` + `computeInvoice`, que é quem sabe o que "paga"
 * significa — a situação da fatura é DERIVADA dos pagamentos e não existe
 * como coluna (§8.4). Consultar `status` aqui daria `CLOSED` para fatura
 * quitada e mandaria a pessoa pagar de novo.
 */
async function unpaidInvoicesIn(
  prisma: PrismaClient,
  workspaceId: string,
  from: ISODate,
  to: ISODate,
): Promise<{ count: number; owedCents: number | null }> {
  const cards = await prisma.account.findMany({
    where: { workspaceId, deletedAt: null, type: 'CREDIT_CARD' },
    select: { id: true, name: true },
  });
  if (cards.length === 0) return { count: 0, owedCents: null };

  let count = 0;
  let owedCents = 0;

  for (const card of cards) {
    const chain = await chainForAccount(prisma, workspaceId, card.id);
    for (const invoice of chain) {
      if (invoice.dueDate < from || invoice.dueDate > to) continue;
      if (invoice.situation === 'PAID') continue;
      // Fatura fechada e vazia não é pendência: não há o que pagar nela.
      if (invoice.remainingCents <= 0) continue;

      count += 1;
      owedCents += invoice.remainingCents;
    }
  }

  return { count, owedCents: count > 0 ? owedCents : null };
}
