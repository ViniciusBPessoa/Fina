/**
 * Sugestões (etapa 11): o que o histórico já sabe e ninguém tinha olhado.
 *
 * Três leituras numa resposta, porque as três respondem à mesma pergunta por
 * ângulos diferentes — "o que falta no meu planejamento?":
 *
 *   recorrência    gasto que se repete e NÃO tem previsto      (falta item)
 *   regra          descrição que você já categorizou à mão     (falta regra)
 *   previsto parado previsto que não se realiza mais            (item sobrando)
 *
 * Tudo calculado na leitura, sem tabela de agregado — a mesma escolha dos
 * relatórios (§8.6). A única coisa GRAVADA aqui é o "não": a recusa, que mora
 * em `SuggestionDismissal` porque uma sugestão sem memória do "não" reaparece
 * a cada visita e ensina a pessoa a ignorar a tela.
 *
 * O QUE ESTE ARQUIVO NÃO FAZ: criar previsto, criar regra ou apagar previsto.
 * Aprovar uma sugestão chama o endpoint que já existe para aquilo, com o
 * formulário preenchido. O motivo está no topo de `suggestions.ts` em
 * @fina/contracts — um atalho que cria por dentro teria validação e auditoria
 * paralelas às do caminho normal, e seria o caminho que fica para trás.
 */

import type {
  DismissSuggestionInput,
  RecurringSuggestionDto,
  RuleSuggestionDto,
  StalePlannedDto,
  SuggestionsQuery,
  SuggestionsResponse,
} from '@fina/contracts';
import {
  descriptionKey,
  detectRecurring,
  findStalePlanned,
  recurrenceKey,
  suggestRules,
  type CategorizedDescription,
  type ExpectedOccurrence,
  type RecurringCandidateInput,
  type StalePlannedInput,
} from '@fina/domain';
import type { PrismaClient } from '@fina/db';
import { addMonths, today, type ISODate } from '@fina/utils';
import { audit } from '../audit';
import { requireWorkspace, type Ctx } from '../ctx';
import { withTransaction } from '../transaction';
import { fromDbDate, toDbDate } from './db-dates';
import { listOccurrences } from './planned-occurrences';

/**
 * Teto de transações lidas por análise.
 *
 * A leitura é por workspace e sem paginação, então ela precisa de um teto —
 * mas o teto é alto de propósito: cortar o histórico cedo some justamente com
 * a cobrança ANUAL, que é a que mais vale descobrir e a que menos aparece.
 */
const MAX_TRANSACTIONS = 5_000;

/** Quantos exemplos reais acompanham uma sugestão de regra. */
const RULE_EXAMPLES = 3;

/** A janela em que se mede se um previsto parou de acontecer. */
const STALE_WINDOW_MONTHS = 6;

async function dismissedSubjects(
  prisma: PrismaClient,
  workspaceId: string,
): Promise<{ recurring: Set<string>; rules: Set<string>; planned: Set<string> }> {
  const rows = await prisma.suggestionDismissal.findMany({
    where: { workspaceId },
    select: { kind: true, subject: true },
  });

  return {
    recurring: new Set(rows.filter((r) => r.kind === 'RECURRING').map((r) => r.subject)),
    rules: new Set(rows.filter((r) => r.kind === 'RULE').map((r) => r.subject)),
    planned: new Set(rows.filter((r) => r.kind === 'STALE_PLANNED').map((r) => r.subject)),
  };
}

/**
 * As chaves de recorrência que JÁ têm previsto.
 *
 * Sem isto, a primeira sugestão que a pessoa aprovasse continuaria aparecendo
 * na lista para sempre — e aprovar de novo criaria um segundo previsto para a
 * mesma cobrança, dobrando a despesa na previsão. É o caso de erro mais
 * provável de toda a feature, e a defesa dele é esta função.
 *
 * O casamento é pela chave do NOME do previsto, calculada pela mesma
 * `recurrenceKey` das transações. Não é perfeito: um previsto chamado
 * "Streaming" não casa com cobranças "NETFLIX.COM". Perfeito seria impossível
 * — o nome é livre —, e o erro que resta é o de sugerir algo que já existe, e
 * não o de criar duplicata silenciosa: a pessoa vê a sugestão, reconhece o que
 * já cadastrou e recusa.
 */
