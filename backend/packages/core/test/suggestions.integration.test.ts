/**
 * Testes de integração da etapa 11 — as sugestões, contra um Postgres real.
 *
 * O domínio já prova o ALGORITMO (`recurring.test.ts`, `imports.test.ts`). O
 * que só um banco de verdade prova é a LIGAÇÃO, e é onde moram os erros que
 * custariam caro:
 *
 *   · a recorrência que já virou previsto não pode ser sugerida de novo —
 *     aprovar duas vezes criaria dois previstos para a mesma cobrança, e a
 *     previsão passaria a contar a despesa em dobro;
 *   · o "não" precisa sobreviver à releitura, senão a sugestão recusada volta
 *     na próxima visita e a pessoa aprende a ignorar a tela;
 *   · transferência não pode virar sugestão: ela não é despesa (§8.4).
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  categoryTree,
  createAccount,
  createPlannedItem,
  createTransaction,
  createWorkspace,
  dismissSuggestion,
  listSuggestions,
  registerUser,
  restoreSuggestion,
} from '../src';
import { anonCtx, closeDatabase, ctxFor, prisma, resetDatabase } from './setup';

beforeEach(resetDatabase);
afterAll(closeDatabase);

const QUERY = { months: 13, limit: 10 };

/** Datas recentes, porque a janela de análise conta para trás a partir de hoje. */
function mesesAtras(n: number, dia = 12): string {
  const hoje = new Date();
  const data = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - n, dia));
  return data.toISOString().slice(0, 10);
}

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
    initialBalanceDate: mesesAtras(14, 1),
    currency: 'BRL',
    includeInTotal: true,
  });

  const { id: outraContaId } = await createAccount(ctx, {
    name: 'Poupança',
    type: 'SAVINGS',
    initialBalanceCents: 0,
    initialBalanceDate: mesesAtras(14, 1),
    currency: 'BRL',
    includeInTotal: true,
  });

  const tree = await categoryTree(prisma, workspaceId);
  const categoria = tree.expense.find((c) => !c.isSystem)!;

  return { userId, workspaceId, ctx, accountId, outraContaId, categoria };
}

type Scenario = Awaited<ReturnType<typeof scenario>>;

/** Seis cobranças mensais iguais — o caso clássico de assinatura. */
async function assinatura(s: Scenario, descricao = 'NETFLIX.COM', amountCents = 3_990) {
  for (let i = 6; i >= 1; i -= 1) {
    await createTransaction(s.ctx, {
      type: 'EXPENSE',
      date: mesesAtras(i),
      amountCents,
      description: `${descricao} ${1000 + i}`,
      accountId: s.accountId,
      categoryId: s.categoria.id,
      tagIds: [],
      status: 'CLEARED',
    });
  }
}

describe('UC-140 — recorrência que o histórico mostra', () => {
  it('seis cobranças mensais viram sugestão, com conta e categoria preenchidas', async () => {
    const s = await scenario();
    await assinatura(s);

    const { recurring } = await listSuggestions(prisma, s.workspaceId, QUERY);

    expect(recurring).toHaveLength(1);
    expect(recurring[0]!.cadence).toBe('MONTHLY');
    expect(recurring[0]!.amountCents).toBe(3_990);
    expect(recurring[0]!.accountId).toBe(s.accountId);
    expect(recurring[0]!.accountName).toBe('Conta corrente');
    expect(recurring[0]!.categoryId).toBe(s.categoria.id);
    expect(recurring[0]!.categoryName).toBe(s.categoria.name);
  });

  /**
   * O teste que sustenta a feature inteira.
   *
   * Sem isto, a sugestão aprovada continua na lista e aprovar de novo cria um
   * segundo previsto para a mesma cobrança — a despesa passa a contar duas
   * vezes na previsão, e o erro aparece como uma sobra menor que ninguém
   * consegue explicar.
   */
  it('depois de virar previsto, a recorrência NÃO é sugerida de novo', async () => {
    const s = await scenario();
    await assinatura(s);

    const antes = await listSuggestions(prisma, s.workspaceId, QUERY);
    expect(antes.recurring).toHaveLength(1);

    await createPlannedItem(s.ctx, {
      name: antes.recurring[0]!.label,
      type: 'EXPENSE',
      accountId: s.accountId,
      categoryId: s.categoria.id,
      frequency: 'MONTHLY',
      interval: 1,
      dayOfMonth: 12,
      dayOfWeek: null,
      startDate: antes.recurring[0]!.nextExpectedDate,
      endDate: null,
      amountMode: 'FIXED',
      amountCents: 3_990,
      estimateFromLastN: null,
      estimateMode: 'MEDIAN',
      certainty: 'CONFIRMED',
      autoConfirm: false,
    });

    const depois = await listSuggestions(prisma, s.workspaceId, QUERY);
    expect(depois.recurring).toHaveLength(0);
  });

  it('transferência entre contas próprias nunca vira sugestão', async () => {
    const s = await scenario();

    for (let i = 6; i >= 1; i -= 1) {
      await createTransaction(s.ctx, {
        type: 'TRANSFER',
        date: mesesAtras(i),
        amountCents: 50_000,
        description: 'GUARDAR NA POUPANCA',
        accountId: s.accountId,
        toAccountId: s.outraContaId,
        tagIds: [],
        status: 'CLEARED',
      });
    }

    const { recurring } = await listSuggestions(prisma, s.workspaceId, QUERY);
    expect(recurring).toHaveLength(0);
  });

  it('sem histórico nenhum, a resposta diz que não analisou nada', async () => {
    const s = await scenario();

    const resposta = await listSuggestions(prisma, s.workspaceId, QUERY);

    expect(resposta.analyzedCount).toBe(0);
    expect(resposta.recurring).toEqual([]);
    expect(resposta.rules).toEqual([]);
    expect(resposta.stalePlanned).toEqual([]);
  });
});

