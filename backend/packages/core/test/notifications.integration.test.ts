/**
 * Testes de integração da etapa 6 — os critérios de aceite, executáveis.
 *
 * O que só um Postgres de verdade prova aqui: que os dois canais são mesmo
 * independentes, que reprocessar o mesmo evento não cria uma segunda
 * notificação (é a unique de `ProcessedEvent` que garante, não um `if`), e que
 * o evento `notification.created` sai no canal do DESTINATÁRIO, não no de quem
 * causou a ação.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createWorkspace,
  deliverToUser,
  deliverToWorkspace,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  notifyWorkspaceNow,
  processOnce,
  registerUser,
  resolvedPreferences,
  unreadCount,
  updateNotificationPreferences,
  withTransaction,
} from '../src';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

beforeEach(resetDatabase);
afterAll(closeDatabase);

async function scenario() {
  const { userId: donaId } = await registerUser(
    anonCtx,
    { name: 'Dona do espaço', email: 'dona@exemplo.com', password: 'senha-de-teste-123' },
    { allowRegistration: true },
  );

  const { id: workspaceId } = await createWorkspace(ctxFor(donaId), donaId, {
    name: 'Casa',
    currency: 'BRL',
  });

  return { donaId, workspaceId, ctx: ctxFor(donaId, workspaceId) };
}

/** Um segundo membro no mesmo espaço. */
async function segundoMembro(workspaceId: string) {
  const { userId } = await registerUser(
    anonCtx,
    { name: 'Outra pessoa', email: 'outra@exemplo.com', password: 'senha-de-teste-123' },
    { allowRegistration: true },
  );

  await prisma.workspaceMember.create({
    data: { workspaceId, userId, role: 'EDITOR' },
  });

  return userId;
}

const aviso = {
  type: 'GOAL_COMPLETED' as const,
  title: 'Meta atingida',
  body: 'Você juntou os R$ 8.000,00.',
};

describe('UC-123 — o aviso chega no sino', () => {
  it('cria uma notificação por membro do espaço', async () => {
    const s = await scenario();
    await segundoMembro(s.workspaceId);

    const result = await notifyWorkspaceNow(s.ctx, aviso);

    expect(result.created).toBe(2);
    expect(await prisma.notification.count()).toBe(2);
  });

  it('e publica notification.created no canal de CADA destinatário', async () => {
    const s = await scenario();
    const outroId = await segundoMembro(s.workspaceId);

    await notifyWorkspaceNow(s.ctx, aviso);

    const subjects = (
      await prisma.outbox.findMany({ where: { subject: { contains: 'notification.created' } } })
    ).map((e) => e.subject);

    expect(subjects).toContain(`fina.user.${s.donaId}.notification.created`);
    expect(subjects).toContain(`fina.user.${outroId}.notification.created`);
  });

  it('o evento carrega quantas não-lidas o usuário tem agora', async () => {
    const s = await scenario();

    await notifyWorkspaceNow(s.ctx, aviso);
    await notifyWorkspaceNow(s.ctx, { ...aviso, title: 'Outra meta' });

    const eventos = await prisma.outbox.findMany({
      where: { subject: `fina.user.${s.donaId}.notification.created` },
      orderBy: { createdAt: 'asc' },
    });

    const contagens = eventos.map(
      (e) => (e.payload as { data: { unreadCount: number } }).data.unreadCount,
    );
    expect(contagens).toEqual([1, 2]);
  });

  it('quem causou a ação NÃO é avisado quando pedido', async () => {
    const s = await scenario();
    const outroId = await segundoMembro(s.workspaceId);

    const result = await notifyWorkspaceNow(s.ctx, aviso, { excludeUserId: s.donaId });

    expect(result.created).toBe(1);
    const dona = await prisma.notification.count({ where: { userId: s.donaId } });
    const outro = await prisma.notification.count({ where: { userId: outroId } });
    expect(dona).toBe(0);
    expect(outro).toBe(1);
  });

  it('membro inativo não recebe', async () => {
    const s = await scenario();
    const outroId = await segundoMembro(s.workspaceId);
    await prisma.user.update({ where: { id: outroId }, data: { isActive: false } });

    const result = await notifyWorkspaceNow(s.ctx, aviso);

    expect(result.created).toBe(1);
  });
});

