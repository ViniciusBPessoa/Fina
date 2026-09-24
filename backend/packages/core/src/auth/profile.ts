/**
 * UC-011 Editar perfil · UC-013 Preferências de notificação
 * e a leitura de `GET /auth/me`.
 */

import type { UpdateProfileInput, UserSettings } from '@fina/contracts';
import type { PrismaClient } from '@fina/db';
import { audit } from '../audit';
import { ConflictError, UnauthorizedError, type Ctx } from '../ctx';
import { isUniqueViolation, withTransaction } from '../transaction';
import { verifyPassword } from './crypto';

const DEFAULT_SETTINGS: UserSettings = { theme: 'system', monthStartDay: 1, currency: 'BRL' };

/** `settings` é `jsonb`: normaliza para o formato atual ao ler. */
export function readSettings(raw: unknown): UserSettings {
  const value = (raw ?? {}) as Partial<UserSettings>;
  return {
    theme: value.theme ?? DEFAULT_SETTINGS.theme,
    monthStartDay: value.monthStartDay ?? DEFAULT_SETTINGS.monthStartDay,
    currency: value.currency ?? DEFAULT_SETTINGS.currency,
  };
}

/** O usuário e os workspaces onde ele pode entrar. */
export async function getMe(prisma: PrismaClient, userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      settings: true,
      createdAt: true,
      lastLoginAt: true,
      memberships: {
        where: { workspace: { deletedAt: null } },
        select: { workspaceId: true, role: true, workspace: { select: { name: true } } },
        orderBy: { joinedAt: 'asc' },
      },
    },
  });

  if (!user) throw new UnauthorizedError('Sessão inválida', 'USER_NOT_FOUND');

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      isActive: user.isActive,
      settings: readSettings(user.settings),
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    },
    memberships: user.memberships.map((m) => ({
      workspaceId: m.workspaceId,
      name: m.workspace.name,
      role: m.role,
    })),
  };
}

/**
 * UC-011. Nome, preferências e — com a senha atual — e-mail.
 *
 * Trocar o e-mail sem pedir a senha permitiria a quem pegasse uma sessão aberta
 * sequestrar a conta: muda o e-mail, pede recuperação, e o dono perde o acesso.
 */
export async function updateProfile(
  ctx: Ctx,
  userId: string,
  input: UpdateProfileInput,
): Promise<void> {
  const user = await ctx.prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, name: true, settings: true, passwordHash: true },
  });
  if (!user) throw new UnauthorizedError('Sessão inválida', 'USER_NOT_FOUND');

  const wantsEmailChange = input.email !== undefined && input.email !== user.email;

  if (wantsEmailChange) {
    if (!input.currentPassword) {
      throw new UnauthorizedError(
        'Informe a senha atual para trocar de e-mail',
        'PASSWORD_REQUIRED',
      );
    }
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw new UnauthorizedError('Senha atual incorreta', 'INVALID_PASSWORD');
    }
  }

  const settings = input.settings
    ? { ...readSettings(user.settings), ...input.settings }
    : undefined;

  await withTransaction(ctx, async ({ tx }) => {
    try {
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(wantsEmailChange ? { email: input.email } : {}),
          ...(settings ? { settings } : {}),
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('Já existe uma conta com este e-mail', 'EMAIL_TAKEN');
      }
      throw error;
    }

    await audit(
      tx,
      ctx,
      'User',
      userId,
      'UPDATE',
      { name: user.name, email: user.email, settings: readSettings(user.settings) },
      { name: input.name ?? user.name, email: input.email ?? user.email, settings },
    );
  });
}

/** UC-013. Liga e desliga `inApp` e `email` por tipo, de forma independente. */
export async function updateNotificationPreferences(
  ctx: Ctx,
  userId: string,
  preferences: Array<{ type: string; inApp: boolean; email: boolean }>,
): Promise<void> {
  await withTransaction(ctx, async ({ tx }) => {
    for (const pref of preferences) {
      await tx.notificationPreference.upsert({
        where: { userId_type: { userId, type: pref.type } },
        create: { userId, type: pref.type, inApp: pref.inApp, email: pref.email },
        update: { inApp: pref.inApp, email: pref.email },
      });
    }
  });
}

export async function listNotificationPreferences(prisma: PrismaClient, userId: string) {
  return prisma.notificationPreference.findMany({
    where: { userId },
    select: { type: true, inApp: true, email: true },
    orderBy: { type: 'asc' },
  });
}
