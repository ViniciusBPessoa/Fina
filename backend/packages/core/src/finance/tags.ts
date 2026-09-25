/**
 * UC-043: etiquetas.
 *
 * Elas existem para os cortes que não cabem na árvore de categorias — "viagem
 * Bahia", "reforma da cozinha". Por isso a relação é N–N: um jantar pode ser
 * ao mesmo tempo _Restaurantes_ (categoria, uma só) e _viagem Bahia_ (etiqueta,
 * quantas fizerem sentido).
 */

import type { CreateTagInput, Tag, UpdateTagInput } from '@fina/contracts';
import type { PrismaClient } from '@fina/db';
import { uuidv7 } from '@fina/utils';
import { audit } from '../audit';
import { ConflictError, NotFoundError, type Ctx } from '../ctx';
import { isUniqueViolation, withTransaction } from '../transaction';

export async function listTags(prisma: PrismaClient, workspaceId: string): Promise<Tag[]> {
  const rows = await prisma.tag.findMany({
    where: { workspaceId, deletedAt: null },
    orderBy: { name: 'asc' },
    include: {
      // Só os vínculos cujo lançamento ainda existe: etiqueta de lançamento
      // apagado não deve parecer em uso.
      _count: { select: { transactions: { where: { transaction: { deletedAt: null } } } } },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    color: row.color,
    usageCount: row._count.transactions,
  }));
}

export async function createTag(
  ctx: Ctx,
  workspaceId: string,
  input: CreateTagInput,
): Promise<{ id: string }> {
  return withTransaction(ctx, async ({ tx }) => {
    const id = uuidv7();

    try {
      await tx.tag.create({
        data: { id, workspaceId, name: input.name, color: input.color ?? null },
      });
    } catch (error) {
      // Unique PARCIAL `(workspaceId, name) WHERE deletedAt IS NULL`: o nome
      // volta a ficar livre quando a etiqueta é apagada.
      if (isUniqueViolation(error)) {
        throw new ConflictError(`Já existe uma etiqueta chamada "${input.name}"`, 'TAG_DUPLICATE');
      }
      throw error;
    }

    await audit(tx, ctx, 'Tag', id, 'CREATE', null, input);
    return { id };
  });
}

export async function updateTag(
  ctx: Ctx,
  workspaceId: string,
  tagId: string,
  input: UpdateTagInput,
): Promise<void> {
  await withTransaction(ctx, async ({ tx }) => {
    const before = await tx.tag.findFirst({ where: { id: tagId, workspaceId, deletedAt: null } });
    if (!before) throw new NotFoundError('Etiqueta');

    try {
      await tx.tag.update({ where: { id: tagId }, data: input });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(`Já existe uma etiqueta chamada "${input.name}"`, 'TAG_DUPLICATE');
      }
      throw error;
    }

    await audit(tx, ctx, 'Tag', tagId, 'UPDATE', before, { ...before, ...input });
  });
}

/**
 * Soft delete, e os vínculos com os lançamentos ficam.
 *
 * Apagar os vínculos junto tornaria a exclusão irreversível na prática: a
 * etiqueta voltaria vazia. Como toda leitura filtra `deletedAt IS NULL`, ela
 * some da tela do mesmo jeito.
 */
export async function deleteTag(ctx: Ctx, workspaceId: string, tagId: string): Promise<void> {
  await withTransaction(ctx, async ({ tx }) => {
    const before = await tx.tag.findFirst({ where: { id: tagId, workspaceId, deletedAt: null } });
    if (!before) throw new NotFoundError('Etiqueta');

    await tx.tag.update({ where: { id: tagId }, data: { deletedAt: new Date() } });
    await audit(tx, ctx, 'Tag', tagId, 'DELETE', before, null);
  });
}