describe('UC-125 — os dois canais são independentes', () => {
  it('por padrão: sino ligado, e-mail desligado', async () => {
    const s = await scenario();

    const result = await notifyWorkspaceNow(s.ctx, aviso);

    expect(result.created).toBe(1);
    expect(result.emails).toEqual([]);
  });

  it('ligar só o e-mail: sai e-mail e NÃO sai notificação', async () => {
    const s = await scenario();
    await updateNotificationPreferences(s.ctx, s.donaId, [
      { type: 'GOAL_COMPLETED', inApp: false, email: true },
    ]);

    const result = await notifyWorkspaceNow(s.ctx, aviso);

    expect(result.created).toBe(0);
    expect(result.emails).toHaveLength(1);
    expect(result.emails[0]!.email).toBe('dona@exemplo.com');
  });

  it('desligar os dois: nada sai', async () => {
    const s = await scenario();
    await updateNotificationPreferences(s.ctx, s.donaId, [
      { type: 'GOAL_COMPLETED', inApp: false, email: false },
    ]);

    const result = await notifyWorkspaceNow(s.ctx, aviso);

    expect(result.created).toBe(0);
    expect(result.emails).toEqual([]);
  });

  it('a preferência é POR TIPO: desligar um não desliga o outro', async () => {
    const s = await scenario();
    await updateNotificationPreferences(s.ctx, s.donaId, [
      { type: 'GOAL_COMPLETED', inApp: false, email: false },
    ]);

    const meta = await notifyWorkspaceNow(s.ctx, aviso);
    const previsao = await notifyWorkspaceNow(s.ctx, {
      type: 'FORECAST_NEGATIVE_BALANCE',
      title: 'Saldo negativo',
      body: 'Em março.',
    });

    expect(meta.created).toBe(0);
    expect(previsao.created).toBe(1);
  });

  it('cada membro tem a SUA preferência', async () => {
    const s = await scenario();
    const outroId = await segundoMembro(s.workspaceId);
    await updateNotificationPreferences(s.ctx, s.donaId, [
      { type: 'GOAL_COMPLETED', inApp: false, email: false },
    ]);

    const result = await notifyWorkspaceNow(s.ctx, aviso);

    expect(result.created).toBe(1);
    expect(await prisma.notification.count({ where: { userId: outroId } })).toBe(1);
  });
});

describe('preferências resolvidas', () => {
  it('devolve o catálogo inteiro mesmo sem nenhuma linha salva', async () => {
    const s = await scenario();

    const preferences = await resolvedPreferences(prisma, s.donaId);

    expect(preferences.length).toBeGreaterThan(5);
    const meta = preferences.find((p) => p.type === 'GOAL_COMPLETED');
    expect(meta).toEqual({ type: 'GOAL_COMPLETED', inApp: true, email: false });
  });

  it('os tipos TRANSACIONAIS ficam de fora: não são configuráveis', async () => {
    const s = await scenario();

    const preferences = await resolvedPreferences(prisma, s.donaId);

    expect(preferences.map((p) => p.type)).not.toContain('PASSWORD_RESET');
    expect(preferences.map((p) => p.type)).not.toContain('WORKSPACE_INVITATION');
  });

  it('o que foi salvo sobrescreve o padrão', async () => {
    const s = await scenario();
    await updateNotificationPreferences(s.ctx, s.donaId, [
      { type: 'GOAL_COMPLETED', inApp: false, email: true },
    ]);

    const preferences = await resolvedPreferences(prisma, s.donaId);

    expect(preferences.find((p) => p.type === 'GOAL_COMPLETED')).toEqual({
      type: 'GOAL_COMPLETED',
      inApp: false,
      email: true,
    });
  });

  it('desligar o reset de senha NÃO tem efeito — é transacional', async () => {
    const s = await scenario();
    await updateNotificationPreferences(s.ctx, s.donaId, [
      { type: 'PASSWORD_RESET', inApp: false, email: false },
    ]);

    const result = await withTransaction(s.ctx, async (txCtx) =>
      deliverToUser(txCtx, s.donaId, {
        type: 'PASSWORD_RESET',
        title: 'Redefinir sua senha',
        body: 'Link.',
      }),
    );

    // O e-mail sai mesmo assim: desligá-lo deixaria a pessoa sem como voltar.
    expect(result.emails).toHaveLength(1);
  });
});

