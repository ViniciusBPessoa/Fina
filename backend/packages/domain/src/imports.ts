/**
 * Importação de extrato (§9.6, UC-110 a UC-112). Puro.
 *
 * A decisão que organiza este arquivo: **o hash DETECTA duplicata, não a
 * impede.** Duas compras de R$ 12,00 na mesma padaria no mesmo dia são
 * legítimas e acontecem toda semana. Um `unique` sobre o hash recusaria a
 * segunda para sempre, e a pessoa nunca entenderia por quê — o extrato do
 * banco mostra as duas. Por isso `importHash` tem índice, não unique (§8.4), e
 * o que ele produz é um aviso com a linha desmarcada, que o usuário remarca.
 *
 * O que É unicidade forte é o `externalId` (o `FITID` do OFX): ali o próprio
 * banco garante que aquela linha é uma só, e o índice parcial do Postgres a
 * bloqueia de verdade.
 */

import { createHash } from 'node:crypto';
import { compareDates, type ISODate } from '@fina/utils';
import { descriptionKey } from './transaction-rules';

/**
 * A identidade aproximada de um lançamento importado.
 *
 * A descrição entra NORMALIZADA (`descriptionKey`: sem acento, sem caixa, sem
 * pontuação) porque o mesmo lançamento chega escrito de forma diferente em
 * dois arquivos do mesmo banco — `Mercado São João` num mês, `MERCADO SAO
 * JOAO` no outro. Comparar o texto cru não detectaria nada.
 *
 * Quando existe `externalId`, ele entra no hash e o torna praticamente único:
 * é a única parte que o banco garante.
 */
export function importHash(input: {
  accountId: string;
  date: ISODate;
  amountCents: number;
  description: string;
  externalId?: string | null;
}): string {
  const parts = [
    input.accountId,
    input.date,
    String(input.amountCents),
    descriptionKey(input.description),
    input.externalId ?? '',
  ];

  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);
}

// ------------------------------------------ casar com o que já foi lançado

/** Uma linha do extrato, ou um lançamento do Fina visto pela mesma conta. */
export interface StatementEntry {
  date: ISODate;
  amountCents: number;
  /** Entrou ou saiu DESTA conta. Uma transferência é um dos dois. */
  type: 'INCOME' | 'EXPENSE';
  description: string;
}

/**
 * Quantos dias o banco pode levar para mostrar a compra: a notificação chega na
 * hora, e o extrato às vezes traz o dia da compensação.
 */
export const LAUNCHED_WINDOW_DAYS = 3;

/** As palavras que identificam alguém: sem número e sem as curtas demais. */
function nameWords(description: string): string[] {
  return descriptionKey(description)
    .split(' ')
    .filter((word) => word.length >= 3 && !/\d/.test(word));
}

/**
 * UC-110: quais linhas do extrato já foram lançadas de outro jeito, à mão, por
 * uma notificação colada ou ao confirmar um previsto.
 *
 * O `importHash` não as acha: a pessoa escreve "Ifood" e o banco, "IFOOD
 * *IFOOD". O que não muda é o valor, e por isso ele precisa ser EXATO. A
 * descrição só desempata: exigi-la deixaria passar o "almoço" que o banco chama
 * pelo nome do restaurante.
 *
 * Cada lançamento responde por uma linha só. Duas corridas de mesmo valor e um
 * lançamento são uma repetida e uma nova. Os pares são escolhidos do mais
 * parecido para o menos no arquivo inteiro, e não linha a linha: senão a primeira
 * linha levaria o lançamento que era da segunda.
 *
 * Devolve, por posição em `rows`, o id do lançamento.
 */
