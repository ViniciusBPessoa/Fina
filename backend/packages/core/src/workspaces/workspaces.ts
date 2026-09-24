/**
 * UC-014 a UC-016, UC-023 a UC-027: workspaces, membros e o isolamento.
 *
 * A invariante que sustenta tudo (§8.3): **todo workspace tem exatamente um
 * `ownerId`, e esse usuário tem uma linha em `WorkspaceMember` com role OWNER.**
 * As duas escritas acontecem sempre na mesma transação; nunca se rebaixa nem se
 * remove o último OWNER.
 */

import type { CreateWorkspaceInput, UpdateWorkspaceInput, WorkspaceRole } from '@fina/contracts';
import { DEFAULT_CATEGORIES, SYSTEM_CATEGORIES, type PrismaClient } from '@fina/db';
import { uuidv7 } from '@fina/utils';
import { audit } from '../audit';
import { ConflictError, ForbiddenError, NotFoundError, type Ctx } from '../ctx';
import { withTransaction } from '../transaction';
import { seedCategories } from './seed-categories';

/** UC-015. Os workspaces onde o usuário é membro, com o papel dele em cada um. */
export async function listWorkspaces(prisma: PrismaClient, userId: string) {
  const memberships = await prisma.workspaceMember.findMany({
    where: { userId, workspace: { deletedAt: null } },
    select: {
      role: true,
      workspace: {
        select: {
          id: true,
          name: true,
          currency: true,
          ownerId: true,
          createdAt: true,
          _count: { select: { members: true } },
        },
      },
    },
    orderBy: { joinedAt: 'asc' },
  });

  return memberships.map(({ role, workspace }) => ({
    id: workspace.id,
    name: workspace.name,
    currency: workspace.currency,
    ownerId: workspace.ownerId,
    role,
    memberCount: workspace._count.members,
    createdAt: workspace.createdAt.toISOString(),
  }));
}

/**
 * Um workspace só, com o papel de quem pediu.
 *
 * Recebe o `userId` porque o `role` faz parte da resposta: sem ele a tela não
 * sabe o que habilitar, e teria que cruzar com a listagem para descobrir.
 */
export async function getWorkspace(prisma: PrismaClient, workspaceId: string, userId: string) {
  const membership = await prisma.workspaceMember.findFirst({
    where: { workspaceId, userId, workspace: { deletedAt: null } },
    select: {
      role: true,
      workspace: {
        select: {
          id: true,
          name: true,
          currency: true,
          ownerId: true,
          createdAt: true,
          _count: { select: { members: true } },
        },
      },
    },
  });

  if (!membership) throw new NotFoundError('Workspace');

  return {
    id: membership.workspace.id,
    name: membership.workspace.name,
    currency: membership.workspace.currency,
    ownerId: membership.workspace.ownerId,
    role: membership.role,
    memberCount: membership.workspace._count.members,
    createdAt: membership.workspace.createdAt.toISOString(),
  };
}

/** UC-014. Workspace novo, já com dono, membership e categorias. */
export async function createWorkspace(
  ctx: Ctx,
  userId: string,
  input: CreateWorkspaceInput,
): Promise<{ id: string }> {
  return withTransaction(ctx, async ({ tx }) => {
    const id = uuidv7();

    await tx.workspace.create({
      data: {
        id,
        name: input.name,
        currency: input.currency,
        ownerId: userId,
        // A invariante do §8.3, escrita junto: dono e membership nascem juntos
        members: { create: { userId, role: 'OWNER' } },
      },
    });

    await seedCategories(tx, id, [...DEFAULT_CATEGORIES, ...SYSTEM_CATEGORIES]);

    await audit(tx, { ...ctx, workspaceId: id }, 'Workspace', id, 'CREATE', null, {
      name: input.name,
      currency: input.currency,
    });

    return { id };
  });
}

/** UC-016. Renomear e trocar moeda. A troca NÃO converte o que já foi lançado. */
export async function updateWorkspace(
  ctx: Ctx,
  workspaceId: string,
  input: UpdateWorkspaceInput,
): Promise<void> {
  const before = await ctx.prisma.workspace.findFirst({
    where: { id: workspaceId, deletedAt: null },
    select: { name: true, currency: true },
  });
  if (!before) throw new NotFoundError('Workspace');

  await withTransaction(ctx, async ({ tx }) => {
    await tx.workspace.update({ where: { id: workspaceId }, data: input });
    await audit(tx, ctx, 'Workspace', workspaceId, 'UPDATE', before, { ...before, ...input });
  });
}

/**
 * UC-026. Soft delete: some das listas na hora, o cron purga depois de 30 dias.
 *
 * A janela de 30 dias existe porque apagar um workspace apaga meses de
 * lançamentos. Enquanto ela corre, o dado ainda está lá para ser restaurado
 * por quem tem acesso ao banco.
 */
export async function softDeleteWorkspace(
  ctx: Ctx,
  workspaceId: string,
  confirmName: string,
): Promise<void> {
  const workspace = await ctx.prisma.workspace.findFirst({
    where: { id: workspaceId, deletedAt: null },
    select: { name: true },
  });
  if (!workspace) throw new NotFoundError('Workspace');

  if (workspace.name !== confirmName) {
    throw new ConflictError('O nome digitado não confere', 'CONFIRMATION_MISMATCH');
  }

  await withTransaction(ctx, async ({ tx }) => {
    await tx.workspace.update({ where: { id: workspaceId }, data: { deletedAt: new Date() } });
    await audit(tx, ctx, 'Workspace', workspaceId, 'DELETE', { name: workspace.name }, null);
  });
}

