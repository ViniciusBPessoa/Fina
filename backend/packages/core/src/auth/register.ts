/**
 * UC-001 Criar conta · UC-002 Primeiro usuário vira administrador
 * UC-022 Aceitar convite sem ter conta
 *
 * Tudo numa transação só: usuário, workspace pessoal, membership, as 48
 * categorias padrão, o aceite do convite (quando há) e o evento. Se qualquer
 * passo falhar, não sobra meia conta.
 */

import type { RegisterInput } from '@fina/contracts';
import { DEFAULT_CATEGORIES, SYSTEM_CATEGORIES, type PrismaTx } from '@fina/db';
import { UserRegistered } from '@fina/events';
import { uuidv7 } from '@fina/utils';
import { audit } from '../audit';
import { ConflictError, ForbiddenError, type Ctx } from '../ctx';
import { outbox } from '../outbox';
import { isUniqueViolation, withTransaction } from '../transaction';
import { hashPassword, hashToken } from './crypto';
import { seedCategories } from '../workspaces/seed-categories';

export interface RegisterResult {
  userId: string;
  workspaceId: string;
  isFirstUser: boolean;
  name: string;
  email: string;
}

export interface RegisterOptions {
  /** Vem de `ALLOW_REGISTRATION`; o admin muda em runtime (UC-130). */
  allowRegistration: boolean;
}

export async function registerUser(
  ctx: Ctx,
  input: RegisterInput,
  options: RegisterOptions,
): Promise<RegisterResult> {
  return withTransaction(ctx, async ({ tx }) => {
    // O convite é a ÚNICA exceção ao registro fechado (UC-022): quem foi
    // convidado por um membro já passou pelo crivo de alguém de dentro.
    const invitation = input.inviteToken
      ? await findPendingInvitation(tx, input.inviteToken, input.email)
      : null;

    if (!options.allowRegistration && !invitation) {
      throw new ForbiddenError('O cadastro está fechado no momento', 'REGISTRATION_CLOSED');
    }

    // Primeiro usuário do sistema vira ADMIN (UC-002). Só acontece uma vez, e
    // dentro desta transação — dois registros simultâneos não criam dois admins.
    const isFirstUser = (await tx.user.count()) === 0;

    const userId = uuidv7();
    const now = new Date();

    let user;
    try {
      user = await tx.user.create({
        data: {
          id: userId,
          email: input.email,
          passwordHash: await hashPassword(input.password),
          name: input.name,
          role: isFirstUser ? 'ADMIN' : 'USER',
          settings: { theme: 'system', monthStartDay: 1, currency: 'BRL' },
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('Já existe uma conta com este e-mail', 'EMAIL_TAKEN');
      }
      throw error;
    }

    // O workspace pessoal nasce junto com a conta (UC-001). Sem ele o usuário
    // entraria numa aplicação sem nenhum lugar onde lançar.
    const workspaceId = uuidv7();
    await tx.workspace.create({
      data: {
        id: workspaceId,
        name: 'Pessoal',
        currency: 'BRL',
        ownerId: userId,
        members: { create: { userId, role: 'OWNER', joinedAt: now } },
      },
    });

    await seedCategories(tx, workspaceId, [...DEFAULT_CATEGORIES, ...SYSTEM_CATEGORIES]);

    // Convite: vira membership na MESMA transação do registro, para não existir
    // o estado "conta criada mas convite perdido" (UC-022).
    if (invitation) {
      await tx.workspaceMember.create({
        data: { workspaceId: invitation.workspaceId, userId, role: invitation.role },
      });
      await tx.invitation.update({
        where: { id: invitation.id },
        data: { acceptedAt: now },
      });
    }

    const actorCtx = { ...ctx, actorId: userId };
    await audit(tx, actorCtx, 'User', userId, 'CREATE', null, {
      email: user.email,
      name: user.name,
      role: user.role,
    });

    await outbox(
      tx,
      UserRegistered,
      { userId, email: user.email, name: user.name, workspaceId, isFirstUser },
      actorCtx,
    );

    return { userId, workspaceId, isFirstUser, name: user.name, email: user.email };
  });
}

/**
 * Convite válido para AQUELE e-mail.
 *
 * O e-mail precisa bater: senão o link vazado deixaria qualquer pessoa entrar
 * num workspace alheio só por conhecer o token.
 */
async function findPendingInvitation(tx: PrismaTx, token: string, email: string) {
  const invitation = await tx.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      workspaceId: true,
      role: true,
      email: true,
      expiresAt: true,
      acceptedAt: true,
    },
  });

  if (!invitation) return null;
  if (invitation.acceptedAt) return null;
  if (invitation.expiresAt < new Date()) return null;
  if (invitation.email.toLowerCase() !== email.toLowerCase()) return null;

  return invitation;
}