export function matchLaunched(
  rows: readonly StatementEntry[],
  launched: ReadonlyArray<StatementEntry & { id: string }>,
): Map<number, string> {
  const keyOf = (entry: StatementEntry) => `${entry.type}:${entry.amountCents}`;
  const byAmount = new Map<string, Array<StatementEntry & { id: string }>>();
  for (const entry of launched) {
    const key = keyOf(entry);
    byAmount.set(key, [...(byAmount.get(key) ?? []), entry]);
  }

  const pairs = rows.flatMap((row, index) => {
    const words = new Set(nameWords(row.description));
    return (byAmount.get(keyOf(row)) ?? []).flatMap((entry) => {
      const days = daysBetween(row.date, entry.date);
      if (days > LAUNCHED_WINDOW_DAYS) return [];
      const alike = nameWords(entry.description).some((word) => words.has(word));
      return [{ index, id: entry.id, alike, days }];
    });
  });
  pairs.sort(
    (a, b) =>
      Number(b.alike) - Number(a.alike) ||
      a.days - b.days ||
      a.index - b.index ||
      a.id.localeCompare(b.id),
  );

  const matched = new Map<number, string>();
  const taken = new Set<string>();
  for (const { index, id } of pairs) {
    if (matched.has(index) || taken.has(id)) continue;
    matched.set(index, id);
    taken.add(id);
  }
  return matched;
}

// ------------------------------------------------- casar com o previsto

export interface MatchCandidate {
  plannedItemId: string;
  /** A data ORIGINAL da ocorrência — a identidade dela (UC-084). */
  occurrenceDate: ISODate;
  /** Onde ela aparece: difere de `occurrenceDate` quando foi adiada. */
  date: ISODate;
  amountCents: number;
  type: 'INCOME' | 'EXPENSE';
  accountId: string;
}

export interface MatchTarget {
  date: ISODate;
  amountCents: number;
  type: 'INCOME' | 'EXPENSE';
  accountId: string;
}

/** Quantos dias para cada lado a linha pode estar da ocorrência prevista. */
export const MATCH_WINDOW_DAYS = 5;

/** Quanto o valor pode diferir: 5%, com piso de R$ 1,00. */
const TOLERANCE_PERCENT = 5;
const TOLERANCE_FLOOR_CENTS = 100;

/** Dias entre duas datas, sem sinal. */
export function daysBetween(a: ISODate, b: ISODate): number {
  const at = Date.UTC(Number(a.slice(0, 4)), Number(a.slice(5, 7)) - 1, Number(a.slice(8, 10)));
  const bt = Date.UTC(Number(b.slice(0, 4)), Number(b.slice(5, 7)) - 1, Number(b.slice(8, 10)));
  return Math.round(Math.abs(at - bt) / 86_400_000);
}

export function amountTolerance(expectedCents: number): number {
  return Math.max(TOLERANCE_FLOOR_CENTS, Math.round((expectedCents * TOLERANCE_PERCENT) / 100));
}

interface MatchDistance {
  amountDelta: number;
  dateDelta: number;
}

/**
 * A regra, num lugar só: mesma conta, mesmo tipo, data na janela e valor
 * próximo. `null` = não é.
 *
 * É lida nos dois sentidos. A importação tem a linha e procura a ocorrência
 * (UC-112); o previsto atrasado tem a ocorrência e procura o lançamento
 * (UC-143). Com duas cópias, um pagamento que a importação reconheceria poderia
 * não ser reconhecido depois de lançado à mão.
 */
function matchDistance(target: MatchTarget, candidate: MatchCandidate): MatchDistance | null {
  if (candidate.accountId !== target.accountId) return null;
  if (candidate.type !== target.type) return null;

  const dateDelta = daysBetween(candidate.date, target.date);
  if (dateDelta > MATCH_WINDOW_DAYS) return null;

  const amountDelta = Math.abs(candidate.amountCents - target.amountCents);
  if (amountDelta > amountTolerance(candidate.amountCents)) return null;

  return { amountDelta, dateDelta };
}

/**
 * UC-143: os lançamentos que parecem ser esta ocorrência, do mais parecido ao
 * menos.
 *
 * Devolve TODOS os que casam, e não só o melhor: quem pagou duas contas de
 * R$ 120 na mesma semana precisa ver as duas para dizer qual era. A ordem é a
 * de `matchPlannedOccurrence`: valor primeiro, data depois.
 *
 * Ocorrência sem estimativa (valor zero) não casa com nada. Sem valor esperado
 * não existe "valor próximo", e o piso de R$ 1,00 da tolerância sugeriria
 * qualquer lançamento de centavos.
 */
