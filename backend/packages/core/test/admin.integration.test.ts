/**
 * Etapa 10: anexos, administração e limpeza.
 *
 * O teste que dá nome à etapa é o do UC-128: **o admin não tem nenhuma rota
 * que devolva dado financeiro de um workspace do qual ele não é membro.** Ele
 * é escrito como uma varredura sobre o resultado, e não como uma inspeção de
 * rotas, porque é o RESULTADO que vaza — uma rota nova que devolvesse saldo
 * passaria por qualquer checagem feita sobre a lista de endpoints.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  categoryTree,
  createAccount,
  createAttachment,
  createTransaction,
  createWorkspace,
  deleteAttachment,
  extensionFor,
  issueResetLink,
  listAttachments,
  listUsers,
  processOnce,
  purgeExpiredSessions,
  readAppSettings,
  recordJobRun,
  registerUser,
  resolveStorageRoot,
  setAllowRegistration,
  setUserActive,
  systemHealth,
} from '../src';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

beforeEach(resetDatabase);
afterAll(closeDatabase);

async function admin() {
  const { userId } = await registerUser(
    anonCtx,
    { name: 'Dona do sistema', email: 'dona@exemplo.com', password: 'senha-de-teste-123' },
    { allowRegistration: true },
  );
  return userId;
}

async function outraPessoaComDinheiro() {
  const { userId } = await registerUser(
    anonCtx,
    { name: 'Outra pessoa', email: 'outra@exemplo.com', password: 'senha-de-teste-123' },
    { allowRegistration: true },
  );

  const { id: workspaceId } = await createWorkspace(ctxFor(userId), userId, {
    name: 'Espaço alheio',
    currency: 'BRL',
  });
  const ctx = ctxFor(userId, workspaceId);

  const { id: accountId } = await createAccount(ctx, {
    name: 'Conta secreta',
    type: 'CHECKING',
    initialBalanceCents: 9_999_900,
    initialBalanceDate: '2026-01-01',
    currency: 'BRL',
    includeInTotal: true,
  });

  const tree = await categoryTree(prisma, workspaceId);
  await createTransaction(ctx, {
    type: 'EXPENSE',
    date: '2026-03-10',
    amountCents: 123_456,
    description: 'Compra secreta',
    accountId,
    categoryId: tree.expense.find((c) => !c.isSystem)!.id,
    tagIds: [],
    status: 'CLEARED',
  });

  return { userId, workspaceId, accountId, ctx };
}

// ------------------------------------------------------------------- UC-128

describe('UC-128 — o admin não vê dinheiro de ninguém', () => {
  it('a listagem de usuários não carrega NENHUM dado financeiro', async () => {
    const adminId = await admin();
    await outraPessoaComDinheiro();

    const { users } = await listUsers(prisma);
    const serializado = JSON.stringify(users);

    // Os números e nomes que existem no espaço alheio, um a um.
    expect(serializado).not.toContain('9999900');
    expect(serializado).not.toContain('123456');
    expect(serializado).not.toContain('Conta secreta');
    expect(serializado).not.toContain('Compra secreta');
    expect(serializado).not.toContain('Espaço alheio');

    // E nenhuma chave com cara de dinheiro, para pegar o campo que alguém
    // acrescentar amanhã sem pensar nisso.
    for (const user of users) {
      for (const key of Object.keys(user)) {
        expect(key.toLowerCase()).not.toContain('cents');
        expect(key.toLowerCase()).not.toContain('balance');
      }
    }

    expect(users.map((u) => u.id)).toContain(adminId);
  });

  it('traz a CONTAGEM de espaços, nunca quais são', async () => {
    await admin();
    await outraPessoaComDinheiro();

    const { users } = await listUsers(prisma);
    const outra = users.find((u) => u.email === 'outra@exemplo.com')!;

    // Dois: o pessoal, criado junto com a conta (UC-001), e o "Espaço alheio".
    expect(outra.workspaceCount).toBe(2);
    expect(JSON.stringify(outra)).not.toContain('Espaço alheio');
    expect(JSON.stringify(outra)).not.toContain('Pessoal');
  });

  it('o painel de saúde traz totais do sistema, não valores', async () => {
    await admin();
    await outraPessoaComDinheiro();

    const health = await systemHealth(prisma, {
      natsConnected: true,
      streamMessages: 10,
      dlqMessages: 0,
    });

    expect(health.counts.transactions).toBe(1);
    expect(JSON.stringify(health)).not.toContain('123456');
  });
});

// ------------------------------------------------------------------- UC-129

describe('UC-129 — desativar', () => {
  it('revoga as sessões abertas na mesma operação', async () => {
    const adminId = await admin();
    const outra = await outraPessoaComDinheiro();

    await prisma.session.create({
      data: {
        id: '01a0e000-0000-7000-8000-000000000001',
        userId: outra.userId,
        tokenHash: 'hash-de-teste',
        familyId: 'familia',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    const result = await setUserActive(ctxFor(adminId), outra.userId, false);

    expect(result.revokedSessions).toBe(1);
    const user = await prisma.user.findUnique({ where: { id: outra.userId } });
    expect(user!.isActive).toBe(false);

    // Os dados PERMANECEM: desativar não é apagar.
    expect(await prisma.transaction.count({ where: { deletedAt: null } })).toBe(1);
  });

  it('o administrador não pode desativar a si mesmo', async () => {
    const adminId = await admin();

    await expect(setUserActive(ctxFor(adminId), adminId, false)).rejects.toMatchObject({
      code: 'CANNOT_DEACTIVATE_SELF',
    });
  });

  it('o último administrador ativo não pode ser desativado', async () => {
    const adminId = await admin();
    const outra = await outraPessoaComDinheiro();
    await prisma.user.update({ where: { id: outra.userId }, data: { role: 'ADMIN' } });

    // Com dois admins, dá.
    await setUserActive(ctxFor(adminId), outra.userId, false);

    // Com um só, não.
    await prisma.user.update({ where: { id: outra.userId }, data: { isActive: true } });
    await setUserActive(ctxFor(outra.userId), adminId, false);
    await expect(setUserActive(ctxFor(adminId), outra.userId, false)).rejects.toMatchObject({
      code: 'LAST_ADMIN',
    });
  });
});

// ------------------------------------------------------------------- UC-130

describe('UC-130 — abrir e fechar o cadastro', () => {
  it('o valor gravado vence o do .env e sobrevive à leitura seguinte', async () => {
    const adminId = await admin();

    // Sem nada gravado, vale o `.env`.
    expect((await readAppSettings(prisma, true)).allowRegistration).toBe(true);

    await setAllowRegistration(ctxFor(adminId), false);

    const stored = await readAppSettings(prisma, true);
    expect(stored.allowRegistration).toBe(false);
    expect(stored.updatedAt).not.toBeNull();
  });

  it('a mudança fica na auditoria', async () => {
    const adminId = await admin();
    await setAllowRegistration(ctxFor(adminId), false);

    const entries = await prisma.auditLog.findMany({ where: { entity: 'AppSetting' } });
    expect(entries).toHaveLength(1);
  });
});

// ------------------------------------------------------------------- UC-131

describe('UC-131 — link de reset manual', () => {
  it('gera o token e grava só o hash', async () => {
    const adminId = await admin();
    const outra = await outraPessoaComDinheiro();

    const { token, email } = await issueResetLink(ctxFor(adminId), outra.userId);

    expect(token.length).toBeGreaterThan(20);
    expect(email).toBe('outra@exemplo.com');

    const rows = await prisma.passwordResetToken.findMany({ where: { userId: outra.userId } });
    const vivos = rows.filter((r) => r.usedAt === null);
    expect(vivos).toHaveLength(1);
    expect(vivos[0]!.tokenHash).not.toBe(token);
  });

  it('um link novo invalida o anterior', async () => {
    const adminId = await admin();
    const outra = await outraPessoaComDinheiro();

    await issueResetLink(ctxFor(adminId), outra.userId);
    await issueResetLink(ctxFor(adminId), outra.userId);

    const vivos = await prisma.passwordResetToken.count({
      where: { userId: outra.userId, usedAt: null },
    });
    expect(vivos).toBe(1);
  });

  it('conta desativada não recebe link', async () => {
    const adminId = await admin();
    const outra = await outraPessoaComDinheiro();
    await setUserActive(ctxFor(adminId), outra.userId, false);

    await expect(issueResetLink(ctxFor(adminId), outra.userId)).rejects.toMatchObject({
      code: 'USER_INACTIVE',
    });
  });
});

// ------------------------------------------------------------------- UC-132

describe('UC-132 — saúde do sistema', () => {
  it('registra a execução de um cron e conta as falhas seguidas', async () => {
    await admin();
    const startedAt = new Date();

    await recordJobRun(prisma, 'cleanup', { ok: true, startedAt, detail: 'nada a limpar' });
    let health = await systemHealth(prisma, {
      natsConnected: true,
      streamMessages: 0,
      dlqMessages: 0,
    });
    expect(health.jobs[0]).toMatchObject({ name: 'cleanup', ok: true, failures: 0 });

    await recordJobRun(prisma, 'cleanup', { ok: false, startedAt, detail: 'banco fora' });
    await recordJobRun(prisma, 'cleanup', { ok: false, startedAt, detail: 'banco fora' });
    health = await systemHealth(prisma, {
      natsConnected: true,
      streamMessages: 0,
      dlqMessages: 0,
    });
    expect(health.jobs[0]!.failures).toBe(2);

    // Um sucesso zera o contador: falha isolada é ruído, sequência é problema.
    await recordJobRun(prisma, 'cleanup', { ok: true, startedAt });
    health = await systemHealth(prisma, {
      natsConnected: true,
      streamMessages: 0,
      dlqMessages: 0,
    });
    expect(health.jobs[0]!.failures).toBe(0);
  });

  it('NATS sem resposta aparece como desconhecido, não como zero', async () => {
    await admin();
    const health = await systemHealth(prisma, {
      natsConnected: false,
      streamMessages: null,
      dlqMessages: null,
    });

    expect(health.natsConnected).toBe(false);
    expect(health.streamMessages).toBeNull();
  });

  it('conta o outbox pendente e separa o que está parado há mais de dez minutos', async () => {
    await admin();
    await outraPessoaComDinheiro();

    const antigo = new Date(Date.now() - 30 * 60 * 1000);
    await prisma.outbox.updateMany({ data: { createdAt: antigo } });

    const health = await systemHealth(prisma, {
      natsConnected: true,
      streamMessages: 0,
      dlqMessages: 0,
    });

    expect(health.pendingOutbox).toBeGreaterThan(0);
    expect(health.stuckOutbox).toBe(health.pendingOutbox);
  });
});

// --------------------------------------------------------- UC-056 e UC-057

describe('UC-056 e UC-057 — comprovantes', () => {
  async function comLancamento() {
    const { userId } = await registerUser(
      anonCtx,
      { name: 'Dona', email: 'dona@exemplo.com', password: 'senha-de-teste-123' },
      { allowRegistration: true },
    );
    const { id: workspaceId } = await createWorkspace(ctxFor(userId), userId, {
      name: 'Casa',
      currency: 'BRL',
    });
    const ctx = ctxFor(userId, workspaceId);

    const { id: accountId } = await createAccount(ctx, {
      name: 'Conta',
      type: 'CHECKING',
      initialBalanceCents: 100_000,
      initialBalanceDate: '2026-01-01',
      currency: 'BRL',
      includeInTotal: true,
    });
    const tree = await categoryTree(prisma, workspaceId);
    const transaction = await createTransaction(ctx, {
      type: 'EXPENSE',
      date: '2026-03-10',
      amountCents: 5_000,
      description: 'Mercado',
      accountId,
      categoryId: tree.expense.find((c) => !c.isSystem)!.id,
      tagIds: [],
      status: 'CLEARED',
    });

    return { userId, workspaceId, ctx, transaction };
  }

  it('anexa e lista', async () => {
    const s = await comLancamento();

    const attachment = await createAttachment(s.ctx, {
      transactionId: s.transaction.id,
      fileName: 'cupom.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 12_345,
      storagePath: 'attachments/abc.jpg',
    });

    expect(attachment.fileName).toBe('cupom.jpg');

    const list = await listAttachments(prisma, s.workspaceId, s.transaction.id);
    expect(list).toHaveLength(1);
  });

  it('o tipo é decidido pela whitelist, não pela extensão do nome', async () => {
    expect(extensionFor('image/jpeg')).toBe('jpg');
    expect(extensionFor('application/pdf')).toBe('pdf');
    // Renomear `.exe` para `.pdf` muda a extensão e não muda o conteúdo.
    expect(() => extensionFor('application/x-msdownload')).toThrow(/imagem/i);
    expect(() => extensionFor('application/zip')).toThrow();
  });

  it('anexo de OUTRO workspace não é encontrado — nem para ler, nem para apagar', async () => {
    const s = await comLancamento();
    const attachment = await createAttachment(s.ctx, {
      transactionId: s.transaction.id,
      fileName: 'cupom.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 1,
      storagePath: 'attachments/abc.jpg',
    });

    const outra = await outraPessoaComDinheiro();

    await expect(deleteAttachment(outra.ctx, attachment.id)).rejects.toThrow();
    const listaAlheia = await listAttachments(prisma, outra.workspaceId, s.transaction.id);
    expect(listaAlheia).toHaveLength(0);
  });

  it('apagar devolve o caminho, para o chamador remover o arquivo do disco', async () => {
    const s = await comLancamento();
    const attachment = await createAttachment(s.ctx, {
      transactionId: s.transaction.id,
      fileName: 'cupom.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 1,
      storagePath: 'attachments/abc.jpg',
    });

    const { storagePath } = await deleteAttachment(s.ctx, attachment.id);
    expect(storagePath).toBe('attachments/abc.jpg');
    expect(await prisma.attachment.count()).toBe(0);
  });
});

// ------------------------------------------------------------------- UC-136

describe('UC-136 — limpeza', () => {
  it('apaga sessão expirada e mantém a que ainda vale', async () => {
    const userId = await admin();

    await prisma.session.createMany({
      data: [
        {
          id: '01a0e000-0000-7000-8000-000000000011',
          userId,
          tokenHash: 'velha',
          familyId: 'f',
          expiresAt: new Date(Date.now() - 1000),
        },
        {
          id: '01a0e000-0000-7000-8000-000000000012',
          userId,
          tokenHash: 'viva',
          familyId: 'f',
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      ],
    });

    const removed = await purgeExpiredSessions(prisma);
    expect(removed).toBeGreaterThanOrEqual(1);

    const restantes = await prisma.session.findMany();
    expect(restantes.every((s) => s.expiresAt.getTime() > Date.now())).toBe(true);
  });
});

// ------------------------------------------------------------------- UC-133

describe('UC-133 — reprocessar o que falhou não duplica efeito', () => {
  it('o mesmo eventId processado duas vezes roda o efeito UMA vez', async () => {
    const userId = await admin();
    const ctx = ctxFor(userId);
    const eventId = '01a0e000-0000-7000-8000-0000000000aa';

    let execucoes = 0;
    const efeito = async () => {
      execucoes += 1;
    };

    // É exatamente o que o replay do admin provoca: a mensagem volta ao
    // consumer com o MESMO `eventId`, porque é ele que torna o replay seguro.
    const primeira = await processOnce(ctx, 'worker-teste', eventId, efeito);
    const segunda = await processOnce(ctx, 'worker-teste', eventId, efeito);

    expect(primeira.processed).toBe(true);
    expect(segunda.processed).toBe(false);
    expect(execucoes).toBe(1);
  });

  it('um eventId NOVO roda de novo — é por isso que o replay não pode gerar um', async () => {
    const userId = await admin();
    const ctx = ctxFor(userId);
    let execucoes = 0;

    await processOnce(ctx, 'worker-teste', '01a0e000-0000-7000-8000-0000000000ab', async () => {
      execucoes += 1;
    });
    await processOnce(ctx, 'worker-teste', '01a0e000-0000-7000-8000-0000000000ac', async () => {
      execucoes += 1;
    });

    expect(execucoes).toBe(2);
  });
});

describe('resolveStorageRoot', () => {
  it('ancora um caminho relativo na raiz do monorepo, e não no CWD', async () => {
    const resolved = resolveStorageRoot('./data/uploads');

    // O teste roda em backend/packages/core; sem a âncora, o caminho apontaria
    // para dentro do pacote — que é exatamente o defeito que ele previne.
    expect(resolved.replace(/\\/g, '/')).not.toContain('packages/core/data');
    expect(resolved.replace(/\\/g, '/')).toContain('data/uploads');
  });

  it('caminho absoluto no .env ganha de tudo', () => {
    const absolute = process.platform === 'win32' ? 'C:\\dados\\fina' : '/dados/fina';
    expect(resolveStorageRoot(absolute)).toBe(absolute);
  });
});
