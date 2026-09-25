/**
 * UC-038 a UC-042: a árvore de categorias.
 *
 * Duas decisões moldam este arquivo:
 *
 *   **Dois níveis, não N.** Uma árvore arbitrária obrigaria todo relatório a
 *   decidir se soma a folha, o ramo ou os dois, e a tela a lidar com
 *   profundidade variável. Mãe e filha resolvem o caso real ("Moradia" →
 *   "Energia") sem esse custo.
 *
 *   **Apagar é mover.** Uma categoria em uso não é apagada: ou o usuário diz
 *   para onde vão os registros (`moveTo`), ou recebe 409 com o número deles. Um
 *   soft delete silencioso deixaria meses de lançamentos apontando para uma
 *   categoria invisível, e os relatórios passariam a ter um buraco sem
 *   explicação.
 */

import type {
  Category,
  CategoryTree,
  CategoryTreeNode,
  CategoryUsage,
  CreateCategoryInput,
  UpdateCategoryInput,
} from '@fina/contracts';
import type { PrismaClient, PrismaTx } from '@fina/db';
import { uuidv7 } from '@fina/utils';
import { audit, auditBulk } from '../audit';
import { ConflictError, NotFoundError, ValidationError, type Ctx } from '../ctx';
import { withTransaction } from '../transaction';

function toDto(row: {
  id: string;
  parentId: string | null;
  name: string;
  type: 'INCOME' | 'EXPENSE';
  nature: 'FIXED' | 'VARIABLE' | 'OCCASIONAL' | null;
  essential: boolean;
  color: string | null;
  icon: string | null;
  isSystem: boolean;
  sortOrder: number;
}): Category {
  return {
    id: row.id,
    parentId: row.parentId,
    name: row.name,
    type: row.type,
    nature: row.nature,
    essential: row.essential,
    color: row.color,
    icon: row.icon,
    isSystem: row.isSystem,
    sortOrder: row.sortOrder,
  };
}

