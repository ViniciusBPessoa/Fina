/**
 * Seed idempotente.
 *
 * Na etapa 1 ainda não existe usuário nem workspace, então o seed só confere o
 * banco e não escreve nada — e isso é o correto, não uma limitação. A partir da
 * etapa 2, quando workspaces passam a existir, o mesmo comando preenche as
 * categorias padrão de qualquer workspace que esteja sem nenhuma.
 *
 * Rodar duas vezes seguidas nunca duplica nada.
 */

import { PrismaClient } from '@prisma/client';
import { uuidv7 } from '@fina/utils';
import {
  DEFAULT_CATEGORIES,
  SYSTEM_CATEGORIES,
  countDefaultCategories,
  type DefaultCategory,
} from '../src/default-categories';

const prisma = new PrismaClient();

async function seedCategoriesFor(workspaceId: string, actorId: string): Promise<number> {
  let created = 0;

  const insert = async (category: DefaultCategory, parentId: string | null, order: number) => {
    const id = uuidv7();
    await prisma.category.create({
      data: {
        id,
        workspaceId,
        parentId,
        name: category.name,
        type: category.type,
        nature: category.nature ?? null,
        essential: category.essential ?? false,
        isSystem: category.isSystem ?? false,
        sortOrder: order,
      },
    });
    created += 1;

    let childOrder = 0;
    for (const child of category.children ?? []) {
      await insert(child, id, childOrder++);
    }
  };

  let order = 0;
  for (const category of [...DEFAULT_CATEGORIES, ...SYSTEM_CATEGORIES]) {
    await insert(category, null, order++);
  }

  void actorId;
  return created;
}

async function main(): Promise<void> {
  const [{ version }] = await prisma.$queryRaw<Array<{ version: string }>>`SELECT version()`;
  console.warn(`banco conectado: ${version.split(',')[0]}`);

  const workspaces = await prisma.workspace.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, ownerId: true, _count: { select: { categories: true } } },
  });

  if (workspaces.length === 0) {
    console.warn(
      `nenhum workspace ainda — nada a semear.\n` +
        `o catálogo tem ${countDefaultCategories()} categorias e será aplicado quando a etapa 2 criar o primeiro workspace.`,
    );
    return;
  }

  let total = 0;
  for (const ws of workspaces) {
    if (ws._count.categories > 0) {
      console.warn(`· ${ws.name}: já tem ${ws._count.categories} categorias, pulando`);
      continue;
    }
    const created = await seedCategoriesFor(ws.id, ws.ownerId);
    total += created;
    console.warn(`· ${ws.name}: ${created} categorias criadas`);
  }

  console.warn(
    total === 0 ? 'nada a fazer, tudo já estava semeado' : `${total} categorias criadas`,
  );
}

main()
  .catch((error: unknown) => {
    console.error('seed falhou:', error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
