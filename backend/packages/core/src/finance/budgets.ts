/**
 * UC-096 a UC-099: orçamentos por categoria.
 *
 * Três invariantes atravessam o arquivo.
 *
 *   1. **O gasto não é gravado.** `spentCents` sai da soma das transações do
 *      período, na leitura (§8.6). Uma coluna precisaria de correção a cada
 *      lançamento editado, apagado ou restaurado.
 *
 *   2. **O período respeita o `monthStartDay` do usuário.** Quem recebe no dia
 *      5 tem "março" indo de 5/3 a 4/4, e um orçamento que cortasse no dia 1
 *      contaria metade do salário no mês errado.
 *
 *   3. **Um alerta por limiar por mês, não um por transação** (UC-099). Quem
 *      garante isso é a chave primária composta de `BudgetAlert`, checada na
 *      MESMA transação que publica o evento — um `if` em memória não
 *      sobreviveria a duas réplicas.
 */

import type {
  Budget,
  BudgetsResponse,
  CopyBudgetsInput,
  CopyBudgetsResult,
  UpsertBudgetsInput,
} from '@fina/contracts';
import { budgetStatus, rollUpByCategory, thresholdsCovered } from '@fina/domain';
import { BudgetThresholdReached } from '@fina/events';
import type { PrismaClient, PrismaTx } from '@fina/db';
import { financialMonthRange, today, uuidv7, type ISODate } from '@fina/utils';
import { audit } from '../audit';
import { readSettings } from '../auth/profile';
import { NotFoundError, requireWorkspace, type Ctx, type TxCtx } from '../ctx';
import { outbox } from '../outbox';
import { withTransaction } from '../transaction';
import { toDbDate } from './db-dates';

/** O mês do orçamento é guardado como o dia 1 daquele mês. */
const monthToDate = (month: string): Date => toDbDate(`${month}-01`);

/**
 * O recorte real do mês, já com o `monthStartDay` de quem está olhando.
 *
 * O dia de início vem do usuário, não do workspace: duas pessoas no mesmo
 * espaço podem receber em dias diferentes, e cada uma vê o próprio mês.
 */
export async function periodOf(
  prisma: PrismaClient | PrismaTx,
  userId: string,
  month: string,
): Promise<{ from: ISODate; to: ISODate }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { settings: true } });
  const { monthStartDay } = readSettings(user?.settings);

  // `financialMonthRange` responde pelo mês que CONTÉM a data, então a âncora
  // é o dia de início dentro do mês pedido — nunca o dia 1, que cairia no mês
  // anterior para quem tem `monthStartDay` maior que 1.
  const anchor = `${month}-${String(monthStartDay).padStart(2, '0')}` as ISODate;
  const range = financialMonthRange(anchor, monthStartDay);
  return { from: range.start, to: range.end };
}

/**
 * Gasto DIRETO por categoria no período — sem rolar a árvore ainda.
 *
 * Transferência fica de fora: não é despesa, é dinheiro trocando de bolso
 * (§8.4). Incluí-la faria uma transferência para a poupança contar como gasto
 * e estourar o orçamento sozinha.
 */
async function directSpending(
  prisma: PrismaClient | PrismaTx,
  workspaceId: string,
  from: ISODate,
  to: ISODate,
): Promise<Map<string, number>> {
  const rows = await prisma.transaction.groupBy({
    by: ['categoryId'],
    where: {
      workspaceId,
      deletedAt: null,
      type: 'EXPENSE',
      date: { gte: toDbDate(from), lte: toDbDate(to) },
    },
    _sum: { amountCents: true },
  });

  const map = new Map<string, number>();
  for (const row of rows) {
    if (row.categoryId) map.set(row.categoryId, row._sum.amountCents ?? 0);
  }
  return map;
}

/** O gasto por categoria já com o das filhas somado (UC-098). */
export async function spendingByCategory(
  prisma: PrismaClient | PrismaTx,
  workspaceId: string,
  from: ISODate,
  to: ISODate,
): Promise<Map<string, number>> {
  const [categories, direct] = await Promise.all([
    prisma.category.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true, parentId: true },
    }),
    directSpending(prisma, workspaceId, from, to),
  ]);

  return rollUpByCategory(categories, direct);
}

export async function listBudgets(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  month?: string,
): Promise<BudgetsResponse> {
  const target = month ?? today().slice(0, 7);
  const { from, to } = await periodOf(prisma, userId, target);

  const [rows, spending] = await Promise.all([
    prisma.budget.findMany({
      where: { workspaceId, month: monthToDate(target) },
      select: {
        id: true,
        categoryId: true,
        limitCents: true,
        category: { select: { name: true, parentId: true } },
      },
    }),
    spendingByCategory(prisma, workspaceId, from, to),
  ]);

  const budgets: Budget[] = rows
    .map((row) => {
      const spentCents = spending.get(row.categoryId) ?? 0;
      const status = budgetStatus(row.limitCents, spentCents);

      return {
        id: row.id,
        categoryId: row.categoryId,
        categoryName: row.category.name,
        parentId: row.category.parentId,
        month: target,
        limitCents: row.limitCents,
        spentCents,
        percent: status.percent,
        remainingCents: status.remainingCents,
      };
    })
    // Quem está mais perto de estourar primeiro: é o que a pessoa quer ver.
    .sort((a, b) => b.percent - a.percent || a.categoryName.localeCompare(b.categoryName));

  return {
    month: target,
    budgets,
    totals: {
      limitCents: budgets.reduce((acc, b) => acc + b.limitCents, 0),
      spentCents: budgets.reduce((acc, b) => acc + b.spentCents, 0),
    },
  };
}

