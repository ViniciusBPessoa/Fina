/**
 * UC-027 Levar meus dados embora.
 *
 * Num sistema multiusuário isso não é cortesia: é o que garante que o dado é
 * seu e que trocar de ferramenta não custa o histórico (§6.1).
 *
 * O `core` monta o conteúdo; quem empacota em zip é a API, que é quem conhece
 * `Response` e stream (§4.3). Os anexos entram na etapa 10.
 */

import type { PrismaClient } from '@fina/db';
import { audit } from '../audit';
import { NotFoundError, type Ctx } from '../ctx';
import { withTransaction } from '../transaction';

export interface ExportedWorkspace {
  meta: {
    workspaceId: string;
    name: string;
    currency: string;
    exportedAt: string;
    formatVersion: 1;
  };
  files: Record<string, unknown>;
}

export async function exportWorkspace(ctx: Ctx, workspaceId: string): Promise<ExportedWorkspace> {
  const prisma: PrismaClient = ctx.prisma;

  const workspace = await prisma.workspace.findFirst({
    where: { id: workspaceId, deletedAt: null },
    select: { id: true, name: true, currency: true, createdAt: true },
  });
  if (!workspace) throw new NotFoundError('Workspace');

  const [members, categories, tags] = await Promise.all([
    prisma.workspaceMember.findMany({
      where: { workspaceId },
      select: { role: true, joinedAt: true, user: { select: { name: true, email: true } } },
    }),
    prisma.category.findMany({
      where: { workspaceId, deletedAt: null },
      orderBy: [{ parentId: 'asc' }, { sortOrder: 'asc' }],
    }),
    prisma.tag.findMany({ where: { workspaceId, deletedAt: null } }),
  ]);

  // As etapas seguintes acrescentam seus arquivos aqui. O formato é um JSON por
  // entidade, e não um dump único, para o arquivo continuar legível à mão.
  const files: Record<string, unknown> = {
    'membros.json': members.map((m) => ({
      name: m.user.name,
      email: m.user.email,
      role: m.role,
      joinedAt: m.joinedAt.toISOString(),
    })),
    'categorias.json': categories,
    'etiquetas.json': tags,
  };

  await withTransaction(ctx, async ({ tx }) => {
    // Exportar leva TODO o conteúdo do espaço: fica na auditoria
    await audit(tx, ctx, 'Workspace', workspaceId, 'RESTORE', null, {
      action: 'export',
      entities: Object.keys(files),
    });
  });

  return {
    meta: {
      workspaceId: workspace.id,
      name: workspace.name,
      currency: workspace.currency,
      exportedAt: new Date().toISOString(),
      formatVersion: 1,
    },
    files,
  };
}