export async function listCategories(
  prisma: PrismaClient,
  workspaceId: string,
): Promise<Category[]> {
  const rows = await prisma.category.findMany({
    where: { workspaceId, deletedAt: null },
    orderBy: [{ type: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
  });
  return rows.map(toDto);
}

/** UC-038. A mesma lista, montada em dois níveis e separada por direção. */
export async function categoryTree(
  prisma: PrismaClient,
  workspaceId: string,
): Promise<CategoryTree> {
  const all = await listCategories(prisma, workspaceId);

  const build = (type: 'INCOME' | 'EXPENSE'): CategoryTreeNode[] =>
    all
      .filter((c) => c.type === type && !c.parentId)
      .map((parent) => ({
        ...parent,
        children: all.filter((c) => c.parentId === parent.id),
      }));

  return { income: build('INCOME'), expense: build('EXPENSE') };
}

/**
 * As regras da árvore, num lugar só: a mãe tem que existir, ser do mesmo tipo e
 * ser raiz — e uma categoria que já tem filhas não pode virar filha de outra.
 */
async function assertParent(
  tx: PrismaTx,
  workspaceId: string,
  parentId: string,
  type: 'INCOME' | 'EXPENSE',
  selfId?: string,
): Promise<void> {
  if (selfId && parentId === selfId) {
    throw new ValidationError('Uma categoria não pode ser mãe dela mesma', 'CATEGORY_SELF_PARENT');
  }

  const parent = await tx.category.findFirst({
    where: { id: parentId, workspaceId, deletedAt: null },
    select: { id: true, type: true, parentId: true },
  });
  if (!parent) throw new NotFoundError('Categoria mãe');

  if (parent.type !== type) {
    throw new ValidationError(
      'Mãe e filha precisam ser do mesmo tipo: receita com receita, despesa com despesa',
      'CATEGORY_PARENT_TYPE',
    );
  }
  if (parent.parentId) {
    throw new ValidationError(
      'A árvore tem dois níveis: escolha uma categoria principal como mãe',
      'CATEGORY_DEPTH',
    );
  }

  if (selfId) {
    const children = await tx.category.count({
      where: { parentId: selfId, workspaceId, deletedAt: null },
    });
    if (children > 0) {
      throw new ValidationError(
        'Esta categoria tem subcategorias e por isso não pode virar subcategoria de outra',
        'CATEGORY_DEPTH',
      );
    }
  }
}

/** Natureza e essencialidade só existem em despesa (§8.4, CHECK no banco). */
function natureFor(
  type: 'INCOME' | 'EXPENSE',
  nature: 'FIXED' | 'VARIABLE' | 'OCCASIONAL' | null | undefined,
): 'FIXED' | 'VARIABLE' | 'OCCASIONAL' | null {
  if (type !== 'EXPENSE') return null;
  return nature ?? 'VARIABLE';
}

/** UC-039. */
export async function createCategory(
  ctx: Ctx,
  workspaceId: string,
  input: CreateCategoryInput,
): Promise<{ id: string }> {
  return withTransaction(ctx, async ({ tx }) => {
    if (input.parentId) await assertParent(tx, workspaceId, input.parentId, input.type);

    const id = uuidv7();
    await tx.category.create({
      data: {
        id,
        workspaceId,
        parentId: input.parentId ?? null,
        name: input.name,
        type: input.type,
        nature: natureFor(input.type, input.nature),
        essential: input.type === 'EXPENSE' ? input.essential : false,
        color: input.color ?? null,
        icon: input.icon ?? null,
        sortOrder: input.sortOrder,
      },
    });

    await audit(tx, ctx, 'Category', id, 'CREATE', null, input);
    return { id };
  });
}

/**
 * UC-040. Mudar natureza ou essencialidade muda o relatório RETROATIVAMENTE, e
 * isso é o comportamento certo: é a classificação atual que vale — quem decidiu
 * que streaming deixou de ser essencial quer ver o histórico com essa régua. A
 * tela avisa antes de salvar.
 */
export async function updateCategory(
  ctx: Ctx,
  workspaceId: string,
  categoryId: string,
  input: UpdateCategoryInput,
): Promise<void> {
  await withTransaction(ctx, async ({ tx }) => {
    const before = await tx.category.findFirst({
      where: { id: categoryId, workspaceId, deletedAt: null },
    });
    if (!before) throw new NotFoundError('Categoria');

    if (before.isSystem) {
      throw new ConflictError(
        'Categoria do sistema não pode ser alterada: ela é usada pelo acerto de saldo e pela importação',
        'SYSTEM_CATEGORY',
      );
    }

    if (input.parentId) {
      await assertParent(tx, workspaceId, input.parentId, before.type, categoryId);
    }

    await tx.category.update({
      where: { id: categoryId },
      data: {
        ...input,
        parentId: input.parentId === undefined ? undefined : (input.parentId ?? null),
        ...(input.nature !== undefined ? { nature: natureFor(before.type, input.nature) } : {}),
      },
    });

    await audit(tx, ctx, 'Category', categoryId, 'UPDATE', before, { ...before, ...input });
  });
}

/** Quantos registros dependem da categoria — é o número que vai no 409. */
export async function categoryUsage(
  db: PrismaTx | PrismaClient,
  workspaceId: string,
  categoryId: string,
): Promise<CategoryUsage> {
  const [transactions, budgets, plannedItems, rules] = await Promise.all([
    db.transaction.count({ where: { workspaceId, categoryId, deletedAt: null } }),
    db.budget.count({ where: { workspaceId, categoryId } }),
    db.plannedItem.count({ where: { workspaceId, categoryId, deletedAt: null } }),
    db.categoryRule.count({ where: { workspaceId, categoryId } }),
  ]);

  return {
    transactions,
    budgets,
    plannedItems,
    rules,
    total: transactions + budgets + plannedItems + rules,
  };
}

/**
 * UC-041 e UC-042.
 *
 * Sem `moveTo`, uma categoria em uso responde 409 com a contagem. Com `moveTo`,
 * a migração e o delete acontecem na MESMA transação: não existe instante em
 * que os lançamentos apontem para uma categoria já apagada.
 */
export async function deleteCategory(
  ctx: Ctx,
  workspaceId: string,
  categoryId: string,
  moveTo?: string,
): Promise<{ moved: number }> {
  return withTransaction(ctx, async ({ tx }) => {
    const category = await tx.category.findFirst({
      where: { id: categoryId, workspaceId, deletedAt: null },
    });
    if (!category) throw new NotFoundError('Categoria');

    if (category.isSystem) {
      throw new ConflictError(
        'Categoria do sistema não pode ser apagada: o acerto de saldo e a importação dependem dela',
        'SYSTEM_CATEGORY',
      );
    }

    const children = await tx.category.count({
      where: { parentId: categoryId, workspaceId, deletedAt: null },
    });
    if (children > 0) {
      throw new ConflictError(
        `Esta categoria tem ${children} subcategoria${children > 1 ? 's' : ''}. Apague ou mova as subcategorias primeiro.`,
        'CATEGORY_HAS_CHILDREN',
      );
    }

    const usage = await categoryUsage(tx, workspaceId, categoryId);

    if (usage.total > 0 && !moveTo) {
      throw new ConflictError(
        `Esta categoria está em uso: ${describeUsage(usage)}. Escolha para qual categoria mover esses registros.`,
        'CATEGORY_IN_USE',
      );
    }

    let moved = 0;

    if (moveTo) {
      if (moveTo === categoryId) {
        throw new ValidationError(
          'A categoria de destino precisa ser diferente da que está sendo apagada',
          'CATEGORY_MOVE_SELF',
        );
      }

      const target = await tx.category.findFirst({
        where: { id: moveTo, workspaceId, deletedAt: null },
        select: { id: true, type: true },
      });
      if (!target) throw new NotFoundError('Categoria de destino');

      if (target.type !== category.type) {
        throw new ValidationError(
          'A categoria de destino precisa ser do mesmo tipo (receita ou despesa)',
          'CATEGORY_MOVE_TYPE',
        );
      }

      const [transactions, plannedItems, rules, importRows] = await Promise.all([
        tx.transaction.updateMany({
          where: { workspaceId, categoryId },
          data: { categoryId: moveTo },
        }),
        tx.plannedItem.updateMany({
          where: { workspaceId, categoryId },
          data: { categoryId: moveTo },
        }),
        tx.categoryRule.updateMany({
          where: { workspaceId, categoryId },
          data: { categoryId: moveTo },
        }),
        tx.importRow.updateMany({
          where: { suggestedCategoryId: categoryId },
          data: { suggestedCategoryId: moveTo },
        }),
      ]);

      const budgets = await moveBudgets(tx, workspaceId, categoryId, moveTo);

      moved = transactions.count + plannedItems.count + rules.count + importRows.count + budgets;

      await auditBulk(tx, ctx, 'Category', {
        ids: [categoryId],
        changes: { movedTo: moveTo, counts: { ...usage, moved } },
      });
    }

    await tx.category.update({ where: { id: categoryId }, data: { deletedAt: new Date() } });
    await audit(tx, ctx, 'Category', categoryId, 'DELETE', category, null);

    return { moved };
  });
}

/**
 * Orçamento tem unique `(workspaceId, categoryId, month)`, então mover às cegas
 * explodiria quando as duas categorias já tivessem orçamento no mesmo mês.
 *
 * Nesse caso os dois limites são SOMADOS no destino: era isso que o usuário
 * tinha reservado para aquele mês, agora sob um nome só. Descartar um dos dois
 * mudaria o orçamento dele sem avisar.
 */
async function moveBudgets(
  tx: PrismaTx,
  workspaceId: string,
  fromCategoryId: string,
  toCategoryId: string,
): Promise<number> {
  const source = await tx.budget.findMany({ where: { workspaceId, categoryId: fromCategoryId } });
  if (source.length === 0) return 0;

  const existing = await tx.budget.findMany({
    where: { workspaceId, categoryId: toCategoryId, month: { in: source.map((b) => b.month) } },
  });
  const byMonth = new Map(existing.map((b) => [b.month.toISOString(), b]));

  for (const budget of source) {
    const clash = byMonth.get(budget.month.toISOString());
    if (clash) {
      await tx.budget.update({
        where: { id: clash.id },
        data: { limitCents: clash.limitCents + budget.limitCents },
      });
      await tx.budget.delete({ where: { id: budget.id } });
    } else {
      await tx.budget.update({ where: { id: budget.id }, data: { categoryId: toCategoryId } });
    }
  }

  return source.length;
}

function describeUsage(usage: CategoryUsage): string {
  const parts: string[] = [];
  if (usage.transactions) parts.push(`${usage.transactions} lançamento(s)`);
  if (usage.budgets) parts.push(`${usage.budgets} orçamento(s)`);
  if (usage.plannedItems) parts.push(`${usage.plannedItems} previsto(s)`);
  if (usage.rules) parts.push(`${usage.rules} regra(s)`);
  return parts.join(', ');
}
