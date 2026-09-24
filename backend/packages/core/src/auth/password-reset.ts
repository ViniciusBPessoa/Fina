/**
 * UC-009 Pedir recuperação · UC-010 Redefinir · UC-012 Trocar a senha
 */

import type { PrismaClient } from '@fina/db';
import { PasswordResetRequested } from '@fina/events';
import { uuidv7 } from '@fina/utils';
import { audit } from '../audit';
import { ConflictError, UnauthorizedError, type Ctx } from '../ctx';
import { outbox } from '../outbox';
import { withTransaction } from '../transaction';
import { generateToken, hashPassword, hashToken, verifyPassword } from './crypto';

const RESET_TTL_MS = 60 * 60 * 1000; // 1 hora (§13)

/**
 * UC-009. Gera o link de recuperação.
 *
 * Responde a mesma coisa exista ou não a conta — quem não tem cadastro não pode
 * descobrir isso por aqui. Por isso a função devolve `void` e nunca lança por
 * e-mail inexistente: o controller responde 204 nos dois casos.
 *
 * O token em claro só existe no evento, que vira o e-mail. O banco fica com o
 * hash. Se o SMTP não estiver configurado, o admin gera o link (UC-131).
 */
export async function requestPasswordReset(ctx: Ctx, email: string): Promise<void> {
  const user = await ctx.prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true, isActive: true },
  });

  // Conta inexistente ou desativada: silêncio, com a mesma resposta de sucesso
  if (!user || !user.isActive) return;

  const token = generateToken();
  const expiresAt = new Date(Date.now() + RESET_TTL_MS);

  await withTransaction({ ...ctx, actorId: user.id }, async ({ tx }) => {
    // Invalida pedidos anteriores ainda pendentes: só o link mais recente vale
    await tx.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    await tx.passwordResetToken.create({
      data: { id: uuidv7(), userId: user.id, tokenHash: hashToken(token), expiresAt },
    });

    await outbox(
      tx,
      PasswordResetRequested,
      {
        userId: user.id,
        email: user.email,
        name: user.name,
        token,
        expiresAt: expiresAt.toISOString(),
      },
      { ...ctx, actorId: user.id },
    );
  });
}

/**
 * UC-010. Redefine a senha e **derruba todas as sessões**.
 *
 * Derrubar tudo é o ponto: quem pede recuperação normalmente suspeita que
 * alguém entrou na conta. Trocar a senha sem encerrar as sessões ativas
 * deixaria o invasor logado.
 */
export async function resetPassword(ctx: Ctx, token: string, newPassword: string): Promise<void> {
  const tokenHash = hashToken(token);

  await withTransaction(ctx, async ({ tx }) => {
    const record = await tx.passwordResetToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, expiresAt: true, usedAt: true },
    });

    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new ConflictError('Este link expirou ou já foi usado', 'INVALID_RESET_TOKEN');
    }

    const actorCtx = { ...ctx, actorId: record.userId };

    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash: await hashPassword(newPassword) },
    });

    await tx.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    });

    await tx.session.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await audit(tx, actorCtx, 'User', record.userId, 'UPDATE', null, {
      passwordChanged: true,
      via: 'reset',
    });
  });
}

/**
 * UC-012. Troca a senha de quem está logado.
 *
 * Diferente do reset, aqui a sessão ATUAL sobrevive — o usuário não é expulso
 * da tela em que está. As outras caem.
 */
export async function changePassword(
  ctx: Ctx,
  userId: string,
  currentPassword: string,
  newPassword: string,
  keepSessionId?: string,
): Promise<void> {
  const user = await ctx.prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true },
  });

  if (!user || !(await verifyPassword(user.passwordHash, currentPassword))) {
    throw new UnauthorizedError('Senha atual incorreta', 'INVALID_PASSWORD');
  }

  await withTransaction(ctx, async ({ tx }) => {
    await tx.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(newPassword) },
    });

    await tx.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
      },
      data: { revokedAt: new Date() },
    });

    await audit(tx, ctx, 'User', userId, 'UPDATE', null, { passwordChanged: true, via: 'profile' });
  });
}

/** UC-131. O admin gera o link quando não há SMTP. Devolve o token em claro. */
export async function createManualResetLink(ctx: Ctx, userId: string): Promise<string> {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + RESET_TTL_MS);

  await withTransaction(ctx, async ({ tx }) => {
    await tx.passwordResetToken.create({
      data: { id: uuidv7(), userId, tokenHash: hashToken(token), expiresAt },
    });
    // Gerar link de reset para outra pessoa é ação sensível: fica na auditoria
    await audit(tx, ctx, 'User', userId, 'UPDATE', null, { resetLinkIssuedBy: ctx.actorId });
  });

  return token;
}

/** Usado pelo cron de limpeza (UC-136). */
export async function purgeExpiredResetTokens(prisma: PrismaClient): Promise<number> {
  const { count } = await prisma.passwordResetToken.deleteMany({
    where: { expiresAt: { lt: new Date() } },
  });
  return count;
}