export function likelyTransactions<T extends MatchTarget & { id: string }>(
  occurrence: MatchCandidate,
  transactions: readonly T[],
): T[] {
  if (occurrence.amountCents <= 0) return [];

  return transactions
    .flatMap((transaction) => {
      const distance = matchDistance(transaction, occurrence);
      return distance ? [{ transaction, ...distance }] : [];
    })
    .sort(
      (a, b) =>
        a.amountDelta - b.amountDelta ||
        a.dateDelta - b.dateDelta ||
        a.transaction.id.localeCompare(b.transaction.id),
    )
    .map(({ transaction }) => transaction);
}

/**
 * UC-112: qual ocorrência prevista esta linha do extrato realiza.
 *
 * A tolerância existe porque o previsto é uma estimativa: a conta de luz que
 * se previa em R$ 180 chega R$ 186,43, e exigir o valor exato faria o
 * casamento nunca acontecer justamente nos itens `VARIABLE`, que são os que
 * mais se beneficiam dele.
 *
 * Empate é resolvido pela DIFERENÇA DE VALOR primeiro e pela distância de data
 * depois. Duas ocorrências do mesmo dia com valores diferentes são
 * distinguidas pelo valor, que é o dado mais forte; duas do mesmo valor em
 * dias diferentes, pela data.
 *
 * O resultado é uma SUGESTÃO. Quem decide é o usuário (UC-112): casar errado
 * marcaria como realizada uma ocorrência que não aconteceu, e a previsão
 * passaria a esconder uma conta que ainda vai chegar.
 */
export function matchPlannedOccurrence(
  target: MatchTarget,
  candidates: readonly MatchCandidate[],
): MatchCandidate | null {
  let best: MatchCandidate | null = null;
  let bestAmountDelta = Number.POSITIVE_INFINITY;
  let bestDateDelta = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    const distance = matchDistance(target, candidate);
    if (!distance) continue;
    const { amountDelta, dateDelta } = distance;

    const better =
      amountDelta < bestAmountDelta ||
      (amountDelta === bestAmountDelta && dateDelta < bestDateDelta) ||
      // Último desempate: a ocorrência mais antiga. Determinístico, para que
      // dois processamentos do mesmo arquivo sugiram a mesma coisa.
      (amountDelta === bestAmountDelta &&
        dateDelta === bestDateDelta &&
        best !== null &&
        compareDates(candidate.occurrenceDate, best.occurrenceDate) < 0);

    if (better) {
      best = candidate;
      bestAmountDelta = amountDelta;
      bestDateDelta = dateDelta;
    }
  }

  return best;
}

// ------------------------------------------------------ regras (UC-044)

export interface CategoryRuleSpec {
  id: string;
  pattern: string;
  categoryId: string;
  /** Menor vem primeiro: a regra mais específica ganha da genérica. */
  priority: number;
}

/**
 * UC-044. Qual regra sugere a categoria desta descrição.
 *
 * O padrão casa como SUBSTRING sobre a descrição normalizada, não como regex.
 * Regex daria mais poder a quem sabe escrevê-la e um erro incompreensível a
 * todo mundo mais — e uma regex malformada vinda do banco derrubaria a
 * importação inteira, num lugar onde o usuário não tem como perceber o que
 * aconteceu.
 */
export function ruleFor(
  description: string,
  rules: readonly CategoryRuleSpec[],
): CategoryRuleSpec | null {
  const haystack = descriptionKey(description);
  if (haystack === '') return null;

  const ordered = [...rules].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));

  for (const rule of ordered) {
    const needle = descriptionKey(rule.pattern);
    if (needle !== '' && haystack.includes(needle)) return rule;
  }

  return null;
}

/** UC-045: o que esta regra casaria, antes de salvá-la. */
export function testRule(
  pattern: string,
  descriptions: readonly string[],
): { matched: string[]; total: number } {
  const needle = descriptionKey(pattern);
  if (needle === '') return { matched: [], total: descriptions.length };

  return {
    matched: descriptions.filter((d) => descriptionKey(d).includes(needle)),
    total: descriptions.length,
  };
}

