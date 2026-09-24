/**
 * UC-003 Entrar · UC-004 Renovar · UC-005 Bloquear reuso · UC-006 Sair
 * UC-007 Ver dispositivos · UC-008 Encerrar sessões
 *
 * O modelo de sessão em uma frase: **o refresh é trocado a cada uso, e usar um
 * refresh já trocado derruba a linhagem inteira.**
 *
 * Por quê: um refresh de 30 dias roubado valeria um mês de acesso silencioso.
 * Com rotação, o ladrão e o dono acabam usando o mesmo token — o segundo a
 * usar apresenta um token já revogado, e aí o sistema sabe que houve cópia.
 * Não dá para saber QUAL dos dois é o ladrão, então derruba os dois: o dono
 * faz login de novo, o ladrão fica sem nada (§8.3, `familyId`).
 */

import type { PrismaClient } from '@fina/db';
import { uuidv7 } from '@fina/utils';
import { UnauthorizedError, type Ctx } from '../ctx';
import { withTransaction } from '../transaction';
import { generateToken, hashToken, verifyPassword, wastePasswordTime } from './crypto';

export interface SessionDevice {
  userAgent?: string | null;
  ip?: string | null;
}

export interface IssuedSession {
  sessionId: string;
  /** Em claro: vai para o cookie e nunca mais é recuperável. */
  refreshToken: string;
  familyId: string;
  expiresAt: Date;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'USER';
}

/**
 * Confere e-mail e senha. Não cria sessão — quem faz isso é `issueSession`.
 *
 * As três formas de falhar (e-mail inexistente, senha errada, conta desativada)
 * precisam ser indistinguíveis de fora, inclusive no TEMPO de resposta: por
 * isso o caminho do e-mail inexistente ainda gasta um argon2 (§13).
 */
export async function authenticate(
  prisma: PrismaClient,
  email: string,
  password: string,
): Promise<AuthenticatedUser> {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true, role: true, isActive: true, passwordHash: true },
  });

  if (!user) {
    await wastePasswordTime(password);
    throw new UnauthorizedError('E-mail ou senha incorretos', 'INVALID_CREDENTIALS');
  }

  const ok = await verifyPassword(user.passwordHash, password);
  if (!ok) throw new UnauthorizedError('E-mail ou senha incorretos', 'INVALID_CREDENTIALS');

  // Só DEPOIS de a senha bater é que a conta desativada se revela — antes
  // disso, seria um oráculo de quais e-mails existem.
  if (!user.isActive) {
    throw new UnauthorizedError('Esta conta está desativada', 'ACCOUNT_DISABLED');
  }

  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

/** Cria uma sessão nova, abrindo uma linhagem (`familyId`) nova. */
export async function issueSession(
  prisma: PrismaClient,
  userId: string,
  device: SessionDevice,
  ttlDays: number,
): Promise<IssuedSession> {
  const refreshToken = generateToken();
  const familyId = uuidv7();
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
  const sessionId = uuidv7();

  await prisma.$transaction([
    prisma.session.create({
      data: {
        id: sessionId,
        userId,
        tokenHash: hashToken(refreshToken),
        familyId,
        userAgent: device.userAgent ?? null,
        ip: device.ip ?? null,
        expiresAt,
      },
    }),
    prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } }),
  ]);

  return { sessionId, refreshToken, familyId, expiresAt };
}

export interface RotateResult extends IssuedSession {
  user: AuthenticatedUser;
}

/**
 * UC-004 + UC-005. Troca o refresh por um novo na mesma linhagem.
 *
 * O caminho de detecção de reuso é o `else`: se o token existe mas já está
 * revogado, alguém usou uma cópia. Revoga a família inteira e nega.
 */
