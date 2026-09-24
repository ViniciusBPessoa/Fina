/**
 * UC-017 a UC-022: convidar, listar, cancelar, abrir o link e aceitar.
 *
 * O token de 32 bytes vai em claro só para o e-mail; o banco guarda o hash
 * (§13). A rota que abre o convite é pública e mostra o mínimo para a pessoa
 * decidir — sem vazar nada sobre o workspace além do nome.
 */

import type { CreateInvitationInput, WorkspaceRole } from '@fina/contracts';
import type { PrismaClient } from '@fina/db';
import { InvitationCreated } from '@fina/events';
import { uuidv7 } from '@fina/utils';
import { audit } from '../audit';
import { ConflictError, NotFoundError, type Ctx } from '../ctx';
import { outbox } from '../outbox';
import { isUniqueViolation, withTransaction } from '../transaction';
import { generateToken, hashToken } from '../auth/crypto';

const INVITE_TTL_MS = 48 * 60 * 60 * 1000; // 48 horas (§13)

/** UC-017. Devolve o token em claro para a tela poder copiar o link. */
export async function inviteMember(
  ctx: Ctx,
  workspaceId: string,
  input: CreateInvitationInput,
): Promise<{ id: string; token: string; expiresAt: Date }> {
  const workspace = await ctx.prisma.workspace.findFirst({
    where: { id: workspaceId, deletedAt: null },
    select: { name: true },
  });
  if (!workspace) throw new NotFoundError('Workspace');

  // Já é membro? Convidar de novo não faria nada além de confundir
  const existing = await ctx.prisma.workspaceMember.findFirst({
    where: { workspaceId, user: { email: input.email } },
    select: { userId: true },
  });
  if (existing) {
    throw new ConflictError('Esta pessoa já faz parte do espaço', 'ALREADY_MEMBER');
  }

  const inviter = await ctx.prisma.user.findUnique({
    where: { id: ctx.actorId },
    select: { name: true },
  });

  const token = generateToken();
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
  const id = uuidv7();

  return withTransaction(ctx, async ({ tx }) => {
    try {
      await tx.invitation.create({
        data: {
          id,
          workspaceId,
          email: input.email,
          role: input.role,
          tokenHash: hashToken(token),
          invitedById: ctx.actorId,
          expiresAt,
        },
      });
    } catch (error) {
      // O unique parcial (workspaceId, email) WHERE acceptedAt IS NULL
      if (isUniqueViolation(error)) {
        throw new ConflictError('Já existe um convite pendente para este e-mail', 'INVITE_PENDING');
      }
      throw error;
    }

    await audit(tx, ctx, 'Invitation', id, 'CREATE', null, {
      email: input.email,
      role: input.role,
    });

    await outbox(
      tx,
      InvitationCreated,
      {
        invitationId: id,
        workspaceId,
        workspaceName: workspace.name,
        email: input.email,
        role: input.role,
        invitedByName: inviter?.name ?? 'alguém',
        token,
        expiresAt: expiresAt.toISOString(),
      },
      ctx,
    );

    return { id, token, expiresAt };
  });
}

/** UC-018. Só os pendentes e ainda válidos. */
export async function listInvitations(prisma: PrismaClient, workspaceId: string) {
  const invitations = await prisma.invitation.findMany({
    where: { workspaceId, acceptedAt: null, expiresAt: { gt: new Date() } },
    select: {
      id: true,
      email: true,
      role: true,
      expiresAt: true,
      createdAt: true,
      invitedById: true,
    },
    orderBy: { createdAt: 'desc' },
  });

  const inviterIds = [...new Set(invitations.map((i) => i.invitedById))];
  const inviters = await prisma.user.findMany({
    where: { id: { in: inviterIds } },
    select: { id: true, name: true },
  });
  const nameById = new Map(inviters.map((u) => [u.id, u.name]));

  return invitations.map((i) => ({
    id: i.id,
    email: i.email,
    role: i.role,
    invitedByName: nameById.get(i.invitedById) ?? 'alguém',
    expiresAt: i.expiresAt.toISOString(),
    createdAt: i.createdAt.toISOString(),
  }));
}