async function keysWithPlannedItem(
  prisma: PrismaClient,
  workspaceId: string,
): Promise<Set<string>> {
  const items = await prisma.plannedItem.findMany({
    where: { workspaceId, deletedAt: null },
    select: { name: true },
  });

  const keys = new Set<string>();
  for (const item of items) {
    const key = recurrenceKey(item.name);
    if (key) keys.add(key);
  }
  return keys;
}

export async function listSuggestions(
  prisma: PrismaClient,
  workspaceId: string,
  query: SuggestionsQuery,
): Promise<SuggestionsResponse> {
  const to = today();
  const from = addMonths(to, -query.months);

  const [transactions, rules, dismissed, covered, accounts, categories] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        // Transferência não é despesa nem receita: é dinheiro trocando de
        // bolso (§8.4). Sugerir previsto a partir dela criaria um gasto que
        // não existe.
        type: { in: ['INCOME', 'EXPENSE'] },
        date: { gte: toDbDate(from), lte: toDbDate(to) },
      },
      orderBy: { date: 'desc' },
      take: MAX_TRANSACTIONS,
      select: {
        date: true,
        amountCents: true,
        type: true,
        description: true,
        categoryId: true,
        accountId: true,
      },
    }),
    prisma.categoryRule.findMany({
      where: { workspaceId },
      select: { id: true, pattern: true, categoryId: true, priority: true },
    }),
    dismissedSubjects(prisma, workspaceId),
    keysWithPlannedItem(prisma, workspaceId),
    prisma.account.findMany({ where: { workspaceId }, select: { id: true, name: true } }),
    prisma.category.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true, name: true },
    }),
  ]);

  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));

  // ----------------------------------------------------------- recorrência
  const candidates: RecurringCandidateInput[] = transactions.map((t) => ({
    date: fromDbDate(t.date),
    amountCents: t.amountCents,
    type: t.type as 'INCOME' | 'EXPENSE',
    description: t.description,
    categoryId: t.categoryId,
    accountId: t.accountId,
  }));

  const recurring: RecurringSuggestionDto[] = detectRecurring(candidates, {
    exclude: new Set([...dismissed.recurring, ...covered]),
    limit: query.limit,
  }).map((suggestion) => ({
    ...suggestion,
    accountName: accountName.get(suggestion.accountId) ?? '',
    categoryName: suggestion.categoryId ? (categoryName.get(suggestion.categoryId) ?? null) : null,
  }));

  // ---------------------------------------------------------------- regras
  //
  // Só as transações que TÊM categoria entram: é a categorização manual que é
  // a aula. Linha sem categoria não ensinou nada ainda.
  const categorized: CategorizedDescription[] = transactions
    .filter((t): t is typeof t & { categoryId: string } => t.categoryId !== null)
    .map((t) => ({ description: t.description, categoryId: t.categoryId }));

  const ruleSuggestions: RuleSuggestionDto[] = suggestRules(categorized, rules, {
    exclude: dismissed.rules,
    limit: query.limit,
  }).map((suggestion) => ({
    ...suggestion,
    categoryName: categoryName.get(suggestion.categoryId) ?? '',
    // Exemplos reais, e não o padrão sozinho: "uber" casando 37 linhas é um
    // número; ver três descrições de verdade é o que permite conferir.
    examples: [
      ...new Set(
        categorized
          .filter((row) => descriptionKey(row.description).includes(suggestion.pattern))
          .map((row) => row.description),
      ),
    ].slice(0, RULE_EXAMPLES),
  }));

  // ------------------------------------------------------- previsto parado
  const stalePlanned = await findStale(prisma, workspaceId, dismissed.planned);

  return {
    recurring,
    rules: ruleSuggestions,
    stalePlanned,
    lookbackMonths: query.months,
    analyzedCount: transactions.length,
  };
}

/**
 * Previstos que venceram em silêncio na janela recente.
 *
 * Reusa `listOccurrences`, que é quem sabe expandir a grade com as exceções —
 * reimplementar aqui daria uma segunda definição de "ocorrência esperada", e
 * duas definições divergem.
 */