describe('UC-140 — o "não" é lembrado', () => {
  it('sugestão recusada não volta na releitura', async () => {
    const s = await scenario();
    await assinatura(s);

    const antes = await listSuggestions(prisma, s.workspaceId, QUERY);
    await dismissSuggestion(s.ctx, { kind: 'RECURRING', subject: antes.recurring[0]!.key });

    const depois = await listSuggestions(prisma, s.workspaceId, QUERY);
    expect(depois.recurring).toHaveLength(0);
  });

  it('recusar duas vezes não é erro: o estado final é o mesmo', async () => {
    const s = await scenario();
    await assinatura(s);
    const { recurring } = await listSuggestions(prisma, s.workspaceId, QUERY);

    await dismissSuggestion(s.ctx, { kind: 'RECURRING', subject: recurring[0]!.key });
    await expect(
      dismissSuggestion(s.ctx, { kind: 'RECURRING', subject: recurring[0]!.key }),
    ).resolves.toBeUndefined();
  });

  it('desfazer a recusa traz a sugestão de volta', async () => {
    const s = await scenario();
    await assinatura(s);
    const { recurring } = await listSuggestions(prisma, s.workspaceId, QUERY);
    const key = recurring[0]!.key;

    await dismissSuggestion(s.ctx, { kind: 'RECURRING', subject: key });
    await restoreSuggestion(s.ctx, { kind: 'RECURRING', subject: key });

    const depois = await listSuggestions(prisma, s.workspaceId, QUERY);
    expect(depois.recurring.map((r) => r.key)).toContain(key);
  });

  it('a recusa fica registrada na auditoria', async () => {
    const s = await scenario();
    await assinatura(s);
    const { recurring } = await listSuggestions(prisma, s.workspaceId, QUERY);

    await dismissSuggestion(s.ctx, { kind: 'RECURRING', subject: recurring[0]!.key });

    const log = await prisma.auditLog.findFirst({
      where: { workspaceId: s.workspaceId, entity: 'SuggestionDismissal' },
    });
    expect(log).not.toBeNull();
    expect(log!.userId).toBe(s.userId);
  });

  /** O isolamento do §7.1 vale também para o que foi recusado. */
  it('a recusa de um espaço não esconde a sugestão de outro', async () => {
    const s = await scenario();
    await assinatura(s);
    const { recurring } = await listSuggestions(prisma, s.workspaceId, QUERY);

    const { id: outroId } = await createWorkspace(ctxFor(s.userId), s.userId, {
      name: 'Outro espaço',
      currency: 'BRL',
    });
    await dismissSuggestion(ctxFor(s.userId, outroId), {
      kind: 'RECURRING',
      subject: recurring[0]!.key,
    });

    const depois = await listSuggestions(prisma, s.workspaceId, QUERY);
    expect(depois.recurring).toHaveLength(1);
  });
});

describe('UC-140 — regras que o histórico ensina', () => {
  it('descrições categorizadas à mão viram sugestão de regra, com exemplos', async () => {
    const s = await scenario();

    for (const sufixo of ['4471', '8830', '1209', '5566']) {
      await createTransaction(s.ctx, {
        type: 'EXPENSE',
        date: mesesAtras(1, Number(sufixo.slice(0, 1)) + 1),
        amountCents: 2_500,
        description: `UBER TRIP ${sufixo}`,
        accountId: s.accountId,
        categoryId: s.categoria.id,
        tagIds: [],
        status: 'CLEARED',
      });
    }

    const { rules } = await listSuggestions(prisma, s.workspaceId, QUERY);

    /**
     * O padrão proposto é `uber trip`, e NÃO `uber`.
     *
     * As quatro descrições geram três candidatos — `uber`, `trip` e
     * `uber trip` — que casam exatamente as mesmas quatro linhas. Empatados
     * nos acertos, o desempate escolhe o mais específico, porque acertos
     * medem o PASSADO e a regra vai rodar sobre extratos que ainda não
     * existem: `uber` sozinho pegaria uma futura "UBER EATS", e `trip`
     * pegaria qualquer coisa com "trip" no nome.
     *
     * Se um dia aparecer uma linha "UBER" sem "TRIP", `uber` passa a ter mais
     * acertos e vence — que é o comportamento certo, porque aí ele deixa de
     * ser só mais genérico e passa a cobrir mais.
     */
    const uber = rules.find((r) => r.pattern === 'uber trip');
    expect(uber).toBeDefined();
    expect(uber!.categoryId).toBe(s.categoria.id);
    expect(uber!.categoryName).toBe(s.categoria.name);
    expect(uber!.hits).toBe(4);
    expect(uber!.dominance).toBe(100);

    // Uma regra só para essas linhas: `uber` e `trip` não acrescentariam nada.
    expect(rules.filter((r) => r.pattern.includes('uber') || r.pattern === 'trip')).toHaveLength(1);

    // Os exemplos são o que permite conferir a regra antes de aprová-la.
    expect(uber!.examples.length).toBeGreaterThan(0);
    expect(uber!.examples[0]).toContain('UBER');
  });
});