/** UC-096. Limite zero APAGA o orçamento daquela categoria no mês. */
export async function upsertBudgets(ctx: Ctx, input: UpsertBudgetsInput): Promise<void> {
  const workspaceId = requireWorkspace(ctx);

  await withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;
    const month = monthToDate(input.month);

    const categoryIds = input.budgets.map((b) => b.categoryId);
    const found = await tx.category.findMany({
      where: { id: { in: categoryIds }, workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (found.length !== new Set(categoryIds).size) throw new NotFoundError('Categoria');

    for (const entry of input.budgets) {
      if (entry.limitCents === 0) {
        // Zerar é remover, não gravar um teto de zero: um orçamento de R$ 0
        // estaria estourado desde o primeiro centavo, o que não é o que
        // alguém quer dizer ao limpar o campo.
        await tx.budget.deleteMany({
          where: { workspaceId, categoryId: entry.categoryId, month },
        });
        continue;
      }

      await tx.budget.upsert({
        where: {
          workspaceId_categoryId_month: { workspaceId, categoryId: entry.categoryId, month },
        },
        create: {
          id: uuidv7(),
          workspaceId,
          categoryId: entry.categoryId,
          month,
          limitCents: entry.limitCents,
        },
        update: { limitCents: entry.limitCents },
      });
    }

    await audit(tx, ctx, 'Budget', `${workspaceId}:${input.month}`, 'BULK', null, {
      month: input.month,
      count: input.budgets.length,
    });
  });
}

/** UC-097. O que já existe no destino é PRESERVADO, não sobrescrito. */
export async function copyBudgets(ctx: Ctx, input: CopyBudgetsInput): Promise<CopyBudgetsResult> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const [origem, destino] = await Promise.all([
      tx.budget.findMany({
        where: { workspaceId, month: monthToDate(input.from) },
        select: { categoryId: true, limitCents: true },
      }),
      tx.budget.findMany({
        where: { workspaceId, month: monthToDate(input.to) },
        select: { categoryId: true },
      }),
    ]);

    const jaExiste = new Set(destino.map((b) => b.categoryId));
    const novos = origem.filter((b) => !jaExiste.has(b.categoryId));

    if (novos.length > 0) {
      await tx.budget.createMany({
        data: novos.map((b) => ({
          id: uuidv7(),
          workspaceId,
          categoryId: b.categoryId,
          month: monthToDate(input.to),
          limitCents: b.limitCents,
        })),
      });
    }

    await audit(tx, ctx, 'Budget', `${workspaceId}:${input.to}`, 'BULK', null, {
      copiedFrom: input.from,
      copied: novos.length,
    });

    return { copied: novos.length, skipped: origem.length - novos.length };
  });
}

// ------------------------------------------------------------------ alertas

export interface AlertResult {
  published: number;
}

/**
 * Reavalia os orçamentos de um workspace no mês e publica o que cruzou.
 *
 * Chamado pelo consumer a cada `transaction.created/updated/deleted`. Roda a
 * avaliação INTEIRA do mês, não só da categoria tocada, porque uma transação
 * pode mudar duas categorias de uma vez (ao trocar de categoria na edição) e
 * porque o gasto de uma filha mexe no orçamento da mãe.
 *
 * O `BudgetAlert` é gravado ANTES do evento, na mesma transação: se a escrita
 * falhar, o evento não sai; se o evento sair, o registro existe. É o que faz
 * vinte compras depois dos 80% gerarem um aviso e não vinte.
 */
export async function evaluateBudgetAlerts(
  txCtx: TxCtx,
  workspaceId: string,
  userId: string,
  reference: ISODate = today(),
): Promise<AlertResult> {
  const { tx } = txCtx;
  const month = reference.slice(0, 7);
  const { from, to } = await periodOf(tx, userId, month);

  const [budgets, spending] = await Promise.all([
    tx.budget.findMany({
      where: { workspaceId, month: monthToDate(month) },
      select: {
        id: true,
        categoryId: true,
        limitCents: true,
        category: { select: { name: true } },
        alerts: { select: { threshold: true } },
      },
    }),
    spendingByCategory(tx, workspaceId, from, to),
  ]);

  let published = 0;

  for (const budget of budgets) {
    const spentCents = spending.get(budget.categoryId) ?? 0;
    const covered = thresholdsCovered(budget.limitCents, spentCents);
    if (covered.length === 0) continue;

    const jaAvisados = new Set(budget.alerts.map((a) => a.threshold));
    const novos = covered.filter((t) => !jaAvisados.has(t));
    if (novos.length === 0) continue;

    await tx.budgetAlert.createMany({
      data: novos.map((threshold) => ({ budgetId: budget.id, threshold })),
      skipDuplicates: true,
    });

    // Publica só o MAIOR: quem pula de 0 a 150% recebe "estourou", não dois
    // avisos em sequência dizendo coisas diferentes sobre o mesmo fato.
    const maior = Math.max(...novos) as 80 | 100;
    await outbox(
      tx,
      BudgetThresholdReached,
      {
        budgetId: budget.id,
        categoryId: budget.categoryId,
        categoryName: budget.category.name,
        month,
        threshold: maior,
        limitCents: budget.limitCents,
        spentCents,
      },
      { ...txCtx, workspaceId },
    );
    published += 1;
  }

  return { published };
}

/** Quem no workspace serve de referência para o `monthStartDay` do cron. */
export async function ownerOf(
  prisma: PrismaClient | PrismaTx,
  workspaceId: string,
): Promise<string | null> {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { ownerId: true },
  });
  return workspace?.ownerId ?? null;
}
