/**
 * Os critérios de aceite da etapa 9, de ponta a ponta contra um Postgres real.
 *
 * O teste que dá nome à etapa é o do UC-110: duas transações LEGITIMAMENTE
 * idênticas no mesmo dia. Elas produzem o mesmo hash de propósito, a segunda
 * chega desmarcada — e precisa poder ser marcada e importada. É o oposto de um
 * `unique`, e só um banco de verdade prova que não existe um índice escondido
 * impedindo isso.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  categoryTree,
  commitImport,
  createAccount,
  createImportBatch,
  createPlannedItem,
  createRule,
  createTransaction,
  createWorkspace,
  deleteTransaction,
  discardImport,
  getImport,
  listImports,
  processImportBatch,
  registerUser,
  testCategoryRule,
  updateImportRows,
} from '../src';
import { detectBankFormat, previewCsv } from '@fina/parsers';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

beforeEach(resetDatabase);
afterAll(closeDatabase);

const OFX = `OFXHEADER:100
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><BANKID>0341<ACCTID>12345-6</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260310<TRNAMT>-150.00<FITID>F1<MEMO>SUPERMERCADO SAO JOAO</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260305<TRNAMT>4200.00<FITID>F2<MEMO>SALARIO MARCO</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260312<TRNAMT>-89.90<FITID>F3<MEMO>UBER TRIP</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

async function scenario() {
  const { userId } = await registerUser(
    anonCtx,
    { name: 'Dona do espaço', email: 'dona@exemplo.com', password: 'senha-de-teste-123' },
    { allowRegistration: true },
  );

  const { id: workspaceId } = await createWorkspace(ctxFor(userId), userId, {
    name: 'Casa',
    currency: 'BRL',
  });
  const ctx = ctxFor(userId, workspaceId);

  const { id: accountId } = await createAccount(ctx, {
    name: 'Conta corrente',
    type: 'CHECKING',
    initialBalanceCents: 1_000_000,
    initialBalanceDate: '2026-01-01',
    currency: 'BRL',
    includeInTotal: true,
  });

  const tree = await categoryTree(prisma, workspaceId);
  const expenseCategoryId = tree.expense.find((c) => !c.isSystem)!.id;
  const incomeCategoryId = tree.income.find((c) => !c.isSystem)!.id;

  return { userId, workspaceId, ctx, accountId, expenseCategoryId, incomeCategoryId };
}

type Scenario = Awaited<ReturnType<typeof scenario>>;

async function upload(s: Scenario, content = OFX, source: 'OFX' | 'CSV' = 'OFX', mapping?: string) {
  const { importId } = await createImportBatch(s.ctx, {
    accountId: s.accountId,
    source,
    fileName: source === 'OFX' ? 'extrato.ofx' : 'extrato.csv',
    storagePath: 'imports/fake.ofx',
    columnMapping: mapping,
  });

  const result = await processImportBatch(s.ctx, importId, content);
  return { importId, result };
}

// ------------------------------------------------------------------- UC-106

describe('UC-106 — enviar o extrato', () => {
  it('cria o batch em QUEUED e publica o evento, sem parsear nada', async () => {
    const s = await scenario();

    const { importId } = await createImportBatch(s.ctx, {
      accountId: s.accountId,
      source: 'OFX',
      fileName: 'extrato.ofx',
      storagePath: 'imports/fake.ofx',
    });

    const batch = await prisma.importBatch.findUnique({ where: { id: importId } });
    expect(batch!.status).toBe('QUEUED');
    expect(await prisma.importRow.count()).toBe(0);

    const events = await prisma.outbox.findMany({
      where: { subject: { contains: 'import.requested' } },
    });
    expect(events).toHaveLength(1);
  });

  it('CSV sem mapeamento de colunas é recusado no upload', async () => {
    const s = await scenario();

    await expect(
      createImportBatch(s.ctx, {
        accountId: s.accountId,
        source: 'CSV',
        fileName: 'extrato.csv',
        storagePath: 'imports/fake.csv',
      }),
    ).rejects.toMatchObject({ code: 'CSV_MAPPING_REQUIRED' });
  });
});

// ------------------------------------------------------------------- UC-109

describe('UC-109 — a revisão', () => {
  it('cria uma linha por lançamento e NENHUMA transação', async () => {
    const s = await scenario();
    const { importId, result } = await upload(s);

    expect(result.status).toBe('REVIEW');
    expect(result.rowsTotal).toBe(3);
    expect(await prisma.transaction.count()).toBe(0);

    const detail = await getImport(prisma, s.workspaceId, importId);
    expect(detail.rows).toHaveLength(3);
    expect(detail.rows.every((r) => r.selected)).toBe(true);
  });

  it('a regra SUGERE a categoria, sem gravá-la (UC-044)', async () => {
    const s = await scenario();
    await createRule(s.ctx, { pattern: 'uber', categoryId: s.expenseCategoryId, priority: 0 });

    const { importId } = await upload(s);
    const detail = await getImport(prisma, s.workspaceId, importId);

    const uber = detail.rows.find((r) => r.description.includes('UBER'))!;
    expect(uber.suggestedCategoryId).toBe(s.expenseCategoryId);

    const mercado = detail.rows.find((r) => r.description.includes('SUPERMERCADO'))!;
    expect(mercado.suggestedCategoryId).toBeNull();

    // Nada foi gravado: a sugestão vive na linha, não no extrato.
    expect(await prisma.transaction.count()).toBe(0);
  });

  it('o contador de acertos da regra sobe na sugestão', async () => {
    const s = await scenario();
    const { id } = await createRule(s.ctx, {
      pattern: 'uber',
      categoryId: s.expenseCategoryId,
      priority: 0,
    });

    await upload(s);
    const rule = await prisma.categoryRule.findUnique({ where: { id } });
    expect(rule!.hits).toBe(1);
  });
});

// ------------------------------------------------------------------- UC-110

describe('UC-110 — duplicata é aviso, não bloqueio', () => {
  it('duas transações LEGITIMAMENTE idênticas no mesmo dia podem ser importadas', async () => {
    const s = await scenario();

    // Duas idas à mesma padaria no mesmo dia, pelo mesmo valor.
    const csv = `Data;Valor;Descricao
10/03/2026;-12,00;PADARIA DO ZE
10/03/2026;-12,00;PADARIA DO ZE`;

    const mapping = JSON.stringify({ date: 'Data', amount: 'Valor', description: 'Descricao' });
    const { importId, result } = await upload(s, csv, 'CSV', mapping);

    expect(result.rowsTotal).toBe(2);

    const detail = await getImport(prisma, s.workspaceId, importId);
    // Nenhuma das duas é duplicata de nada: não há transação no extrato ainda.
    expect(detail.rows.every((r) => r.duplicateOf === null)).toBe(true);
    expect(detail.rows.every((r) => r.selected)).toBe(true);

    const commit = await commitImport(s.ctx, importId);
    expect(commit.created).toBe(2);
    expect(await prisma.transaction.count({ where: { deletedAt: null } })).toBe(2);
  });

  it('o que JÁ está no extrato vem marcado e DESMARCADO — e pode ser remarcado', async () => {
    const s = await scenario();

    const csv = `Data;Valor;Descricao
10/03/2026;-12,00;PADARIA DO ZE`;
    const mapping = JSON.stringify({ date: 'Data', amount: 'Valor', description: 'Descricao' });

    // Primeira importação: entra.
    const first = await upload(s, csv, 'CSV', mapping);
    await commitImport(s.ctx, first.importId);

    // Segunda, do mesmo arquivo: a linha é sugerida como duplicata.
    const second = await upload(s, csv, 'CSV', mapping);
    const detail = await getImport(prisma, s.workspaceId, second.importId);

    expect(detail.rowsDuplicated).toBe(1);
    expect(detail.rows[0]!.duplicateOf).not.toBeNull();
    expect(detail.rows[0]!.selected).toBe(false);

    // E a decisão é do usuário: marcada de volta, ela entra.
    await updateImportRows(s.ctx, second.importId, {
      rows: [{ id: detail.rows[0]!.id, selected: true }],
    });
    const commit = await commitImport(s.ctx, second.importId);

    expect(commit.created).toBe(1);
    expect(await prisma.transaction.count({ where: { deletedAt: null } })).toBe(2);
  });
});

describe('UC-110 — o que foi lançado à mão não entra de novo', () => {
  const MAPA = JSON.stringify({ date: 'Data', amount: 'Valor', description: 'Descricao' });
  const csv = (...linhas: string[]) => ['Data;Valor;Descricao', ...linhas].join('\n');
  const IFOOD = csv('04/11/2026;-54,90;IFOOD *IFOOD');

  const lancar = (s: Scenario, over: Partial<Parameters<typeof createTransaction>[1]> = {}) =>
    createTransaction(s.ctx, {
      type: 'EXPENSE',
      status: 'CLEARED',
      date: '2026-11-03',
      amountCents: 5_490,
      description: 'Ifood',
      accountId: s.accountId,
      categoryId: s.expenseCategoryId,
      tagIds: [],
      ...over,
    });

  const vivos = () => prisma.transaction.count({ where: { deletedAt: null } });

  it('a linha vem desmarcada, diz qual é, e confirmar não cria outro', async () => {
    const s = await scenario();
    const { id } = await lancar(s);

    const { importId, result } = await upload(s, IFOOD, 'CSV', MAPA);
    expect(result).toMatchObject({ rowsNew: 0, rowsDuplicated: 1 });

    const [linha] = (await getImport(prisma, s.workspaceId, importId)).rows;
    expect(linha).toMatchObject({
      duplicateOf: id,
      duplicate: { description: 'Ifood', date: '2026-11-03' },
      selected: false,
    });

    expect((await commitImport(s.ctx, importId)).created).toBe(0);
    expect(await vivos()).toBe(1);
    const lancamento = await prisma.transaction.findUnique({ where: { id } });
    expect(lancamento!.importHash).not.toBeNull();
    // Ele não nasceu da importação, e continua dizendo isso.
    expect(lancamento!.importBatchId).toBeNull();
  });

  it('reimportar reconhece o lançamento mesmo depois de ele mudar de data', async () => {
    const s = await scenario();
    const { id } = await lancar(s);
    const primeira = await upload(s, IFOOD, 'CSV', MAPA);
    await commitImport(s.ctx, primeira.importId);
    await prisma.transaction.update({
      where: { id },
      data: { date: new Date('2026-10-01'), description: 'Jantar' },
    });

    const segunda = await upload(s, IFOOD, 'CSV', MAPA);
    const [linha] = (await getImport(prisma, s.workspaceId, segunda.importId)).rows;
    expect(linha!.duplicateOf).toBe(id);
  });

  it('um lançamento responde por uma linha: a segunda compra igual é nova', async () => {
    const s = await scenario();
    await lancar(s);

    const { importId, result } = await upload(
      s,
      csv('04/11/2026;-54,90;IFOOD *IFOOD', '04/11/2026;-54,90;IFOOD *IFOOD'),
      'CSV',
      MAPA,
    );
    expect(result).toMatchObject({ rowsNew: 1, rowsDuplicated: 1 });

    await commitImport(s.ctx, importId);
    expect(await vivos()).toBe(2);
  });

  it('marcada de volta, a linha entra: a decisão é da pessoa', async () => {
    const s = await scenario();
    const { id } = await lancar(s);
    const { importId } = await upload(s, IFOOD, 'CSV', MAPA);
    const [linha] = (await getImport(prisma, s.workspaceId, importId)).rows;

    await updateImportRows(s.ctx, importId, { rows: [{ id: linha!.id, selected: true }] });
    expect((await commitImport(s.ctx, importId)).created).toBe(1);
    expect(await vivos()).toBe(2);
    expect((await prisma.transaction.findUnique({ where: { id } }))!.importHash).toBeNull();
  });

  it('outro valor, outra conta ou uma data distante continuam novos', async () => {
    const s = await scenario();
    const { id: carteira } = await createAccount(s.ctx, {
      name: 'Carteira',
      type: 'CASH',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-01-01',
      currency: 'BRL',
      includeInTotal: true,
    });
    await lancar(s, { amountCents: 5_500 });
    await lancar(s, { accountId: carteira });
    await lancar(s, { date: '2026-10-20' });

    const { result } = await upload(s, IFOOD, 'CSV', MAPA);
    expect(result).toMatchObject({ rowsNew: 1, rowsDuplicated: 0 });
  });

  it('a transferência é reconhecida nos extratos das duas contas', async () => {
    const s = await scenario();
    const { id: poupanca } = await createAccount(s.ctx, {
      name: 'Poupança',
      type: 'SAVINGS',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-01-01',
      currency: 'BRL',
      includeInTotal: true,
    });
    const { id } = await lancar(s, {
      type: 'TRANSFER',
      toAccountId: poupanca,
      categoryId: null,
      amountCents: 20_000,
      description: 'Guardar',
    });

    const pontas = [
      { ...s, conteudo: csv('03/11/2026;-200,00;APLICACAO POUPANCA') },
      { ...s, accountId: poupanca, conteudo: csv('03/11/2026;200,00;DEPOSITO') },
    ];
    // Duas voltas: a segunda é a reimportação dos dois arquivos.
    for (const { conteudo, ...conta } of [...pontas, ...pontas]) {
      const { importId } = await upload(conta, conteudo, 'CSV', MAPA);
      const [linha] = (await getImport(prisma, s.workspaceId, importId)).rows;
      expect(linha!.duplicateOf).toBe(id);
      await commitImport(s.ctx, importId);
    }
    expect(await vivos()).toBe(1);
  });
});

// ------------------------------------------------------------------- §8.4

describe('§8.4 — o externalId é a unicidade FORTE', () => {
  it('o mesmo FITID do mesmo banco não entra duas vezes', async () => {
    const s = await scenario();

    const first = await upload(s);
    await commitImport(s.ctx, first.importId);
    expect(await prisma.transaction.count({ where: { deletedAt: null } })).toBe(3);

    // O mesmo arquivo de novo, com todas as linhas MARCADAS à força.
    const second = await upload(s);
    const detail = await getImport(prisma, s.workspaceId, second.importId);
    await updateImportRows(s.ctx, second.importId, {
      rows: detail.rows.map((row) => ({ id: row.id, selected: true })),
    });

    const commit = await commitImport(s.ctx, second.importId);

    // Nem uma entrou: o índice parcial do Postgres barrou as três.
    expect(commit.created).toBe(0);
    expect(commit.skipped).toBe(3);
    expect(await prisma.transaction.count({ where: { deletedAt: null } })).toBe(3);
  });
});

// ------------------------------------------------------------------- UC-111

describe('UC-111 — "isso eu já apaguei"', () => {
  it('linha cujo hash bate com transação APAGADA avisa e NÃO bloqueia', async () => {
    const s = await scenario();

    const csv = `Data;Valor;Descricao
10/03/2026;-12,00;PADARIA DO ZE`;
    const mapping = JSON.stringify({ date: 'Data', amount: 'Valor', description: 'Descricao' });

    const first = await upload(s, csv, 'CSV', mapping);
    await commitImport(s.ctx, first.importId);

    const created = await prisma.transaction.findFirst({ where: { deletedAt: null } });
    await deleteTransaction(s.ctx, created!.id);

    const second = await upload(s, csv, 'CSV', mapping);
    const detail = await getImport(prisma, s.workspaceId, second.importId);

    expect(detail.rows[0]!.wasDeletedBefore).toBe(true);
    expect(detail.rows[0]!.duplicateOf).toBeNull();
    // Continua MARCADA: apagar foi de propósito, reimportar é o que se quer.
    expect(detail.rows[0]!.selected).toBe(true);

    const commit = await commitImport(s.ctx, second.importId);
    expect(commit.created).toBe(1);
  });
});

// ------------------------------------------------------------------- UC-112

describe('UC-112 — casar o extrato com o previsto', () => {
  async function comPrevisto(s: Scenario) {
    return createPlannedItem(s.ctx, {
      name: 'Salário',
      type: 'INCOME',
      accountId: s.accountId,
      categoryId: s.incomeCategoryId,
      frequency: 'MONTHLY',
      interval: 1,
      dayOfMonth: 5,
      startDate: '2026-01-05',
      amountMode: 'FIXED',
      amountCents: 420_000,
      certainty: 'CONFIRMED',
      autoConfirm: false,
    });
  }

  it('a linha compatível é oferecida como confirmação daquela ocorrência', async () => {
    const s = await scenario();
    await comPrevisto(s);

    const { importId } = await upload(s);
    const detail = await getImport(prisma, s.workspaceId, importId);

    const salario = detail.rows.find((r) => r.description.includes('SALARIO'))!;
    expect(salario.suggestedPlannedItemName).toBe('Salário');
    expect(salario.suggestedPlannedDate).toBe('2026-03-05');

    // E as outras linhas não foram casadas com nada.
    expect(detail.rows.filter((r) => r.suggestedPlannedItemId !== null)).toHaveLength(1);
  });

  it('aceitar o casamento CONFIRMA a ocorrência, não cria transação solta', async () => {
    const s = await scenario();
    const item = await comPrevisto(s);

    const { importId } = await upload(s);
    const commit = await commitImport(s.ctx, importId);

    expect(commit.confirmedOccurrences).toBe(1);

    const confirmada = await prisma.transaction.findFirst({
      where: { plannedItemId: item.id },
    });
    expect(confirmada).not.toBeNull();
    expect(confirmada!.plannedDate?.toISOString().slice(0, 10)).toBe('2026-03-05');
    // E ela sabe de onde veio.
    expect(confirmada!.importBatchId).toBe(importId);
  });

  it('recusar o casamento vira uma transação comum (UC-112)', async () => {
    const s = await scenario();
    const item = await comPrevisto(s);

    const { importId } = await upload(s);
    const detail = await getImport(prisma, s.workspaceId, importId);
    const salario = detail.rows.find((r) => r.suggestedPlannedItemId !== null)!;

    await updateImportRows(s.ctx, importId, {
      rows: [{ id: salario.id, plannedItemId: null }],
    });

    const commit = await commitImport(s.ctx, importId);
    expect(commit.confirmedOccurrences).toBe(0);
    expect(await prisma.transaction.count({ where: { plannedItemId: item.id } })).toBe(0);
  });
});

// ------------------------------------------------------------------- UC-113

describe('UC-113 — ajustar antes de confirmar', () => {
  it('desmarcar uma linha faz ela NÃO virar transação', async () => {
    const s = await scenario();
    const { importId } = await upload(s);
    const detail = await getImport(prisma, s.workspaceId, importId);

    await updateImportRows(s.ctx, importId, {
      rows: [{ id: detail.rows[0]!.id, selected: false }],
    });

    const commit = await commitImport(s.ctx, importId);
    expect(commit.created).toBe(2);
  });

  it('a categoria escolhida na revisão é a que fica gravada', async () => {
    const s = await scenario();
    const { importId } = await upload(s);
    const detail = await getImport(prisma, s.workspaceId, importId);
    const despesa = detail.rows.find((r) => r.type === 'EXPENSE')!;

    await updateImportRows(s.ctx, importId, {
      rows: [{ id: despesa.id, categoryId: s.expenseCategoryId, description: 'Mercado do mês' }],
    });
    await commitImport(s.ctx, importId);

    const criada = await prisma.transaction.findFirst({
      where: { description: 'Mercado do mês' },
    });
    expect(criada!.categoryId).toBe(s.expenseCategoryId);
  });

  it('não dá para ajustar uma importação já confirmada', async () => {
    const s = await scenario();
    const { importId } = await upload(s);
    const detail = await getImport(prisma, s.workspaceId, importId);
    await commitImport(s.ctx, importId);

    await expect(
      updateImportRows(s.ctx, importId, { rows: [{ id: detail.rows[0]!.id, selected: false }] }),
    ).rejects.toMatchObject({ code: 'IMPORT_NOT_IN_REVIEW' });
  });
});

// ------------------------------------------------------------------- UC-114

describe('UC-114 — confirmar', () => {
  it('as transações nascem pelo caminho padrão, com auditoria e evento', async () => {
    const s = await scenario();
    const { importId } = await upload(s);
    await commitImport(s.ctx, importId);

    const created = await prisma.transaction.findMany({ where: { deletedAt: null } });
    expect(created).toHaveLength(3);
    expect(created.every((t) => t.importBatchId === importId)).toBe(true);
    expect(created.every((t) => t.importHash !== null)).toBe(true);

    const audits = await prisma.auditLog.count({ where: { entity: 'Transaction' } });
    expect(audits).toBeGreaterThanOrEqual(3);

    const events = await prisma.outbox.count({
      where: { subject: { contains: 'transaction.created' } },
    });
    expect(events).toBeGreaterThanOrEqual(3);
  });

  it('confirmar duas vezes é recusado, não duplica', async () => {
    const s = await scenario();
    const { importId } = await upload(s);
    await commitImport(s.ctx, importId);

    await expect(commitImport(s.ctx, importId)).rejects.toMatchObject({
      code: 'IMPORT_NOT_IN_REVIEW',
    });
    expect(await prisma.transaction.count({ where: { deletedAt: null } })).toBe(3);
  });

  it('o batch fica COMMITTED e cada linha aponta para a transação que criou', async () => {
    const s = await scenario();
    const { importId } = await upload(s);
    await commitImport(s.ctx, importId);

    const batch = await prisma.importBatch.findUnique({ where: { id: importId } });
    expect(batch!.status).toBe('COMMITTED');
    expect(batch!.finishedAt).not.toBeNull();

    const rows = await prisma.importRow.findMany({ where: { importBatchId: importId } });
    expect(rows.every((r) => r.transactionId !== null)).toBe(true);
  });
});

// ------------------------------------------------------------------- UC-115

describe('UC-115 — desistir', () => {
  it('descarta o batch e as linhas', async () => {
    const s = await scenario();
    const { importId } = await upload(s);

    await discardImport(s.ctx, importId);

    expect(await prisma.importBatch.count()).toBe(0);
    expect(await prisma.importRow.count()).toBe(0);
  });

  it('importação já confirmada não é descartável', async () => {
    const s = await scenario();
    const { importId } = await upload(s);
    await commitImport(s.ctx, importId);

    await expect(discardImport(s.ctx, importId)).rejects.toMatchObject({
      code: 'IMPORT_ALREADY_COMMITTED',
    });
  });
});

// ------------------------------------------------------------------- UC-116

describe('UC-116 — arquivo inválido', () => {
  it('vai para FAILED com mensagem clara e NENHUMA transação criada', async () => {
    const s = await scenario();
    const { importId, result } = await upload(s, 'isto aqui não é um extrato de nada');

    expect(result.status).toBe('FAILED');

    const batch = await prisma.importBatch.findUnique({ where: { id: importId } });
    expect(batch!.status).toBe('FAILED');
    expect(batch!.error).toContain('OFX');

    expect(await prisma.importRow.count()).toBe(0);
    expect(await prisma.transaction.count()).toBe(0);

    const events = await prisma.outbox.count({ where: { subject: { contains: 'import.failed' } } });
    expect(events).toBe(1);
  });

  it('reprocessar um batch já concluído não duplica as linhas', async () => {
    const s = await scenario();
    const { importId } = await upload(s);

    // O evento chega de novo: at-least-once é a garantia do barramento.
    await processImportBatch(s.ctx, importId, OFX);

    expect(await prisma.importRow.count()).toBe(3);
  });
});

// ------------------------------------------------------------- UC-044/045

describe('UC-045 — testar a regra antes de salvar', () => {
  it('roda o padrão contra as descrições que EXISTEM', async () => {
    const s = await scenario();
    await createTransaction(s.ctx, {
      type: 'EXPENSE',
      date: '2026-03-01',
      amountCents: 5_000,
      description: 'UBER TRIP 1234',
      accountId: s.accountId,
      categoryId: s.expenseCategoryId,
      tagIds: [],
      status: 'CLEARED',
    });
    await createTransaction(s.ctx, {
      type: 'EXPENSE',
      date: '2026-03-02',
      amountCents: 3_000,
      description: 'PADARIA',
      accountId: s.accountId,
      categoryId: s.expenseCategoryId,
      tagIds: [],
      status: 'CLEARED',
    });

    const result = await testCategoryRule(prisma, s.workspaceId, 'uber');

    expect(result.matched).toEqual(['UBER TRIP 1234']);
    expect(result.total).toBe(2);
  });
});

describe('listagem', () => {
  it('traz as importações do espaço, da mais recente para a mais antiga', async () => {
    const s = await scenario();
    await upload(s);
    await upload(s);

    const { imports } = await listImports(prisma, s.workspaceId, { limit: 20 });
    expect(imports).toHaveLength(2);
    expect(imports[0]!.accountName).toBe('Conta corrente');
  });
});

// ------------------------------------------------------------------ etapa 12

describe('Etapa 12 — fatura do Nubank importada num cartão', () => {
  it('as compras viram despesas DO CARTÃO, cada uma na fatura da sua data', async () => {
    const s = await scenario();
    const { id: cardId } = await createAccount(s.ctx, {
      name: 'Cartão',
      type: 'CREDIT_CARD',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-01-01',
      currency: 'BRL',
      includeInTotal: true,
      creditCard: {
        closingDay: 10,
        dueDay: 17,
        limitCents: 500_000,
        paymentAccountId: s.accountId,
      },
    });

    const csv = [
      'date,title,amount',
      '2026-03-05,Ifood *Ifood,54.90',
      '2026-03-12,Uber* Trip,23.10',
      '2026-03-15,Pagamento recebido,-1520.33',
    ].join('\n');
    const { mapping } = detectBankFormat(previewCsv(csv).headers);

    const { importId } = await createImportBatch(s.ctx, {
      accountId: cardId,
      source: 'CSV',
      fileName: 'nubank.csv',
      storagePath: 'imports/fake.csv',
      columnMapping: JSON.stringify(mapping),
    });
    await processImportBatch(s.ctx, importId, csv);

    const rows = await prisma.importRow.findMany({ where: { importBatchId: importId } });
    // o pagamento da fatura ficou de fora, e nenhuma compra virou receita
    expect(rows.map((r) => r.type)).toEqual(['EXPENSE', 'EXPENSE']);

    await commitImport(s.ctx, importId);

    const created = await prisma.transaction.findMany({
      where: { accountId: cardId, importBatchId: importId },
      include: { invoice: { select: { referenceMonth: true } } },
      orderBy: { date: 'asc' },
    });
    // dia 5 cai na fatura de março (fecha dia 10); dia 12, na de abril
    expect(created.map((t) => t.invoice?.referenceMonth.toISOString().slice(0, 7))).toEqual([
      '2026-03',
      '2026-04',
    ]);
  });
});
