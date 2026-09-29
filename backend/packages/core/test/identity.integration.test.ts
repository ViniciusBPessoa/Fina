/**
 * Testes de integração da etapa 2 — os critérios de aceite, executáveis.
 *
 * Cada `describe` cita o caso de uso que prova. Quando um destes falhar, o que
 * quebrou tem nome e está escrito na §7 do ARQUITETURA.md.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { countDefaultCategories } from '@fina/db';
import {
  acceptInvitation,
  authenticate,
  changeMemberRole,
  createWorkspace,
  findMembership,
  inviteMember,
  findIdempotentResponse,
  issueSession,
  leaveWorkspace,
  registerUser,
  removeMember,
  requestPasswordReset,
  rotateSession,
  saveIdempotentResponse,
} from '../src';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

const OPEN = { allowRegistration: true };
const CLOSED = { allowRegistration: false };

beforeEach(resetDatabase);
afterAll(closeDatabase);

async function register(email: string, name = 'Fulano', options = OPEN, inviteToken?: string) {
  return registerUser(
    anonCtx,
    { name, email, password: 'senha-de-teste-123', ...(inviteToken ? { inviteToken } : {}) },
    options,
  );
}

describe('UC-001 · UC-002 — criar conta', () => {
  it('o primeiro usuário vira ADMIN e o segundo não', async () => {
    const first = await register('primeiro@exemplo.com');
    const second = await register('segundo@exemplo.com');

    expect(first.isFirstUser).toBe(true);
    expect(second.isFirstUser).toBe(false);

    const users = await prisma.user.findMany({ select: { email: true, role: true } });
    expect(users.find((u) => u.email === 'primeiro@exemplo.com')?.role).toBe('ADMIN');
    expect(users.find((u) => u.email === 'segundo@exemplo.com')?.role).toBe('USER');
  });

  it('cria workspace pessoal, membership de OWNER e as categorias padrão', async () => {
    const { userId, workspaceId } = await register('novo@exemplo.com');

    const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId } });
    expect(workspace?.ownerId).toBe(userId);

    // A invariante da §8.3: ownerId e membership OWNER andam juntos
    const membership = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });
    expect(membership?.role).toBe('OWNER');

    const categories = await prisma.category.count({ where: { workspaceId } });
    expect(categories).toBe(countDefaultCategories());
  });

  it('recusa e-mail repetido sem deixar conta pela metade', async () => {
    await register('repetido@exemplo.com');
    await expect(register('repetido@exemplo.com')).rejects.toThrow(/já existe/i);

    // A transação inteira desfez: nenhum workspace órfão ficou para trás
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.workspace.count()).toBe(1);
  });
});

describe('UC-022 — convite fura o registro fechado', () => {
  it('registro fechado bloqueia quem não tem convite', async () => {
    await register('dono@exemplo.com');
    await expect(register('estranho@exemplo.com', 'Estranho', CLOSED)).rejects.toThrow(/fechado/i);
  });

  it('mas quem tem convite entra, e já vira membro na mesma transação', async () => {
    const owner = await register('dono@exemplo.com');
    const invite = await inviteMember(ctxFor(owner.userId, owner.workspaceId), owner.workspaceId, {
      email: 'convidado@exemplo.com',
      role: 'EDITOR',
    });

    const guest = await register('convidado@exemplo.com', 'Convidado', CLOSED, invite.token);

    const membership = await findMembership(prisma, owner.workspaceId, guest.userId);
    expect(membership?.role).toBe('EDITOR');

    const invitation = await prisma.invitation.findUnique({ where: { id: invite.id } });
    expect(invitation?.acceptedAt).not.toBeNull();
  });

  it('o convite só vale para o e-mail convidado', async () => {
    const owner = await register('dono@exemplo.com');
    const invite = await inviteMember(ctxFor(owner.userId, owner.workspaceId), owner.workspaceId, {
      email: 'convidado@exemplo.com',
      role: 'EDITOR',
    });

    // Token correto, e-mail diferente: o link vazado não serve para outra pessoa
    await expect(register('intruso@exemplo.com', 'Intruso', CLOSED, invite.token)).rejects.toThrow(
      /fechado/i,
    );
  });
});

describe('UC-003 — entrar', () => {
  it('aceita a senha certa e recusa a errada com a MESMA mensagem de e-mail inexistente', async () => {
    await register('pessoa@exemplo.com');

    const user = await authenticate(prisma, 'pessoa@exemplo.com', 'senha-de-teste-123');
    expect(user.email).toBe('pessoa@exemplo.com');

    const senhaErrada = await authenticate(prisma, 'pessoa@exemplo.com', 'errada').catch(
      (e: Error) => e.message,
    );
    const emailInexistente = await authenticate(prisma, 'ninguem@exemplo.com', 'errada').catch(
      (e: Error) => e.message,
    );

    // Mensagens idênticas: o endpoint não é um verificador de cadastro (§13)
    expect(senhaErrada).toBe(emailInexistente);
  });

  it('conta desativada não entra', async () => {
    const { userId } = await register('inativo@exemplo.com');
    await prisma.user.update({ where: { id: userId }, data: { isActive: false } });

    await expect(authenticate(prisma, 'inativo@exemplo.com', 'senha-de-teste-123')).rejects.toThrow(
      /desativada/i,
    );
  });
});

describe('UC-004 · UC-005 — rotação e detecção de reuso', () => {
  it('a rotação invalida o token anterior', async () => {
    const { userId } = await register('sessao@exemplo.com');
    const session = await issueSession(prisma, userId, {}, 30);

    const rotated = await rotateSession(anonCtx, session.refreshToken, {}, 30);
    expect(rotated.refreshToken).not.toBe(session.refreshToken);
    expect(rotated.familyId).toBe(session.familyId);
  });

  it('REUSAR um refresh já rotacionado derruba a linhagem inteira', async () => {
    const { userId } = await register('roubado@exemplo.com');
    const original = await issueSession(prisma, userId, {}, 30);

    // O dono renova normalmente
    const rotated = await rotateSession(anonCtx, original.refreshToken, {}, 30);

    // O ladrão tenta usar a cópia do token antigo
    await expect(rotateSession(anonCtx, original.refreshToken, {}, 30)).rejects.toThrow(
      /segurança/i,
    );

    // E aí NINGUÉM continua: o token novo do dono também morre
    await expect(rotateSession(anonCtx, rotated.refreshToken, {}, 30)).rejects.toThrow();

    const ativas = await prisma.session.count({ where: { userId, revokedAt: null } });
    expect(ativas).toBe(0);
  });
});

describe('UC-028 — isolamento entre workspaces', () => {
  it('um usuário não tem vínculo com o workspace de outro', async () => {
    const a = await register('a@exemplo.com');
    const b = await register('b@exemplo.com');

    expect(await findMembership(prisma, a.workspaceId, a.userId)).not.toBeNull();

    // É esta resposta nula que o guard traduz em 404 — nunca 403 (§7.1)
    expect(await findMembership(prisma, b.workspaceId, a.userId)).toBeNull();
    expect(await findMembership(prisma, a.workspaceId, b.userId)).toBeNull();
  });

  it('workspace apagado deixa de ter membros visíveis', async () => {
    const a = await register('a@exemplo.com');
    await prisma.workspace.update({
      where: { id: a.workspaceId },
      data: { deletedAt: new Date() },
    });

    expect(await findMembership(prisma, a.workspaceId, a.userId)).toBeNull();
  });
});

describe('UC-023 · UC-024 · UC-025 — o último responsável', () => {
  it('não pode ser rebaixado', async () => {
    const owner = await register('dono@exemplo.com');
    await expect(
      changeMemberRole(
        ctxFor(owner.userId, owner.workspaceId),
        owner.workspaceId,
        owner.userId,
        'EDITOR',
      ),
    ).rejects.toThrow(/último responsável/i);
  });

  it('não pode ser removido', async () => {
    const owner = await register('dono@exemplo.com');
    await expect(
      removeMember(ctxFor(owner.userId, owner.workspaceId), owner.workspaceId, owner.userId),
    ).rejects.toThrow(/último responsável/i);
  });

  it('não pode sair sozinho do espaço', async () => {
    const owner = await register('dono@exemplo.com');
    await expect(
      leaveWorkspace(ctxFor(owner.userId, owner.workspaceId), owner.workspaceId, owner.userId),
    ).rejects.toThrow(/único responsável/i);
  });

  it('mas pode, depois de promover outra pessoa — e a titularidade passa junto', async () => {
    const owner = await register('dono@exemplo.com');
    const other = await register('outro@exemplo.com');

    const ctx = ctxFor(owner.userId, owner.workspaceId);
    const invite = await inviteMember(ctx, owner.workspaceId, {
      email: 'outro@exemplo.com',
      role: 'EDITOR',
    });
    await acceptInvitation(ctxFor(other.userId), invite.token, other.userId);

    await changeMemberRole(ctx, owner.workspaceId, other.userId, 'OWNER');

    // A invariante da §8.3 acompanha a promoção
    const workspace = await prisma.workspace.findUnique({ where: { id: owner.workspaceId } });
    expect(workspace?.ownerId).toBe(other.userId);

    await expect(leaveWorkspace(ctx, owner.workspaceId, owner.userId)).resolves.toBeUndefined();
  });
});

describe('UC-017 · UC-021 — convites', () => {
  it('não permite dois convites pendentes para o mesmo e-mail', async () => {
    const owner = await register('dono@exemplo.com');
    const ctx = ctxFor(owner.userId, owner.workspaceId);

    await inviteMember(ctx, owner.workspaceId, { email: 'x@exemplo.com', role: 'EDITOR' });
    await expect(
      inviteMember(ctx, owner.workspaceId, { email: 'x@exemplo.com', role: 'VIEWER' }),
    ).rejects.toThrow(/pendente/i);
  });

  it('não convida quem já é membro', async () => {
    const owner = await register('dono@exemplo.com');
    await expect(
      inviteMember(ctxFor(owner.userId, owner.workspaceId), owner.workspaceId, {
        email: 'dono@exemplo.com',
        role: 'EDITOR',
      }),
    ).rejects.toThrow(/já faz parte/i);
  });

  it('o convite só pode ser aceito uma vez', async () => {
    const owner = await register('dono@exemplo.com');
    const guest = await register('convidado@exemplo.com');

    const invite = await inviteMember(ctxFor(owner.userId, owner.workspaceId), owner.workspaceId, {
      email: 'convidado@exemplo.com',
      role: 'VIEWER',
    });

    await acceptInvitation(ctxFor(guest.userId), invite.token, guest.userId);
    await expect(
      acceptInvitation(ctxFor(guest.userId), invite.token, guest.userId),
    ).rejects.toThrow(/já foi utilizado/i);
  });

  it('convite expirado não é aceito', async () => {
    const owner = await register('dono@exemplo.com');
    const guest = await register('convidado@exemplo.com');

    const invite = await inviteMember(ctxFor(owner.userId, owner.workspaceId), owner.workspaceId, {
      email: 'convidado@exemplo.com',
      role: 'VIEWER',
    });
    await prisma.invitation.update({
      where: { id: invite.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    await expect(
      acceptInvitation(ctxFor(guest.userId), invite.token, guest.userId),
    ).rejects.toThrow(/expirou/i);
  });
});

describe('UC-009 — recuperação de senha não revela cadastro', () => {
  it('não lança nem grava token para e-mail inexistente', async () => {
    await expect(requestPasswordReset(anonCtx, 'ninguem@exemplo.com')).resolves.toBeUndefined();
    expect(await prisma.passwordResetToken.count()).toBe(0);
  });

  it('grava só o hash do token, nunca o token em claro', async () => {
    const { userId } = await register('pessoa@exemplo.com');
    await requestPasswordReset(anonCtx, 'pessoa@exemplo.com');

    const record = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId } });
    expect(record.tokenHash).toMatch(/^[0-9a-f]{64}$/);

    // O token em claro existe apenas no evento, que vira o e-mail
    const event = await prisma.outbox.findFirstOrThrow({
      where: { subject: { contains: 'password_reset_requested' } },
    });
    const payload = event.payload as { data: { token: string } };
    expect(payload.data.token).toBeTruthy();
    expect(payload.data.token).not.toBe(record.tokenHash);
  });

  it('um pedido novo invalida o anterior', async () => {
    const { userId } = await register('pessoa@exemplo.com');
    await requestPasswordReset(anonCtx, 'pessoa@exemplo.com');
    await requestPasswordReset(anonCtx, 'pessoa@exemplo.com');

    const pendentes = await prisma.passwordResetToken.count({
      where: { userId, usedAt: null },
    });
    expect(pendentes).toBe(1);
  });
});

describe('auditoria e outbox andam com a escrita (§9.3)', () => {
  it('criar workspace deixa rastro de auditoria', async () => {
    const owner = await register('dono@exemplo.com');
    const ctx = ctxFor(owner.userId);

    const created = await createWorkspace(ctx, owner.userId, { name: 'Casa', currency: 'BRL' });

    const log = await prisma.auditLog.findFirstOrThrow({
      where: { entity: 'Workspace', entityId: created.id },
    });
    expect(log.action).toBe('CREATE');
    expect(log.userId).toBe(owner.userId);
    expect(log.requestId).toBe(ctx.requestId);
  });

  it('o evento do registro fica na outbox, pendente de publicação', async () => {
    const { userId } = await register('pessoa@exemplo.com');

    const event = await prisma.outbox.findFirstOrThrow({
      where: { subject: { contains: 'user.registered' } },
    });
    expect(event.publishedAt).toBeNull();
    expect(event.subject).toBe(`fina.user.${userId}.user.registered`);
  });
});

describe('UC-059 — a resposta guardada pela chave de idempotência', () => {
  it('guarda e devolve um 204, que não tem corpo', async () => {
    // Um 204 (revogar sessão, apagar anexo) chega aqui com o corpo indefinido.
    // A coluna é Json obrigatória, e `undefined` significa "não informado" para
    // o Prisma: sem tratar, a gravação falha — e a falha derrubava a API.
    const { userId } = await register('sem-corpo@exemplo.com');

    await saveIdempotentResponse(
      prisma,
      userId,
      'chave-204',
      { a: 1 },
      {
        status: 204,
        body: undefined,
      },
    );

    const guardada = await findIdempotentResponse(prisma, userId, 'chave-204', { a: 1 });
    expect(guardada).toEqual({ status: 204, body: undefined });
  });

  it('a repetição devolve a mesma resposta, sem executar de novo', async () => {
    const { userId } = await register('repetiu@exemplo.com');
    const corpo = { name: 'Mercado', amountCents: 5000 };

    await saveIdempotentResponse(prisma, userId, 'chave-201', corpo, {
      status: 201,
      body: { id: 'abc' },
    });
    // A segunda gravação com a mesma chave não sobrescreve a primeira.
    await saveIdempotentResponse(prisma, userId, 'chave-201', corpo, {
      status: 201,
      body: { id: 'DUPLICADO' },
    });

    const guardada = await findIdempotentResponse(prisma, userId, 'chave-201', corpo);
    expect(guardada).toEqual({ status: 201, body: { id: 'abc' } });
  });

  it('a mesma chave com outro conteúdo é conflito', async () => {
    const { userId } = await register('reusou@exemplo.com');

    await saveIdempotentResponse(prisma, userId, 'k', { a: 1 }, { status: 201, body: {} });

    await expect(findIdempotentResponse(prisma, userId, 'k', { a: 2 })).rejects.toThrow(
      /idempotência/i,
    );
  });
});
