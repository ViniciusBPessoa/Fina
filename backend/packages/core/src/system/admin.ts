/**
 * Administração do sistema (UC-128 a UC-133).
 *
 * A regra que atravessa este arquivo inteiro, e que é um critério de aceite:
 * **nenhuma função daqui devolve dado financeiro.** `ADMIN` é um papel de
 * operação — ele cuida de contas, cadastro e saúde do sistema. Não é um
 * super-usuário do dinheiro de ninguém: para ver as finanças de um workspace é
 * preciso ser MEMBRO dele, e isso vale para o administrador como vale para
 * qualquer um (§7.17).
 *
 * Por isso a lista de usuários traz e-mail, papel e último login — e a
 * contagem de espaços, que é um número de operação — mas nunca saldo,
 * lançamento ou nome de conta.
 */

import type {
  AdminSettings,
  AdminSystemHealth,
  AdminUser,
  AdminUserListResponse,
} from '@fina/contracts';
import type { PrismaClient } from '@fina/db';
import { audit } from '../audit';
import { ConflictError, NotFoundError, type Ctx } from '../ctx';
import { withTransaction } from '../transaction';
import { createManualResetLink } from '../auth/password-reset';

/** UC-128. */
export async function listUsers(prisma: PrismaClient): Promise<AdminUserListResponse> {
  const rows = await prisma.user.findMany({
    orderBy: [{ createdAt: 'asc' }],
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
      // Uma CONTAGEM de espaços, não os espaços: saber que alguém tem três
      // workspaces é informação de operação; saber quais são já é o começo
      // de saber o que há dentro deles.
      _count: { select: { memberships: true, sessions: true } },
    },
  });

  return {
    users: rows.map((row): AdminUser => ({
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      isActive: row.isActive,
      lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      workspaceCount: row._count.memberships,
      sessionCount: row._count.sessions,
    })),
  };
}

/**
 * UC-129. Desativar tira o acesso e mantém os dados.
 *
 * As sessões ativas são revogadas na mesma transação: sem isso, quem foi
 * desativado continuaria usando o sistema por até quinze minutos, que é a vida
 * do access token. "Desativado mas ainda dentro" não é desativado.
 *
 * Um administrador não pode desativar a si mesmo — é o caminho mais curto para
 * uma instalação sem ninguém que possa reabrir a porta.
 */
export async function setUserActive(
  ctx: Ctx,
  userId: string,
  isActive: boolean,
): Promise<{ revokedSessions: number }> {
  if (userId === ctx.actorId && !isActive) {
    throw new ConflictError(
      'Você não pode desativar a própria conta: ninguém sobraria para reativá-la.',
      'CANNOT_DEACTIVATE_SELF',
    );
  }

  return withTransaction(ctx, async ({ tx }) => {
    const before = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, isActive: true, role: true, email: true },
    });
    if (!before) throw new NotFoundError('Usuário');

    if (!isActive && before.role === 'ADMIN') {
      const admins = await tx.user.count({ where: { role: 'ADMIN', isActive: true } });
      if (admins <= 1) {
        throw new ConflictError(
          'Este é o último administrador ativo. Promova outra pessoa antes de desativá-lo.',
          'LAST_ADMIN',
        );
      }
    }

    await tx.user.update({ where: { id: userId }, data: { isActive } });

    const revoked = isActive
      ? { count: 0 }
      : await tx.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });

    await audit(tx, ctx, 'User', userId, 'UPDATE', { isActive: before.isActive }, { isActive });

    return { revokedSessions: revoked.count };
  });
}

// ------------------------------------------------------------ configuração

const REGISTRATION_KEY = 'allowRegistration';

/**
 * UC-130. O cadastro aberto ou fechado, em runtime.
 *
 * Gravado numa tabela e não numa variável: o valor precisa sobreviver ao
 * restart e ser o mesmo nas duas réplicas da API. Fechar o cadastro e vê-lo
 * reabrir sozinho no próximo deploy seria pior que não ter o botão.
 *
 * O `.env` continua sendo o valor INICIAL: ele vale enquanto ninguém tiver
 * mexido, e é o que faz uma instalação nova nascer configurada.
 *
 * Não se chama `readSettings` porque `auth/profile.ts` já exporta um com esse
 * nome, que lê as preferências do USUÁRIO. Os dois sairiam do mesmo `index.ts`
 * e um esconderia o outro.
 */
