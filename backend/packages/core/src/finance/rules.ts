/**
 * Regras de categorização (UC-044, UC-045).
 *
 * A regra SUGERE, nunca decide. Ela preenche `suggestedCategoryId` na linha da
 * importação, e a categoria só é gravada quando a pessoa confirma a revisão.
 * Uma regra que categorizasse sozinha transformaria um padrão mal escrito em
 * cinquenta lançamentos errados que ninguém revisou — e o erro só apareceria
 * no relatório do mês seguinte.
 */

import type {
  CategoryRuleListResponse,
  TestCategoryRuleResult,
  UpsertCategoryRuleInput,
} from '@fina/contracts';
import { ruleFor, testRule as testRulePure, type CategoryRuleSpec } from '@fina/domain';
import type { PrismaClient, PrismaTx } from '@fina/db';
import { uuidv7 } from '@fina/utils';
import { audit } from '../audit';
import { NotFoundError, requireWorkspace, type Ctx } from '../ctx';
import { withTransaction } from '../transaction';

/** Quantas descrições do histórico o teste de regra varre (UC-045). */
const TEST_SAMPLE_SIZE = 500;

export async function listRules(
  prisma: PrismaClient,
  workspaceId: string,
): Promise<CategoryRuleListResponse> {
  const rows = await prisma.categoryRule.findMany({
    where: { workspaceId },
    orderBy: [{ priority: 'asc' }, { pattern: 'asc' }],
    select: {
      id: true,
      pattern: true,
      categoryId: true,
      priority: true,
      hits: true,
      category: { select: { name: true } },
    },
  });

  return {
    rules: rows.map((row) => ({
      id: row.id,
      pattern: row.pattern,
      categoryId: row.categoryId,
      categoryName: row.category.name,
      priority: row.priority,
      hits: row.hits,
    })),
  };
}

/** As regras no formato que o domínio espera, para sugerir na importação. */
export async function ruleSpecs(
  db: PrismaClient | PrismaTx,
  workspaceId: string,
): Promise<CategoryRuleSpec[]> {
  const rows = await db.categoryRule.findMany({
    where: { workspaceId },
    select: { id: true, pattern: true, categoryId: true, priority: true },
  });
  return rows;
}

async function assertCategory(
  db: PrismaTx,
  workspaceId: string,
  categoryId: string,
): Promise<void> {
  const category = await db.category.count({
    where: { id: categoryId, workspaceId, deletedAt: null },
  });
  if (!category) throw new NotFoundError('Categoria');
}

export async function createRule(
  ctx: Ctx,
  input: UpsertCategoryRuleInput,
): Promise<{ id: string }> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async ({ tx }) => {
    await assertCategory(tx, workspaceId, input.categoryId);

    const id = uuidv7();
    await tx.categoryRule.create({ data: { id, workspaceId, ...input } });
    await audit(tx, ctx, 'CategoryRule', id, 'CREATE', null, input);

    return { id };
  });
}

export async function updateRule(
  ctx: Ctx,
  ruleId: string,
  input: Partial<UpsertCategoryRuleInput>,
): Promise<void> {
  const workspaceId = requireWorkspace(ctx);

  await withTransaction(ctx, async ({ tx }) => {
    const before = await tx.categoryRule.findFirst({ where: { id: ruleId, workspaceId } });
    if (!before) throw new NotFoundError('Regra');

    if (input.categoryId) await assertCategory(tx, workspaceId, input.categoryId);

    await tx.categoryRule.update({ where: { id: ruleId }, data: input });
    await audit(tx, ctx, 'CategoryRule', ruleId, 'UPDATE', before, { ...before, ...input });
  });
}

export async function deleteRule(ctx: Ctx, ruleId: string): Promise<void> {
  const workspaceId = requireWorkspace(ctx);

  await withTransaction(ctx, async ({ tx }) => {
    const before = await tx.categoryRule.findFirst({ where: { id: ruleId, workspaceId } });
    if (!before) throw new NotFoundError('Regra');

    // Apagar de verdade, e não soft delete: a regra não é um fato financeiro,
    // é uma preferência. Nenhum saldo depende dela, e o que ela já sugeriu
    // está gravado nas transações.
    await tx.categoryRule.delete({ where: { id: ruleId } });
    await audit(tx, ctx, 'CategoryRule', ruleId, 'DELETE', before, null);
  });
}

/**
 * UC-045. O que este padrão casaria, rodado contra o histórico real.
 *
 * Contra as descrições que EXISTEM, não contra um exemplo digitado: é a única
 * forma de a pessoa descobrir que "mercado" também pega "supermercado" e
 * "mercadolivre" antes de a regra recategorizar meio extrato.
 */
export async function testCategoryRule(
  prisma: PrismaClient,
  workspaceId: string,
  pattern: string,
): Promise<TestCategoryRuleResult> {
  const rows = await prisma.transaction.findMany({
    where: { workspaceId, deletedAt: null, type: { not: 'TRANSFER' } },
    orderBy: { date: 'desc' },
    select: { description: true },
    take: TEST_SAMPLE_SIZE,
  });

  const unique = [...new Set(rows.map((r) => r.description))];
  const result = testRulePure(pattern, unique);

  // No máximo 50 exemplos: a tela mostra uma amostra, e devolver quinhentas
  // linhas iguais não ajudaria a decidir.
  return { matched: result.matched.slice(0, 50), total: result.total };
}

/** A categoria que as regras sugerem para esta descrição, ou `null`. */
export function suggestCategory(
  description: string,
  rules: readonly CategoryRuleSpec[],
): { categoryId: string; ruleId: string } | null {
  const rule = ruleFor(description, rules);
  return rule ? { categoryId: rule.categoryId, ruleId: rule.id } : null;
}

/**
 * `hits` das regras que de fato sugeriram algo, num `UPDATE` por regra.
 *
 * O contador existe para a pessoa saber quais regras valem a pena manter. Ele
 * é incrementado na SUGESTÃO e não no commit porque é a sugestão que mede o
 * alcance do padrão — uma regra que sugere sempre e é sempre recusada precisa
 * aparecer com número alto, justamente para ser revista.
 */
export async function countRuleHits(
  db: PrismaTx,
  hits: ReadonlyMap<string, number>,
): Promise<void> {
  for (const [ruleId, count] of hits) {
    await db.categoryRule.update({ where: { id: ruleId }, data: { hits: { increment: count } } });
  }
}