/** UC-019. */
export async function cancelInvitation(
  ctx: Ctx,
  workspaceId: string,
  invitationId: string,
): Promise<void> {
  await withTransaction(ctx, async ({ tx }) => {
    const invitation = await tx.invitation.findFirst({
      where: { id: invitationId, workspaceId, acceptedAt: null },
      select: { email: true },
    });
    if (!invitation) throw new NotFoundError('Convite');

    await tx.invitation.delete({ where: { id: invitationId } });
    await audit(tx, ctx, 'Invitation', invitationId, 'DELETE', invitation, null);
  });
}

/**
 * UC-020. Rota PÚBLICA: mostra só o que a pessoa precisa para decidir.
 *
 * `hasAccount` diz à tela se ela oferece "entrar" ou "criar conta" — e é a
 * única informação sobre o usuário que sai daqui, para quem já tem o token.
 */
export async function previewInvitation(prisma: PrismaClient, token: string) {
  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      email: true,
      role: true,
      expiresAt: true,
      acceptedAt: true,
      invitedById: true,
      workspace: { select: { name: true, deletedAt: true } },
    },
  });

  if (!invitation || invitation.acceptedAt || invitation.workspace.deletedAt) {
    throw new NotFoundError('Convite');
  }
  if (invitation.expiresAt < new Date()) {
    throw new ConflictError('Este convite expirou', 'INVITE_EXPIRED');
  }

  const [inviter, account] = await Promise.all([
    prisma.user.findUnique({ where: { id: invitation.invitedById }, select: { name: true } }),
    prisma.user.findUnique({ where: { email: invitation.email }, select: { id: true } }),
  ]);

  return {
    workspaceName: invitation.workspace.name,
    role: invitation.role as WorkspaceRole,
    invitedByName: inviter?.name ?? 'alguém',
    email: invitation.email,
    expiresAt: invitation.expiresAt.toISOString(),
    hasAccount: account !== null,
  };
}

/**
 * UC-021. Aceite por quem já tem conta.
 *
 * Se o e-mail logado for diferente do convidado, o aceite ainda funciona — mas
 * o controller avisa antes, para a pessoa não vincular o espaço à conta errada
 * sem perceber.
 */
export async function acceptInvitation(
  ctx: Ctx,
  token: string,
  userId: string,
): Promise<{ workspaceId: string; role: WorkspaceRole }> {
  return withTransaction(ctx, async ({ tx }) => {
    const invitation = await tx.invitation.findUnique({
      where: { tokenHash: hashToken(token) },
      select: {
        id: true,
        workspaceId: true,
        role: true,
        expiresAt: true,
        acceptedAt: true,
        workspace: { select: { deletedAt: true } },
      },
    });

    if (!invitation || invitation.workspace.deletedAt) throw new NotFoundError('Convite');
    if (invitation.acceptedAt) {
      throw new ConflictError('Este convite já foi utilizado', 'INVITE_USED');
    }
    if (invitation.expiresAt < new Date()) {
      throw new ConflictError('Este convite expirou', 'INVITE_EXPIRED');
    }

    const already = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: invitation.workspaceId, userId } },
    });

    if (!already) {
      await tx.workspaceMember.create({
        data: { workspaceId: invitation.workspaceId, userId, role: invitation.role },
      });
    }

    await tx.invitation.update({ where: { id: invitation.id }, data: { acceptedAt: new Date() } });

    await audit(
      tx,
      { ...ctx, workspaceId: invitation.workspaceId, actorId: userId },
      'WorkspaceMember',
      userId,
      'CREATE',
      null,
      { role: invitation.role, viaInvitation: invitation.id },
    );

    return { workspaceId: invitation.workspaceId, role: invitation.role as WorkspaceRole };
  });
}