// ------------------------------------------- regras aprendidas (etapa 11)

/** Uma transação já categorizada à mão: o que a pessoa ensinou sem saber. */
export interface CategorizedDescription {
  description: string;
  categoryId: string;
}

export interface RuleSuggestion {
  /** O padrão proposto, já normalizado — é o que vai para `CategoryRule`. */
  pattern: string;
  categoryId: string;
  /** Quantas descrições do histórico este padrão casa. */
  hits: number;
  /** Dessas, quantas a pessoa categorizou NESTA categoria. */
  agreeing: number;
  /** `agreeing ÷ hits` em pontos percentuais. Nunca menor que o limiar. */
  dominance: number;
}

/** Abaixo disto não é padrão, é coincidência. */
const MIN_RULE_HITS = 3;

/**
 * Fração das descrições casadas que precisa concordar com a mesma categoria.
 *
 * Alto de propósito. "mercado" casando 10 linhas das quais 6 são Alimentação e
 * 4 são Casa não é uma regra — é uma palavra ambígua, e virar regra faria 4
 * linhas serem sugeridas erradas todo mês. Com 80% o padrão só é proposto
 * quando a resposta é quase sempre a mesma.
 */
const MIN_DOMINANCE = 80;

/** Palavra curta demais casa qualquer coisa como substring. */
const MIN_TOKEN_LENGTH = 3;

/** Quantas palavras de cada descrição entram como candidatas. */
const MAX_TOKENS_PER_DESCRIPTION = 4;

/**
 * UC-044 revisitado: as regras que o histórico já contém (etapa 11).
 *
 * POR QUE ISTO EXISTE. Hoje a regra é um padrão que a PESSOA tem de pensar —
 * abrir a tela, imaginar que "UBER" é o pedaço estável da descrição, digitar,
 * escolher a categoria. Enquanto isso, cada linha de extrato que ela
 * categoriza à mão é uma aula, e o sistema joga a aula fora. Esta função é o
 * que escuta.
 *
 * O QUE ELA NÃO FAZ, e é a parte importante: ela não cria regra, não
 * categoriza nada e não muda nenhum lançamento. Ela propõe o PADRÃO, e a
 * pessoa aprova. É a mesma linha que o topo deste arquivo já traçava para
 * `ruleFor` — "a regra SUGERE, nunca decide" —, aplicada um nível acima:
 * agora o que se sugere é a própria regra.
 *
 * O casamento usa `descriptionKey` + `includes`, igual ao `ruleFor`. Tem que
 * ser a mesma conta, senão a sugestão promete N linhas e a regra criada pega
 * outro número — e a pessoa perde a confiança na tela com razão.
 */