describe('UC-124 — marcar como lida', () => {
  it('marca uma e o contador cai', async () => {
    const s = await scenario();
    await notifyWorkspaceNow(s.ctx, aviso);
    await notifyWorkspaceNow(s.ctx, { ...aviso, title: 'Outra' });

    const antes = await unreadCount(prisma, s.donaId);
    const primeira = await prisma.notification.findFirstOrThrow({ where: { userId: s.donaId } });
    await markNotificationRead(prisma, s.donaId, primeira.id);

    expect(antes).toBe(2);
    expect(await unreadCount(prisma, s.donaId)).toBe(1);
  });

  it('marcar duas vezes não muda a data da primeira leitura', async () => {
    const s = await scenario();
    await notifyWorkspaceNow(s.ctx, aviso);
    const n = await prisma.notification.findFirstOrThrow({ where: { userId: s.donaId } });

    await markNotificationRead(prisma, s.donaId, n.id);
    const primeira = await prisma.notification.findFirstOrThrow({ where: { id: n.id } });
    await markNotificationRead(prisma, s.donaId, n.id);
    const segunda = await prisma.notification.findFirstOrThrow({ where: { id: n.id } });

    expect(segunda.readAt?.getTime()).toBe(primeira.readAt?.getTime());
  });

  it('marca todas de uma vez', async () => {
    const s = await scenario();
    await notifyWorkspaceNow(s.ctx, aviso);
    await notifyWorkspaceNow(s.ctx, { ...aviso, title: 'Outra' });

    const marcadas = await markAllNotificationsRead(prisma, s.donaId);

    expect(marcadas).toBe(2);
    expect(await unreadCount(prisma, s.donaId)).toBe(0);
  });

  it('NÃO marca a notificação de outra pessoa', async () => {
    const s = await scenario();
    const outroId = await segundoMembro(s.workspaceId);
    await notifyWorkspaceNow(s.ctx, aviso);

    const doOutro = await prisma.notification.findFirstOrThrow({ where: { userId: outroId } });
    await expect(markNotificationRead(prisma, s.donaId, doOutro.id)).rejects.toThrow();
    expect(await unreadCount(prisma, outroId)).toBe(1);
  });

  it('a listagem devolve o contador junto', async () => {
    const s = await scenario();
    await notifyWorkspaceNow(s.ctx, aviso);

    const page = await listNotifications(prisma, s.donaId, {
      page: 1,
      pageSize: 20,
      unreadOnly: 'false',
    });

    expect(page.items).toHaveLength(1);
    expect(page.unreadCount).toBe(1);
  });

  it('o filtro de não lidas funciona', async () => {
    const s = await scenario();
    await notifyWorkspaceNow(s.ctx, aviso);
    await markAllNotificationsRead(prisma, s.donaId);

    const todas = await listNotifications(prisma, s.donaId, {
      page: 1,
      pageSize: 20,
      unreadOnly: 'false',
    });
    const naoLidas = await listNotifications(prisma, s.donaId, {
      page: 1,
      pageSize: 20,
      unreadOnly: 'true',
    });

    expect(todas.items).toHaveLength(1);
    expect(naoLidas.items).toHaveLength(0);
  });
});

describe('idempotência do consumer (§9.3)', () => {
  it('o MESMO evento processado duas vezes cria UMA notificação', async () => {
    const s = await scenario();
    const eventId = '01a0e3c1-0000-7000-8000-0000000000aa';

    const entregar = () =>
      processOnce(s.ctx, 'worker-notifications', eventId, async (txCtx) =>
        deliverToWorkspace(txCtx, s.workspaceId, aviso),
      );

    const primeira = await entregar();
    const segunda = await entregar();

    expect(primeira.processed).toBe(true);
    expect(segunda.processed).toBe(false);
    expect(await prisma.notification.count()).toBe(1);
  });

  it('duas réplicas processando em PARALELO também criam uma só', async () => {
    const s = await scenario();
    const eventId = '01a0e3c1-0000-7000-8000-0000000000bb';

    const entregar = () =>
      processOnce(s.ctx, 'worker-notifications', eventId, async (txCtx) =>
        deliverToWorkspace(txCtx, s.workspaceId, aviso),
      );

    const [a, b] = await Promise.all([entregar(), entregar()]);

    expect([a.processed, b.processed].filter(Boolean)).toHaveLength(1);
    expect(await prisma.notification.count()).toBe(1);
  });

  it('eventos DIFERENTES criam notificações diferentes', async () => {
    const s = await scenario();

    for (const id of [
      '01a0e3c1-0000-7000-8000-0000000000c1',
      '01a0e3c1-0000-7000-8000-0000000000c2',
    ]) {
      await processOnce(s.ctx, 'worker-notifications', id, async (txCtx) =>
        deliverToWorkspace(txCtx, s.workspaceId, aviso),
      );
    }

    expect(await prisma.notification.count()).toBe(2);
  });
});