// -------------------------------------------------------------------- membros

export async function listMembers(prisma: PrismaClient, workspaceId: string) {
  const members = await prisma.workspaceMember.findMany({
    where: { workspaceId },
    select: {
      userId: true,
      role: true,
      joinedAt: true,
      user: { select: { name: true, email: true } },
    },
    orderBy: { joinedAt: 'asc' },
  });

  return members.map((m) => ({
    userId: m.userId,
    name: m.user.name,
    email: m.user.email,
    role: m.role,
    joinedAt: m.joinedAt.toISOString(),
  }));
}

/**
 * UC-023. Promove ou rebaixa.
 *
 * Rebaixar o último OWNER deixaria o workspace órfão: ninguém poderia mais
 * convidar, renomear ou apagar. Por isso o bloqueio.
 */
export async function changeMemberRole(
  ctx: Ctx,
  workspaceId: string,
  targetUserId: string,
  role: WorkspaceRole,
): Promise<void> {
  await withTransaction(ctx, async ({ tx }) => {
    const member = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
      select: { role: true },
    });
    if (!member) throw new NotFoundError('Membro');

    if (member.role === 'OWNER' && role !== 'OWNER') {
      const owners = await tx.workspaceMember.count({ where: { workspaceId, role: 'OWNER' } });
      if (owners <= 1) {
        throw new ConflictError(
          'Este é o último responsável pelo espaço: promova outra pessoa antes',
          'LAST_OWNER',
        );
      }
    }

    await tx.workspaceMember.update({
      where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
      data: { role },
    });

    // Promover a OWNER passa a titularidade: mantém a invariante do §8.3
    if (role === 'OWNER') {
      await tx.workspace.update({ where: { id: workspaceId }, data: { ownerId: targetUserId } });
    }

    await audit(
      tx,
      ctx,
      'WorkspaceMember',
      targetUserId,
      'UPDATE',
      { role: member.role },
      { role },
    );
  });
}

/**
 * UC-024. Remove o acesso, preserva o histórico.
 *
 * Os lançamentos criados pela pessoa permanecem com o `createdById` intacto —
 * por isso os campos de ator não têm FK (§8, cabeçalho do schema): o histórico
 * financeiro não pode depender de quem ainda está no espaço.
 */
export async function removeMember(
  ctx: Ctx,
  workspaceId: string,
  targetUserId: string,
): Promise<void> {
  await withTransaction(ctx, async ({ tx }) => {
    const member = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
      select: { role: true },
    });
    if (!member) throw new NotFoundError('Membro');

    if (member.role === 'OWNER') {
      const owners = await tx.workspaceMember.count({ where: { workspaceId, role: 'OWNER' } });
      if (owners <= 1) {
        throw new ConflictError(
          'Este é o último responsável pelo espaço: promova outra pessoa antes',
          'LAST_OWNER',
        );
      }
    }

    await tx.workspaceMember.delete({
      where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
    });

    await audit(tx, ctx, 'WorkspaceMember', targetUserId, 'DELETE', { role: member.role }, null);
  });
}

/** UC-025. O próprio membro se remove. OWNER só sai depois de passar o posto. */
export async function leaveWorkspace(ctx: Ctx, workspaceId: string, userId: string): Promise<void> {
  await withTransaction(ctx, async ({ tx }) => {
    const member = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { role: true },
    });
    if (!member) throw new NotFoundError('Membro');

    if (member.role === 'OWNER') {
      const owners = await tx.workspaceMember.count({ where: { workspaceId, role: 'OWNER' } });
      if (owners <= 1) {
        throw new ForbiddenError(
          'Você é o único responsável por este espaço: promova outra pessoa ou apague o espaço',
          'LAST_OWNER',
        );
      }
    }

    await tx.workspaceMember.delete({ where: { workspaceId_userId: { workspaceId, userId } } });
    await audit(
      tx,
      ctx,
      'WorkspaceMember',
      userId,
      'DELETE',
      { role: member.role, left: true },
      null,
    );
  });
}

/**
 * UC-028. A checagem que o guard da API faz em toda rota `/workspaces/:wsId/*`.
 *
 * Devolve `null` quando não é membro — e o controller responde **404**, não
 * 403: responder 403 confirmaria que aquele workspace existe (§7.1).
 */
export async function findMembership(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
): Promise<{ role: WorkspaceRole } | null> {
  const member = await prisma.workspaceMember.findFirst({
    where: { workspaceId, userId, workspace: { deletedAt: null } },
    select: { role: true },
  });
  return member;
}

/** UC-136. Purga definitiva dos workspaces apagados há mais de 30 dias. */
export async function purgeDeletedWorkspaces(
  prisma: PrismaClient,
  olderThanDays = 30,
): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
  const { count } = await prisma.workspace.deleteMany({
    where: { deletedAt: { not: null, lt: cutoff } },
  });
  return count;
}