export function suggestRules(
  categorized: readonly CategorizedDescription[],
  existing: readonly CategoryRuleSpec[],
  options: { exclude?: ReadonlySet<string>; limit?: number } = {},
): RuleSuggestion[] {
  const exclude = options.exclude ?? new Set<string>();
  const existingPatterns = existing
    .map((rule) => descriptionKey(rule.pattern))
    .filter((pattern) => pattern !== '');

  const rows = categorized
    .map((row) => ({ key: descriptionKey(row.description), categoryId: row.categoryId }))
    .filter((row) => row.key !== '');

  /**
   * As linhas que as regras de hoje JÁ resolvem — medido pelo `ruleFor`, que é
   * quem de fato decide na importação, e não por semelhança entre os textos
   * dos padrões.
   *
   * A diferença não é teórica: com a regra "UBER" já criada, as linhas
   * "UBER TRIP 4471" geram a candidata "trip", que não se parece com "uber"
   * em nada e casa exatamente as mesmas linhas. Comparando texto, ela é
   * proposta; comparando efeito, ela é o que é — nada.
   */
  const alreadyCovered = new Set<number>();
  for (let i = 0; i < categorized.length; i += 1) {
    if (ruleFor(categorized[i]!.description, existing)) alreadyCovered.add(i);
  }

  // --- 1. as palavras candidatas, sem número e sem palavra curta
  const candidates = new Set<string>();
  for (const row of rows) {
    const tokens = row.key
      .split(' ')
      .filter((token) => token.length >= MIN_TOKEN_LENGTH && !/\d/.test(token))
      .slice(0, MAX_TOKENS_PER_DESCRIPTION);

    for (const token of tokens) candidates.add(token);
    // Pares vizinhos também: "posto ipiranga" é mais preciso que "posto", e
    // sem o par a sugestão para quem abastece em dois postos seria ambígua e
    // morreria no limiar de dominância.
    for (let i = 1; i < tokens.length; i += 1) candidates.add(`${tokens[i - 1]} ${tokens[i]}`);
  }

  // --- 2. para cada candidata, quem ela casa e em que categoria
  const scored: Array<RuleSuggestion & { matched: ReadonlySet<number> }> = [];

  for (const pattern of candidates) {
    if (exclude.has(pattern)) continue;

    // Padrão que uma regra existente já cobre não é notícia. Vale nos dois
    // sentidos: se já existe "uber", propor "uber trip" é redundante; se já
    // existe "uber trip", propor "uber" mudaria o alcance de uma regra que a
    // pessoa escreveu de propósito — e isso é decisão dela, não da sugestão.
    if (existingPatterns.some((p) => p.includes(pattern) || pattern.includes(p))) continue;

    const matched = new Set<number>();
    const counts = new Map<string, number>();
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i]!;
      if (!row.key.includes(pattern)) continue;
      matched.add(i);
      counts.set(row.categoryId, (counts.get(row.categoryId) ?? 0) + 1);
    }

    if (matched.size < MIN_RULE_HITS) continue;
    if ([...matched].every((index) => alreadyCovered.has(index))) continue;

    let categoryId = '';
    let agreeing = 0;
    for (const [id, count] of counts) {
      if (count > agreeing) {
        categoryId = id;
        agreeing = count;
      }
    }

    const dominance = Math.round((agreeing * 100) / matched.size);
    if (dominance < MIN_DOMINANCE) continue;

    scored.push({ pattern, categoryId, hits: matched.size, agreeing, dominance, matched });
  }

  // --- 3. o mais abrangente primeiro, e nada redundante depois dele
  /**
   * Mais acertos primeiro e, no empate, o padrão MAIS LONGO.
   *
   * O empate é onde mora a decisão. "mercado bom" e "bom" casam as mesmas
   * três linhas de hoje, então pelos acertos são iguais — mas acertos medem
   * o PASSADO, e a regra vai rodar sobre extratos que ainda não existem.
   * "bom" vai casar "CHOCOLATE BOM" no mês que vem; "mercado bom" não. Na
   * dúvida, o padrão que generaliza menos erra menos — e ainda por cima é o
   * que faz sentido para quem for ler a lista de regras depois.
   */
  scored.sort(
    (a, b) =>
      b.hits - a.hits || b.pattern.length - a.pattern.length || a.pattern.localeCompare(b.pattern),
  );

  /**
   * A DEDUPLICAÇÃO OLHA AS LINHAS CASADAS, NÃO O TEXTO DO PADRÃO.
   *
   * Comparar texto — descartar o candidato que contém um padrão já mantido
   * — parece resolver e não resolve: "UBER TRIP 4471" gera "uber" e "trip",
   * que não são substring um do outro e casam exatamente as mesmas linhas. O
   * resultado seriam duas sugestões, duas regras e nenhum ganho — e a
   * segunda delas com um padrão ("trip") que não significa nada para quem
   * lesse a lista de regras depois.
   *
   * O que importa é o EFEITO: se tudo que o candidato pega já está pego por
   * uma regra mantida da mesma categoria, ele não acrescenta nada.
   */
  const kept: Array<RuleSuggestion & { matched: ReadonlySet<number> }> = [];
  for (const suggestion of scored) {
    const covered = kept.some(
      (k) =>
        k.categoryId === suggestion.categoryId &&
        [...suggestion.matched].every((index) => k.matched.has(index)),
    );
    if (!covered) kept.push(suggestion);
  }

  const result = kept.map(({ matched: _matched, ...suggestion }) => suggestion);

  return options.limit === undefined ? result : result.slice(0, options.limit);
}