export async function rotateSession(
  ctx: Ctx,
  refreshToken: string,
  device: SessionDevice,
  ttlDays: number,
): Promise<RotateResult> {
  const tokenHash = hashToken(refreshToken);

  const session = await ctx.prisma.session.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      userId: true,
      familyId: true,
      revokedAt: true,
      expiresAt: true,
      user: { select: { id: true, email: true, name: true, role: true, isActive: true } },
    },
  });

  if (!session) throw new UnauthorizedError('Sessão inválida', 'INVALID_SESSION');

  // TOKEN REUTILIZADO: o dono já trocou este refresh, então esta cópia veio de
  // outro lugar. Derruba a linhagem inteira (UC-005).
  //
  // A revogação acontece FORA de qualquer transação, e de propósito: se ela
  // estivesse dentro da mesma transação do `throw` abaixo, o rollback desfaria
  // exatamente a proteção que acabou de ser aplicada — a detecção existiria no
  // log e em lugar nenhum no banco. Foi assim que este código nasceu, e o teste
  // de integração pegou.
  if (session.revokedAt) {
    await ctx.prisma.session.updateMany({
      where: { familyId: session.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new UnauthorizedError(
      'Sessão encerrada por segurança: entre novamente',
      'SESSION_REUSE_DETECTED',
    );
  }

  if (session.expiresAt < new Date()) {
    throw new UnauthorizedError('Sessão expirada', 'SESSION_EXPIRED');
  }

  if (!session.user.isActive) {
    throw new UnauthorizedError('Esta conta está desativada', 'ACCOUNT_DISABLED');
  }

  // A rotação em si é atômica: ou o antigo morre e o novo nasce, ou nada muda.
  // Sem isso, uma falha no meio deixaria o usuário sem token nenhum.
  const newToken = generateToken();
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
  const newSessionId = uuidv7();

  await withTransaction(ctx, async ({ tx }) => {
    const claimed = await tx.session.updateMany({
      // O `revokedAt: null` no filtro é o que impede duas renovações
      // simultâneas de gerarem dois tokens válidos: só uma encontra a linha.
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    if (claimed.count === 0) {
      throw new UnauthorizedError('Sessão inválida', 'INVALID_SESSION');
    }

    await tx.session.create({
      data: {
        id: newSessionId,
        userId: session.userId,
        tokenHash: hashToken(newToken),
        familyId: session.familyId,
        userAgent: device.userAgent ?? null,
        ip: device.ip ?? null,
        expiresAt,
      },
    });
  });

  return {
    sessionId: newSessionId,
    refreshToken: newToken,
    familyId: session.familyId,
    expiresAt,
    user: {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      role: session.user.role,
    },
  };
}

/** UC-006. Encerra a sessão atual pelo refresh que o cookie carrega. */
export async function revokeSessionByToken(
  prisma: PrismaClient,
  refreshToken: string,
): Promise<void> {
  await prisma.session.updateMany({
    where: { tokenHash: hashToken(refreshToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** UC-007. O que o usuário vê na tela de dispositivos conectados. */
export async function listSessions(
  prisma: PrismaClient,
  userId: string,
  currentSessionId?: string,
) {
  const sessions = await prisma.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastUsedAt: 'desc' },
    select: {
      id: true,
      tokenHash: true,
      userAgent: true,
      ip: true,
      createdAt: true,
      lastUsedAt: true,
      expiresAt: true,
    },
  });

  return sessions.map(({ tokenHash: _tokenHash, ...session }) => ({
    ...session,
    createdAt: session.createdAt.toISOString(),
    lastUsedAt: session.lastUsedAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    current: session.id === currentSessionId,
  }));
}

/** UC-008. Encerra uma sessão específica do próprio usuário. */
export async function revokeSession(
  prisma: PrismaClient,
  userId: string,
  sessionId: string,
): Promise<void> {
  // O `userId` no where é o que impede encerrar a sessão de outra pessoa
  await prisma.session.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** UC-008. Encerra todas as outras; a atual continua. */
export async function revokeOtherSessions(
  prisma: PrismaClient,
  userId: string,
  keepSessionId?: string,
): Promise<number> {
  const result = await prisma.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
    },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

/** Marca uso, para a lista de dispositivos mostrar atividade real. */
export async function touchSession(prisma: PrismaClient, refreshToken: string): Promise<void> {
  await prisma.session.updateMany({
    where: { tokenHash: hashToken(refreshToken), revokedAt: null },
    data: { lastUsedAt: new Date() },
  });
}