async function findStale(
  prisma: PrismaClient,
  workspaceId: string,
  dismissed: ReadonlySet<string>,
): Promise<StalePlannedDto[]> {
  const to = today();
  const from = addMonths(to, -STALE_WINDOW_MONTHS);

  const occurrences = await listOccurrences(prisma, workspaceId, { from, to });

  const byItem = new Map<
    string,
    { name: string; amountCents: number; expected: ExpectedOccurrence[] }
  >();

  for (const occurrence of occurrences.occurrences) {
    const entry = byItem.get(occurrence.plannedItemId) ?? {
      name: occurrence.itemName,
      amountCents: occurrence.amountCents,
      expected: [],
    };

    entry.expected.push({
      date: occurrence.occurrenceDate,
      realized: occurrence.status === 'REALIZED',
      skipped: occurrence.status === 'SKIPPED',
    });

    byItem.set(occurrence.plannedItemId, entry);
  }

  const input: StalePlannedInput[] = [...byItem.entries()]
    .filter(([itemId]) => !dismissed.has(itemId))
    .map(([itemId, entry]) => ({ itemId, name: entry.name, expected: entry.expected }));

  return findStalePlanned(input, to).map((stale) => ({
    plannedItemId: stale.itemId,
    name: stale.name,
    missed: stale.missed,
    lastMissedDate: stale.lastMissedDate,
    lastRealizedDate: stale.lastRealizedDate,
    amountCents: byItem.get(stale.itemId)?.amountCents ?? 0,
  }));
}

/**
 * Grava o "não".
 *
 * `upsert` e não `create`: recusar duas vezes a mesma coisa — dois cliques, ou
 * duas abas abertas — não é erro e não deve responder 409. O resultado
 * desejado é o mesmo nos dois casos, e é isso que define a operação como
 * idempotente.
 *
 * Vai para a auditoria porque é uma decisão da pessoa que muda o que a
 * aplicação mostra dali para frente, e porque "a sugestão sumiu e eu não sei
 * por quê" é uma pergunta que alguém vai fazer.
 */
export async function dismissSuggestion(ctx: Ctx, input: DismissSuggestionInput): Promise<void> {
  const workspaceId = requireWorkspace(ctx);
  const subject = input.kind === 'RULE' ? descriptionKey(input.subject) : input.subject;

  await withTransaction(ctx, async ({ tx }) => {
    await tx.suggestionDismissal.upsert({
      where: { workspaceId_kind_subject: { workspaceId, kind: input.kind, subject } },
      create: { workspaceId, kind: input.kind, subject, dismissedBy: ctx.actorId },
      update: { dismissedAt: new Date(), dismissedBy: ctx.actorId },
    });

    await audit(tx, ctx, 'SuggestionDismissal', `${input.kind}:${subject}`, 'CREATE', null, {
      kind: input.kind,
      subject,
    });
  });
}

/** UC-011 revisitado: desfazer a recusa, para a sugestão voltar a aparecer. */
export async function restoreSuggestion(ctx: Ctx, input: DismissSuggestionInput): Promise<void> {
  const workspaceId = requireWorkspace(ctx);
  const subject = input.kind === 'RULE' ? descriptionKey(input.subject) : input.subject;

  await withTransaction(ctx, async ({ tx }) => {
    const deleted = await tx.suggestionDismissal.deleteMany({
      where: { workspaceId, kind: input.kind, subject },
    });

    // Nada apagado: a sugestão já estava visível. Não é erro — é o mesmo
    // estado final, pelo mesmo raciocínio do upsert acima.
    if (deleted.count === 0) return;

    await audit(
      tx,
      ctx,
      'SuggestionDismissal',
      `${input.kind}:${subject}`,
      'DELETE',
      {
        kind: input.kind,
        subject,
      },
      null,
    );
  });
}

/** Datas que o detector usaria, para a tela poder dizer o que foi olhado. */
export function suggestionWindow(months: number): { from: ISODate; to: ISODate } {
  const to = today();
  return { from: addMonths(to, -months), to };
}