export async function readAppSettings(
  prisma: PrismaClient,
  fallbackAllowRegistration: boolean,
): Promise<AdminSettings> {
  const row = await prisma.appSetting.findUnique({ where: { key: REGISTRATION_KEY } });
  const stored = (row?.value as { enabled?: boolean } | null)?.enabled;

  return {
    allowRegistration: typeof stored === 'boolean' ? stored : fallbackAllowRegistration,
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

export async function setAllowRegistration(ctx: Ctx, enabled: boolean): Promise<AdminSettings> {
  return withTransaction(ctx, async ({ tx }) => {
    const row = await tx.appSetting.upsert({
      where: { key: REGISTRATION_KEY },
      create: { key: REGISTRATION_KEY, value: { enabled }, updatedBy: ctx.actorId },
      update: { value: { enabled }, updatedBy: ctx.actorId },
    });

    await audit(tx, ctx, 'AppSetting', REGISTRATION_KEY, 'UPDATE', null, { enabled });

    return { allowRegistration: enabled, updatedAt: row.updatedAt.toISOString() };
  });
}

/**
 * UC-131. O link de reset que o admin entrega por fora, quando não há SMTP.
 *
 * A emissão do token mora em `createManualResetLink` (password-reset.ts), que
 * já existia e já grava só o hash e a auditoria. Aqui fica o que é do admin e
 * não do reset: as duas recusas — conta inexistente e conta desativada — e a
 * invalidação dos links anteriores. Um link de acesso à conta que continua
 * valendo depois de outro ter sido emitido é uma porta esquecida aberta.
 */
export async function issueResetLink(
  ctx: Ctx,
  userId: string,
): Promise<{ token: string; email: string }> {
  const user = await ctx.prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, isActive: true },
  });
  if (!user) throw new NotFoundError('Usuário');
  if (!user.isActive) {
    throw new ConflictError(
      'Esta conta está desativada. Reative antes de gerar o link.',
      'USER_INACTIVE',
    );
  }

  await ctx.prisma.passwordResetToken.updateMany({
    where: { userId, usedAt: null },
    data: { usedAt: new Date() },
  });

  const token = await createManualResetLink(ctx, userId);
  return { token, email: user.email };
}

// ------------------------------------------------------------------ saúde

export interface HealthProbe {
  natsConnected: boolean;
  streamMessages: number | null;
  dlqMessages: number | null;
}

/**
 * UC-132. O painel de saúde.
 *
 * O que ele mostra é escolhido pelo que falha em silêncio: o outbox pendente
 * denuncia um relay parado, e a última execução de cada cron denuncia um job
 * que morreu. Um serviço fora do ar a gente descobre na hora; um cron que
 * parou de rodar às três da manhã ninguém descobre até faltar o dado.
 */
export async function systemHealth(
  prisma: PrismaClient,
  probe: HealthProbe,
): Promise<AdminSystemHealth> {
  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);

  const [pendingOutbox, stuckOutbox, jobs, users, workspaces, transactions] = await Promise.all([
    prisma.outbox.count({ where: { publishedAt: null } }),
    // Pendente há mais de dez minutos: o relay de fallback roda a cada 30 s,
    // então isso não é fila, é problema.
    prisma.outbox.count({ where: { publishedAt: null, createdAt: { lt: tenMinutesAgo } } }),
    prisma.jobRun.findMany({ orderBy: { name: 'asc' } }),
    prisma.user.count({ where: { isActive: true } }),
    prisma.workspace.count({ where: { deletedAt: null } }),
    prisma.transaction.count({ where: { deletedAt: null } }),
  ]);

  return {
    natsConnected: probe.natsConnected,
    streamMessages: probe.streamMessages,
    dlqMessages: probe.dlqMessages,
    pendingOutbox,
    stuckOutbox,
    jobs: jobs.map((job) => ({
      name: job.name,
      startedAt: job.startedAt.toISOString(),
      finishedAt: job.finishedAt?.toISOString() ?? null,
      ok: job.ok,
      detail: job.detail,
      failures: job.failures,
    })),
    counts: { users, workspaces, transactions },
  };
}

/**
 * Registra a execução de um cron, para o painel acima.
 *
 * Chamado pelo worker em volta de cada job. `failures` acumula e só zera num
 * sucesso: um job que falha uma vez por semana e se recupera é ruído; um que
 * falhou nas últimas cinco execuções é um problema, e é essa diferença que o
 * contador mostra.
 */
export async function recordJobRun(
  prisma: PrismaClient,
  name: string,
  outcome: { ok: boolean; detail?: string; startedAt: Date },
): Promise<void> {
  const previous = await prisma.jobRun.findUnique({ where: { name } });
  const failures = outcome.ok ? 0 : (previous?.failures ?? 0) + 1;

  await prisma.jobRun.upsert({
    where: { name },
    create: {
      name,
      startedAt: outcome.startedAt,
      finishedAt: new Date(),
      ok: outcome.ok,
      detail: outcome.detail ?? null,
      failures,
    },
    update: {
      startedAt: outcome.startedAt,
      finishedAt: new Date(),
      ok: outcome.ok,
      detail: outcome.detail ?? null,
      failures,
    },
  });
}
