/**
 * Aplica o catálogo de categorias padrão a um workspace novo (§6.2).
 *
 * Usado na criação da conta (UC-001) e de cada workspace novo (UC-014). Sempre
 * dentro da transação de quem chamou: um workspace nunca existe sem categorias.
 */

import type { DefaultCategory, Prisma, PrismaTx } from '@fina/db';
import { uuidv7 } from '@fina/utils';

export async function seedCategories(
  tx: PrismaTx,
  workspaceId: string,
  catalog: readonly DefaultCategory[],
): Promise<number> {
  const rows: Prisma.CategoryCreateManyInput[] = [];

  const add = (category: DefaultCategory, parentId: string | null, sortOrder: number): void => {
    const id = uuidv7();
    rows.push({
      id,
      workspaceId,
      parentId,
      name: category.name,
      type: category.type,
      nature: category.nature ?? null,
      essential: category.essential ?? false,
      isSystem: category.isSystem ?? false,
      sortOrder,
    });
    category.children?.forEach((child, index) => add(child, id, index));
  };
  catalog.forEach((category, index) => add(category, null, index));

  // Uma ida ao banco, e não uma por categoria: são ~48, e com a máquina ocupada
  // elas passavam do tempo da transação e o cadastro falhava. O id da mãe nasce
  // aqui, então as filhas não precisam esperar por ela.
  const { count } = await tx.category.createMany({ data: rows });
  return count;
}
