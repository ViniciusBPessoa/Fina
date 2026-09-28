/**
 * Testes de integração da etapa 7 — os critérios de aceite, executáveis.
 *
 * O teste que dá nome à etapa é o dos VINTE lançamentos: depois de cruzar 80%,
 * cada compra nova continua acima de 80%, e só um Postgres de verdade prova
 * que a chave `(budgetId, threshold)` transforma vinte avaliações em um aviso.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { financialMonthRange } from '@fina/utils';
import {
  SYSTEM_ACTOR_ID,
  categoryTree,
  copyBudgets,
  createAccount,
  createCategory,
  createTransaction,
  createWorkspace,
  deleteTransaction,
  evaluateBudgetAlerts,
  exportCsv,
  listBudgets,
  periodOf,
  registerUser,
  reportByCategory,
  reportByNature,
  reportSavingsRate,
  reportSummary,
  updateProfile,
  upsertBudgets,
  withTransaction,
} from '../src';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

beforeEach(resetDatabase);
afterAll(closeDatabase);

const MES = '2026-03';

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
  const mae = tree.expense.find((c) => !c.isSystem)!;
  const outraMae = tree.expense.filter((c) => !c.isSystem)[1]!;
  const income = tree.income.find((c) => !c.isSystem)!;

  return { userId, workspaceId, ctx, accountId, mae, outraMae, income };
}

type Scenario = Awaited<ReturnType<typeof scenario>>;

async function gastar(s: Scenario, categoryId: string, amountCents: number, dia = 10) {
  return createTransaction(s.ctx, {
    type: 'EXPENSE',
    date: `${MES}-${String(dia).padStart(2, '0')}`,
    amountCents,
    description: 'Compra',
    accountId: s.accountId,
    categoryId,
    tagIds: [],
    status: 'CLEARED',
  });
}

describe('UC-096 e UC-097 — definir e repetir limites', () => {
  it('grava em lote e lê de volta com o gasto somado', async () => {
    const s = await scenario();
    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 100_000 }],
    });
    await gastar(s, s.mae.id, 30_000);

    const lidos = await listBudgets(prisma, s.workspaceId, s.userId, MES);

    expect(lidos.budgets).toHaveLength(1);
    expect(lidos.budgets[0]!.limitCents).toBe(100_000);
    expect(lidos.budgets[0]!.spentCents).toBe(30_000);
    expect(lidos.budgets[0]!.percent).toBe(30);
    expect(lidos.budgets[0]!.remainingCents).toBe(70_000);
  });

  it('limite ZERO remove o orçamento, não grava um teto de zero', async () => {
    const s = await scenario();
    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 100_000 }],
    });
    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 0 }],
    });

    expect((await listBudgets(prisma, s.workspaceId, s.userId, MES)).budgets).toEqual([]);
  });

  it('copiar do mês anterior PRESERVA o que já existe no destino', async () => {
    const s = await scenario();
    await upsertBudgets(s.ctx, {
      month: '2026-02',
      budgets: [
        { categoryId: s.mae.id, limitCents: 100_000 },
        { categoryId: s.outraMae.id, limitCents: 50_000 },
      ],
    });
    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 999_999 }],
    });

    const result = await copyBudgets(s.ctx, { from: '2026-02', to: MES });
    const destino = await listBudgets(prisma, s.workspaceId, s.userId, MES);

    expect(result).toEqual({ copied: 1, skipped: 1 });
    expect(destino.budgets.find((b) => b.categoryId === s.mae.id)!.limitCents).toBe(999_999);
  });

  it('o mês de um orçamento não vaza para o outro', async () => {
    const s = await scenario();
    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 100_000 }],
    });

    expect((await listBudgets(prisma, s.workspaceId, s.userId, '2026-04')).budgets).toEqual([]);
  });
});

describe('UC-098 — gasto da filha soma na mãe', () => {
  it('um orçamento na mãe cobre a árvore inteira', async () => {
    const s = await scenario();
    const filha = await createCategory(s.ctx, s.workspaceId, {
      name: 'Supermercado do teste',
      type: 'EXPENSE',
      parentId: s.mae.id,
    });

    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 100_000 }],
    });
    await gastar(s, filha.id, 40_000);
    await gastar(s, s.mae.id, 10_000);

    const lidos = await listBudgets(prisma, s.workspaceId, s.userId, MES);

    // 40.000 da filha + 10.000 lançados direto na mãe.
    expect(lidos.budgets[0]!.spentCents).toBe(50_000);
  });

  it('gasto de outra raiz NÃO entra', async () => {
    const s = await scenario();
    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 100_000 }],
    });
    await gastar(s, s.outraMae.id, 80_000);

    expect((await listBudgets(prisma, s.workspaceId, s.userId, MES)).budgets[0]!.spentCents).toBe(
      0,
    );
  });

  it('transferência não conta como gasto', async () => {
    const s = await scenario();
    const { id: poupanca } = await createAccount(s.ctx, {
      name: 'Reserva',
      type: 'SAVINGS',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-01-01',
      currency: 'BRL',
      includeInTotal: true,
    });

    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 100_000 }],
    });
    await createTransaction(s.ctx, {
      type: 'TRANSFER',
      date: `${MES}-10`,
      amountCents: 90_000,
      description: 'Guardar',
      accountId: s.accountId,
      toAccountId: poupanca,
      tagIds: [],
      status: 'CLEARED',
    });

    expect((await listBudgets(prisma, s.workspaceId, s.userId, MES)).budgets[0]!.spentCents).toBe(
      0,
    );
  });
});

describe('UC-099 — um alerta por limiar por mês', () => {
  const avaliar = (s: Scenario) =>
    withTransaction(ctxFor(SYSTEM_ACTOR_ID, s.workspaceId), async (txCtx) =>
      evaluateBudgetAlerts(txCtx, s.workspaceId, s.userId, `${MES}-15`),
    );

  const alertas = (workspaceId: string) =>
    prisma.outbox.count({
      where: { subject: `fina.ws.${workspaceId}.budget.threshold_reached` },
    });

  it('não avisa abaixo de 80%', async () => {
    const s = await scenario();
    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 100_000 }],
    });
    await gastar(s, s.mae.id, 70_000);

    expect((await avaliar(s)).published).toBe(0);
    expect(await alertas(s.workspaceId)).toBe(0);
  });

  it('avisa ao cruzar 80%', async () => {
    const s = await scenario();
    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 100_000 }],
    });
    await gastar(s, s.mae.id, 85_000);

    expect((await avaliar(s)).published).toBe(1);

    const evento = await prisma.outbox.findFirstOrThrow({
      where: { subject: { contains: 'budget.threshold_reached' } },
    });
    expect((evento.payload as { data: { threshold: number } }).data.threshold).toBe(80);
  });

  it('VINTE lançamentos depois dos 80% geram UM aviso, não vinte', async () => {
    const s = await scenario();
    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 1_000_000 }],
    });
    await gastar(s, s.mae.id, 800_000);
    await avaliar(s);

    for (let i = 0; i < 20; i += 1) {
      await gastar(s, s.mae.id, 1_000, 11);
      await avaliar(s);
    }

    // Os 20 lançamentos somam 20.000: 820.000 de 1.000.000 = 82%, ainda no
    // mesmo limiar. Um aviso no total.
    expect(await alertas(s.workspaceId)).toBe(1);
  });

  it('cruzar 100% depois de 80% gera o SEGUNDO aviso', async () => {
    const s = await scenario();
    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 100_000 }],
    });
    await gastar(s, s.mae.id, 85_000);
    await avaliar(s);
    await gastar(s, s.mae.id, 30_000, 11);
    await avaliar(s);

    expect(await alertas(s.workspaceId)).toBe(2);
  });

  it('pular DIRETO para 150% gera UM aviso, o de 100', async () => {
    const s = await scenario();
    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 100_000 }],
    });
    await gastar(s, s.mae.id, 150_000);

    expect((await avaliar(s)).published).toBe(1);

    const evento = await prisma.outbox.findFirstOrThrow({
      where: { subject: { contains: 'budget.threshold_reached' } },
    });
    expect((evento.payload as { data: { threshold: number } }).data.threshold).toBe(100);
  });

  it('e o de 80% NÃO volta depois, quando um estorno derruba para 90%', async () => {
    const s = await scenario();
    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 100_000 }],
    });
    const grande = await gastar(s, s.mae.id, 150_000);
    await avaliar(s);

    await deleteTransaction(s.ctx, grande.id);
    await gastar(s, s.mae.id, 90_000, 12);
    await avaliar(s);

    expect(await alertas(s.workspaceId)).toBe(1);
  });

  it('o aviso da filha aparece no orçamento da MÃE', async () => {
    const s = await scenario();
    const filha = await createCategory(s.ctx, s.workspaceId, {
      name: 'Delivery do teste',
      type: 'EXPENSE',
      parentId: s.mae.id,
    });

    await upsertBudgets(s.ctx, {
      month: MES,
      budgets: [{ categoryId: s.mae.id, limitCents: 100_000 }],
    });
    await gastar(s, filha.id, 90_000);

    expect((await avaliar(s)).published).toBe(1);
  });
});

describe('UC-117 a UC-121 — os relatórios', () => {
  it('o painel reflete um lançamento NOVO imediatamente', async () => {
    const s = await scenario();

    const antes = await reportSummary(prisma, s.workspaceId, s.userId, MES);
    await gastar(s, s.mae.id, 25_000);
    const depois = await reportSummary(prisma, s.workspaceId, s.userId, MES);

    expect(antes.expenseCents).toBe(0);
    expect(depois.expenseCents).toBe(25_000);
  });

  it('todo relatório respeita o monthStartDay do usuário', async () => {
    const s = await scenario();
    await updateProfile(s.ctx, s.userId, { settings: { monthStartDay: 5 } });

    const { from, to } = await periodOf(prisma, s.userId, MES);
    const esperado = financialMonthRange('2026-03-05', 5);

    expect(from).toBe(esperado.start);
    expect(to).toBe(esperado.end);
    expect(from).toBe('2026-03-05');
    expect(to).toBe('2026-04-04');
  });

  it('com monthStartDay=5, gasto do dia 2 cai no mês ANTERIOR', async () => {
    const s = await scenario();
    await updateProfile(s.ctx, s.userId, { settings: { monthStartDay: 5 } });

    await gastar(s, s.mae.id, 40_000, 2);

    const marco = await reportSummary(prisma, s.workspaceId, s.userId, MES);
    const fevereiro = await reportSummary(prisma, s.workspaceId, s.userId, '2026-02');

    expect(marco.expenseCents).toBe(0);
    expect(fevereiro.expenseCents).toBe(40_000);
  });

  it('por categoria devolve as raízes, com a filha somada', async () => {
    const s = await scenario();
    const filha = await createCategory(s.ctx, s.workspaceId, {
      name: 'Filha do teste',
      type: 'EXPENSE',
      parentId: s.mae.id,
    });
    await gastar(s, filha.id, 60_000);
    await gastar(s, s.outraMae.id, 40_000);

    const report = await reportByCategory(prisma, s.workspaceId, s.userId, {
      month: MES,
      type: 'EXPENSE',
    });

    expect(report.totalCents).toBe(100_000);
    expect(report.slices[0]!.categoryId).toBe(s.mae.id);
    expect(report.slices[0]!.percent).toBe(60);
  });

  it('o drill-down abre as FILHAS de uma categoria (UC-118)', async () => {
    const s = await scenario();
    const filha = await createCategory(s.ctx, s.workspaceId, {
      name: 'Filha do teste',
      type: 'EXPENSE',
      parentId: s.mae.id,
    });
    await gastar(s, filha.id, 60_000);

    const report = await reportByCategory(prisma, s.workspaceId, s.userId, {
      month: MES,
      type: 'EXPENSE',
      parentId: s.mae.id,
    });

    expect(report.slices.map((x) => x.categoryId)).toEqual([filha.id]);
  });

  it('por natureza separa essencial do resto', async () => {
    const s = await scenario();
    await gastar(s, s.mae.id, 70_000);

    const report = await reportByNature(prisma, s.workspaceId, s.userId, MES);

    expect(report.totalCents).toBe(70_000);
    expect(report.essential.amountCents + report.nonEssential.amountCents).toBe(70_000);
  });

  it('taxa de poupança: (renda − despesa) ÷ renda', async () => {
    const s = await scenario();
    await createTransaction(s.ctx, {
      type: 'INCOME',
      date: `${MES}-05`,
      amountCents: 500_000,
      description: 'Salário',
      accountId: s.accountId,
      categoryId: s.income.id,
      tagIds: [],
      status: 'CLEARED',
    });
    await gastar(s, s.mae.id, 400_000);

    const report = await reportSavingsRate(prisma, s.workspaceId, s.userId, 12);
    const marco = report.points.find((p) => p.month === MES)!;

    expect(marco.percent).toBe(20);
  });

  it('mês sem renda devolve null, não zero por cento', async () => {
    const s = await scenario();
    await gastar(s, s.mae.id, 10_000);

    const report = await reportSavingsRate(prisma, s.workspaceId, s.userId, 12);
    const marco = report.points.find((p) => p.month === MES)!;

    expect(marco.percent).toBeNull();
  });
});

describe('UC-122 — export CSV', () => {
  it('leva os lançamentos do período com os filtros aplicados', async () => {
    const s = await scenario();
    await gastar(s, s.mae.id, 12_345);
    await gastar(s, s.outraMae.id, 500, 11);

    const tudo = await exportCsv(prisma, s.workspaceId, s.userId, {
      report: 'transactions',
      month: MES,
      months: 6,
    });
    const filtrado = await exportCsv(prisma, s.workspaceId, s.userId, {
      report: 'transactions',
      month: MES,
      months: 6,
      categoryId: s.mae.id,
    });

    expect(tudo.content.split('\r\n').filter(Boolean)).toHaveLength(3); // cabeçalho + 2
    expect(filtrado.content.split('\r\n').filter(Boolean)).toHaveLength(2);
    expect(filtrado.content).toContain('123,45');
  });

  it('começa com BOM, para o Excel não comer os acentos', async () => {
    const s = await scenario();

    const csv = await exportCsv(prisma, s.workspaceId, s.userId, {
      report: 'transactions',
      month: MES,
      months: 6,
    });

    expect(csv.content.charCodeAt(0)).toBe(0xfeff);
    expect(csv.content).toContain('Descrição');
  });

  it('escapa o separador dentro do texto', async () => {
    const s = await scenario();
    await createTransaction(s.ctx, {
      type: 'EXPENSE',
      date: `${MES}-10`,
      amountCents: 1_000,
      description: 'Pão; leite',
      accountId: s.accountId,
      categoryId: s.mae.id,
      tagIds: [],
      status: 'CLEARED',
    });

    const csv = await exportCsv(prisma, s.workspaceId, s.userId, {
      report: 'transactions',
      month: MES,
      months: 6,
    });

    expect(csv.content).toContain('"Pão; leite"');
  });

  it('o nome do arquivo diz o que é', async () => {
    const s = await scenario();

    const csv = await exportCsv(prisma, s.workspaceId, s.userId, {
      report: 'by-category',
      month: MES,
      months: 6,
    });

    expect(csv.filename).toBe(`por-categoria-${MES}.csv`);
  });
});
