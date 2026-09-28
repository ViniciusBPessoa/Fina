/**
 * UC-123 a UC-125: entrega de notificações.
 *
 * Três decisões sustentam este arquivo.
 *
 *   1. **A preferência é resolvida contra o CATÁLOGO, não contra o banco.** A
 *      tabela só guarda o que o usuário mudou; quem nunca abriu as preferências
 *      não tem linha nenhuma. Ler só a tabela faria o padrão ser "nada" em vez
 *      de "o que o contrato diz".
 *
 *   2. **O e-mail sai FORA da transação.** `deliver` grava as notificações e
 *      devolve quem quer e-mail; quem chama envia depois do commit. Enviar
 *      dentro faria um rollback deixar para trás um e-mail já entregue,
 *      falando de algo que não aconteceu.
 *
 *   3. **Quem agiu não é avisado do que acabou de fazer** (§9.2). O ator sai da
 *      lista de destinatários quando a ação foi humana; no cron o ator é o
 *      sistema, que não é membro de nada, então ninguém é excluído.
 */

import {
  CONFIGURABLE_NOTIFICATION_TYPES,
  notificationSpec,
  type ListNotificationsQuery,
  type Notification,
  type NotificationType,
  type ResolvedPreference,
  type NotificationsResponse,
} from '@fina/contracts';
import { NotificationCreated } from '@fina/events';
import type { Prisma, PrismaClient } from '@fina/db';
import { uuidv7 } from '@fina/utils';
import { NotFoundError, requireWorkspace, type Ctx, type TxCtx } from '../ctx';
import { outbox } from '../outbox';
import { withTransaction } from '../transaction';

export interface NotificationDraft {
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface EmailRecipient {
  userId: string;
  email: string;
  name: string;
}

export interface DeliveryResult {
  created: number;
  /** Quem quer por e-mail. O envio é responsabilidade de quem chamou. */
  emails: EmailRecipient[];
}

interface Recipient {
  id: string;
  email: string;
  name: string;
}

/**
 * A preferência efetiva de um usuário para um tipo.
 *
 * Tipo transacional ignora a tabela: reset de senha e convite não são avisos,
 * são o mecanismo. Desligar o e-mail do reset deixaria a pessoa sem como
 * voltar para a conta.
 */
function effectivePreference(
  type: string,
  saved: { inApp: boolean; email: boolean } | undefined,
): { inApp: boolean; email: boolean } {
  const spec = notificationSpec(type);
  if (!spec) return { inApp: true, email: false };
  if (spec.transactional) return { inApp: spec.defaultInApp, email: spec.defaultEmail };

  return {
    inApp: saved?.inApp ?? spec.defaultInApp,
    email: saved?.email ?? spec.defaultEmail,
  };
}

async function preferencesFor(
  tx: Prisma.TransactionClient,
  userIds: string[],
  type: string,
): Promise<Map<string, { inApp: boolean; email: boolean }>> {
  const rows = await tx.notificationPreference.findMany({
    where: { userId: { in: userIds }, type },
    select: { userId: true, inApp: true, email: true },
  });
  return new Map(rows.map((r) => [r.userId, { inApp: r.inApp, email: r.email }]));
}

async function deliver(
  txCtx: TxCtx,
  recipients: Recipient[],
  draft: NotificationDraft,
  workspaceId: string | null,
): Promise<DeliveryResult> {
  const { tx } = txCtx;
  if (recipients.length === 0) return { created: 0, emails: [] };

  const saved = await preferencesFor(
    tx,
    recipients.map((r) => r.id),
    draft.type,
  );

  const emails: EmailRecipient[] = [];
  let created = 0;

  for (const recipient of recipients) {
    const preference = effectivePreference(draft.type, saved.get(recipient.id));

    if (preference.email) {
      emails.push({ userId: recipient.id, email: recipient.email, name: recipient.name });
    }
    if (!preference.inApp) continue;

    const id = uuidv7();
    await tx.notification.create({
      data: {
        id,
        userId: recipient.id,
        workspaceId,
        type: draft.type,
        title: draft.title,
        body: draft.body,
        data: (draft.data ?? {}) as Prisma.InputJsonValue,
      },
    });
    created += 1;

    const unreadCount = await tx.notification.count({
      where: { userId: recipient.id, readAt: null },
    });

    // O evento é do USUÁRIO, por isso o ctx de publicação troca o ator: é o
    // canal `fina.user.{id}.>` dele que o SSE está escutando.
    await outbox(
      tx,
      NotificationCreated,
      { notificationId: id, type: draft.type, title: draft.title, unreadCount },
      { ...txCtx, actorId: recipient.id, workspaceId: undefined },
    );
  }

  return { created, emails };
}

/** Avisa todo mundo do espaço, menos quem causou a ação. */
export async function deliverToWorkspace(
  txCtx: TxCtx,
  workspaceId: string,
  draft: NotificationDraft,
  options: { excludeUserId?: string } = {},
): Promise<DeliveryResult> {
  const members = await txCtx.tx.workspaceMember.findMany({
    where: {
      workspaceId,
      ...(options.excludeUserId ? { userId: { not: options.excludeUserId } } : {}),
      user: { isActive: true },
    },
    select: { user: { select: { id: true, email: true, name: true } } },
  });

  return deliver(
    txCtx,
    members.map((m) => m.user),
    draft,
    workspaceId,
  );
}

export async function deliverToUser(
  txCtx: TxCtx,
  userId: string,
  draft: NotificationDraft,
  workspaceId: string | null = null,
): Promise<DeliveryResult> {
  const user = await txCtx.tx.user.findFirst({
    where: { id: userId, isActive: true },
    select: { id: true, email: true, name: true },
  });
  if (!user) return { created: 0, emails: [] };

  return deliver(txCtx, [user], draft, workspaceId);
}

// -------------------------------------------------------------------- leitura

function toDto(row: {
  id: string;
  workspaceId: string | null;
  type: string;
  title: string;
  body: string;
  data: Prisma.JsonValue;
  readAt: Date | null;
  createdAt: Date;
}): Notification {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    type: row.type,
    title: row.title,
    body: row.body,
    data: (row.data ?? {}) as Record<string, unknown>,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listNotifications(
  prisma: PrismaClient,
  userId: string,
  query: ListNotificationsQuery,
): Promise<NotificationsResponse> {
  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId, ...(query.unreadOnly === 'true' ? { readAt: null } : {}) },
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ]);

  return { items: rows.map(toDto), unreadCount };
}

