/**
 * Aplica o catálogo de categorias padrão a um workspace novo (§6.2).
 *
 * Usado na criação da conta (UC-001) e de cada workspace novo (UC-014). Sempre
 * dentro da transação de quem chamou: um workspace nunca existe sem categorias.
 */

import type { DefaultCategory, PrismaTx } from '@fina/db';
import { uuidv7 } from '@fina/utils';

export async function seedCategories(
  tx: PrismaTx,
  workspaceId: string,
  catalog: readonly DefaultCategory[],
): Promise<number> {
  let created = 0;

  const insert = async (
    category: DefaultCategory,
    parentId: string | null,
    sortOrder: number,
  ): Promise<void> => {
    const id = uuidv7();
    await tx.category.create({
      data: {
        id,
        workspaceId,
        parentId,
        name: category.name,
        type: category.type,
        nature: category.nature ?? null,
        essential: category.essential ?? false,
        isSystem: category.isSystem ?? false,
        sortOrder,
      },
    });
    created += 1;

    // As filhas precisam do id da mãe, então a inserção é sequencial de
    // propósito — são ~48 linhas, uma vez na vida do workspace.
    let childOrder = 0;
    for (const child of category.children ?? []) {
      await insert(child, id, childOrder++);
    }
  };

  let order = 0;
  for (const category of catalog) {
    await insert(category, null, order++);
  }

  return created;
}