export async function unreadCount(prisma: PrismaClient, userId: string): Promise<number> {
  return prisma.notification.count({ where: { userId, readAt: null } });
}

/** UC-124. Marcar de novo não muda a data — a primeira leitura é a que vale. */
export async function markNotificationRead(
  prisma: PrismaClient,
  userId: string,
  notificationId: string,
): Promise<void> {
  const result = await prisma.notification.updateMany({
    where: { id: notificationId, userId, readAt: null },
    data: { readAt: new Date() },
  });

  if (result.count === 0) {
    const exists = await prisma.notification.findFirst({
      where: { id: notificationId, userId },
      select: { id: true },
    });
    if (!exists) throw new NotFoundError('Notificação');
  }
}

export async function markAllNotificationsRead(
  prisma: PrismaClient,
  userId: string,
): Promise<number> {
  const result = await prisma.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
  return result.count;
}

/**
 * As preferências efetivas, catálogo + o que o usuário mudou.
 *
 * Sempre devolve a lista inteira dos tipos configuráveis, mesmo os que o
 * usuário nunca tocou: a tela precisa mostrar todos os interruptores, e
 * devolver só as linhas salvas faria a tela inventar os defaults por conta —
 * um segundo lugar para a mesma regra divergir.
 */
export async function resolvedPreferences(
  prisma: PrismaClient,
  userId: string,
): Promise<ResolvedPreference[]> {
  const rows = await prisma.notificationPreference.findMany({
    where: { userId },
    select: { type: true, inApp: true, email: true },
  });
  const saved = new Map(rows.map((r) => [r.type, { inApp: r.inApp, email: r.email }]));

  // `CONFIGURABLE_NOTIFICATION_TYPES` já exclui os transacionais E os tipos
  // cujo evento ainda não existe (cartão, importação). A tela usava essa
  // mesma lista e a API devolvia todos: duas verdades sobre a mesma pergunta.
  return CONFIGURABLE_NOTIFICATION_TYPES.map((spec) => ({
    type: spec.type,
    ...effectivePreference(spec.type, saved.get(spec.type)),
  }));
}

/** Os workspaces do usuário — o SSE assina o canal de cada um (§9.4). */
export async function workspaceIdsOf(prisma: PrismaClient, userId: string): Promise<string[]> {
  const rows = await prisma.workspaceMember.findMany({
    where: { userId, workspace: { deletedAt: null } },
    select: { workspaceId: true },
  });
  return rows.map((r) => r.workspaceId);
}

/** Usado pelos testes de integração para simular o efeito de um consumer. */
export async function notifyWorkspaceNow(
  ctx: Ctx,
  draft: NotificationDraft,
  options: { excludeUserId?: string } = {},
): Promise<DeliveryResult> {
  const workspaceId = requireWorkspace(ctx);
  return withTransaction(ctx, async (txCtx) =>
    deliverToWorkspace(txCtx, workspaceId, draft, options),
  );
}
