/**
 * Detecção de recorrência (etapa 11). Puro: recebe o histórico realizado,
 * devolve o que parece assinatura.
 *
 * POR QUE ISTO EXISTE. A previsão da Fina é boa na medida em que os
 * `PlannedItem` estão cadastrados — e eles são cadastrados à mão, um por um.
 * Quem esquece de lançar o IPVA tem uma previsão que ignora o IPVA, e não há
 * nada na tela que denuncie a falta: a ausência de um previsto é invisível.
 * Enquanto isso o banco guarda meses de transações com o padrão escrito na
 * cara. Este arquivo é o que olha para elas.
 *
 * É a única parte do sistema que faz a previsão melhorar SEM a pessoa
 * trabalhar mais, e é por isso que ela vale o trabalho de um detector.
 *
 * ---
 *
 * As quatro decisões que organizam o algoritmo:
 *
 *   1. A CHAVE AGRUPA POR NOME, SEM OS NÚMEROS. Extrato de banco escreve
 *      "NETFLIX.COM 4471", "NETFLIX.COM 8830" — mesmo assinante, identificador
 *      diferente a cada mês. Agrupar pela descrição normalizada inteira
 *      separaria cada cobrança num grupo de um, e nenhuma recorrência seria
 *      encontrada. A chave descarta o que é número e guarda as primeiras
 *      palavras.
 *
 *   2. O VALOR NÃO PRECISA SER IGUAL, O RITMO PRECISA. Netflix é sempre
 *      R$ 39,90; conta de luz nunca é duas vezes o mesmo valor. As duas são
 *      recorrentes. O que as duas têm em comum é o INTERVALO, e é ele que
 *      decide se há recorrência; o valor decide se o previsto nasce `FIXED` ou
 *      `VARIABLE`.
 *
 *   3. O "SCORE" É ORDENAÇÃO, NÃO PROBABILIDADE. Ele serve para a sugestão
 *      mais sólida aparecer primeiro. Não é "92% de chance de ser assinatura",
 *      e chamar de confiança levaria a pessoa a confiar num número que não
 *      mediu isso. A tela mostra os FATOS — quantas vezes, de quanto em
 *      quanto tempo, de quanto — e deixa a conclusão para quem lê.
 *
 *   4. TRÊS OCORRÊNCIAS É O MÍNIMO. Com duas, qualquer par de compras no
 *      mesmo dia de meses seguidos viraria "assinatura": dois pontos sempre
 *      definem um intervalo, e um intervalo não é um padrão. A terceira é a
 *      primeira que CONFIRMA o intervalo em vez de criá-lo.
 */

import { addDays, addMonths, compareDates, dayOfWeek, partsOf, type ISODate } from '@fina/utils';
import { descriptionKey } from './transaction-rules';

/** Uma transação realizada, do ponto de vista do detector. */
export interface RecurringCandidateInput {
  date: ISODate;
  amountCents: number;
  type: 'INCOME' | 'EXPENSE';
  description: string;
  categoryId: string | null;
  accountId: string;
}

/** Com que frequência o grupo se repete. Só as três que o `PlannedItem` tem. */
export type RecurringCadence = 'WEEKLY' | 'MONTHLY' | 'YEARLY';

/**
 * Uma mudança de preço numa cobrança recorrente.
 *
 * Este é o achado que ninguém encontra olhando extrato: a assinatura que
 * subiu de R$ 29,90 para R$ 39,90 continua parecendo "a assinatura de sempre"
 * na lista de lançamentos, porque o nome não mudou. Só comparando as últimas
 * cobranças com as anteriores o aumento aparece.
 */
export interface RecurringPriceChange {
  fromCents: number;
  toCents: number;
  /** A primeira cobrança no valor novo. */
  sinceDate: ISODate;
}

export interface RecurringSuggestion {
  /** A chave do grupo. É também o `subject` da recusa (`SuggestionDismissal`). */
  key: string;
  /** A descrição mais recente do grupo, para a pessoa reconhecer. */
  label: string;
  type: 'INCOME' | 'EXPENSE';
  cadence: RecurringCadence;
  /** Dia do mês em `MONTHLY`/`YEARLY`; `null` em `WEEKLY`. */
  dayOfMonth: number | null;
  /** 0 = domingo. Só em `WEEKLY`. */
  dayOfWeek: number | null;
  /** A MEDIANA dos valores — a mesma escolha de `estimateVariable`. */
  amountCents: number;
  minCents: number;
  maxCents: number;
  /**
   * O valor varia além da tolerância: o previsto deve nascer `VARIABLE`, e não
   * `FIXED` com um valor que nunca vai bater.
   */
  variable: boolean;
  occurrences: number;
  firstDate: ISODate;
  lastDate: ISODate;
  /** Quando a próxima cobrança é esperada, pelo ritmo observado. */
  nextExpectedDate: ISODate;
  /** A conta e a categoria predominantes, para preencher o previsto. */
  accountId: string;
  categoryId: string | null;
  priceChange: RecurringPriceChange | null;
  /** Só para ordenar: ver a decisão 3 no topo do arquivo. */
  score: number;
}

/** Abaixo disto o intervalo não foi confirmado, só observado (decisão 4). */
const MIN_OCCURRENCES = 3;

/** Quantas palavras da descrição entram na chave do grupo. */
const KEY_WORDS = 3;

/** Quanto o valor pode variar e ainda ser "o mesmo valor": 5%, piso de R$ 1. */
const AMOUNT_TOLERANCE_PERCENT = 5;
const AMOUNT_TOLERANCE_FLOOR = 100;

/**
 * A janela de cada cadência, em dias.
 *
 * `MONTHLY` vai de 24 a 38, e os dois extremos foram medidos, não escolhidos.
 * Embaixo: a cobrança que caiu no dia 13 de fevereiro e no dia 9 de março
 * está a 24 dias de distância, e continua sendo a mesma cobrança mensal —
 * uma janela começando em 25 recusava esse caso, que é comum. Em cima: 31
 * dias do mês mais uma semana de atraso.
 *
 * Nada entre 9 e 23 dias é mensal, então a janela larga não confunde quinzenal
 * com mensal. `YEARLY` é larga pelo mesmo motivo elevado a doze.
 */
const CADENCES: Array<{ cadence: RecurringCadence; min: number; max: number }> = [
  { cadence: 'WEEKLY', min: 6, max: 8 },
  { cadence: 'MONTHLY', min: 24, max: 38 },
  { cadence: 'YEARLY', min: 330, max: 400 },
];

/** Fração dos intervalos que precisa cair na janela da cadência. */
const REGULARITY_THRESHOLD = 0.7;

const daysBetween = (a: ISODate, b: ISODate): number => {
  const pa = partsOf(a);
  const pb = partsOf(b);
  return Math.round(
    (Date.UTC(pb.year, pb.month - 1, pb.day) - Date.UTC(pa.year, pa.month - 1, pa.day)) /
      86_400_000,
  );
};

function median(values: readonly number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

const toleranceFor = (cents: number): number =>
  Math.max(AMOUNT_TOLERANCE_FLOOR, Math.round((Math.abs(cents) * AMOUNT_TOLERANCE_PERCENT) / 100));

/** O valor mais frequente de uma lista. Empate: o primeiro a aparecer. */
function mode<T>(values: readonly T[]): T | null {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);

  let best: T | null = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

/**
 * A chave do grupo: as primeiras palavras da descrição, sem números.
 *
 * Exportada porque ela é o `subject` gravado em `SuggestionDismissal` — o
 * "não" precisa ser calculado pela MESMA função que calcula a sugestão, senão
 * a recusa não casa com nada e a sugestão volta.
 */
export function recurrenceKey(description: string): string {
  const words = descriptionKey(description)
    .split(' ')
    // Fora o que é número e o que é número com letra colada ("4471", "x8830"):
    // é o identificador da cobrança, e ele muda todo mês de propósito.
    .filter((word) => word.length > 0 && !/\d/.test(word))
    .slice(0, KEY_WORDS);

  return words.join(' ');
}

/**
 * Qual cadência explica estes intervalos, se alguma.
 *
 * Olha a MEDIANA dos intervalos para escolher a candidata, e depois exige que
 * a maioria dos intervalos caiba na janela dela. A mediana escolhe porque um
 * único intervalo esquisito — a cobrança que falhou e foi refeita onze dias
 * depois — não deve decidir a cadência do grupo; e a exigência de maioria é o
 * que impede chamar de mensal uma sequência de compras avulsas cujo intervalo
 * médio por acidente deu trinta dias.
 */
function cadenceOf(intervals: readonly number[]): RecurringCadence | null {
  if (intervals.length === 0) return null;

  const typical = median(intervals);
  const candidate = CADENCES.find((c) => typical >= c.min && typical <= c.max);
  if (!candidate) return null;

  const inside = intervals.filter((d) => d >= candidate.min && d <= candidate.max).length;
  return inside / intervals.length >= REGULARITY_THRESHOLD ? candidate.cadence : null;
}

/**
 * O preço mudou e ficou mudado?
 *
 * A pergunta tem uma armadilha: um único mês diferente não é aumento, é mês
 * diferente. Por isso o valor novo precisa se repetir — as duas últimas
 * cobranças concordam entre si e discordam da mediana das anteriores. Com
 * menos de quatro ocorrências não se afirma nada: não há "anteriores"
 * suficientes para comparar.
 */
function priceChangeOf(ordered: readonly RecurringCandidateInput[]): RecurringPriceChange | null {
  if (ordered.length < 4) return null;

  const recent = ordered.slice(-2);
  const earlier = ordered.slice(0, -2);

  const [a, b] = [recent[0]!.amountCents, recent[1]!.amountCents];
  if (Math.abs(a - b) > toleranceFor(b)) return null;

  const before = median(earlier.map((t) => t.amountCents));
  if (Math.abs(b - before) <= toleranceFor(before)) return null;

  return { fromCents: before, toCents: b, sinceDate: recent[0]!.date };
}

/** O próximo vencimento esperado, pelo ritmo observado. */
function nextAfter(last: ISODate, cadence: RecurringCadence): ISODate {
  switch (cadence) {
    case 'WEEKLY':
      return addDays(last, 7);
    case 'MONTHLY':
      return addMonths(last, 1);
    case 'YEARLY':
      return addMonths(last, 12);
  }
}

/**
 * Nota de ordenação, 0 a 100. NÃO é probabilidade (decisão 3).
 *
 * Três parcelas: quantas vezes se repetiu (até 8 conta), quão regular foi o
 * intervalo, e quão estável foi o valor. A última pesa menos de propósito —
 * conta de luz é recorrente de verdade e tem valor instável por natureza, e um
 * score que a punisse jogaria para o fim da lista exatamente o tipo de gasto
 * que mais vale prever.
 */
function scoreOf(occurrences: number, regularity: number, stability: number): number {
  const repetition = Math.min(occurrences, 8) / 8;
  return Math.round(100 * (0.45 * repetition + 0.4 * regularity + 0.15 * stability));
}

/**
 * O que, no histórico, parece cobrança recorrente.
 *
 * `transactions` pode vir em qualquer ordem. `exclude` são as chaves já
 * recusadas ou já cobertas por um previsto — filtrar aqui dentro, e não
 * depois, mantém o `limit` honesto: pedir 5 sugestões devolve 5 úteis, e não
 * 5 das quais 4 serão descartadas pelo chamador.
 */
export function detectRecurring(
  transactions: readonly RecurringCandidateInput[],
  options: { exclude?: ReadonlySet<string>; limit?: number } = {},
): RecurringSuggestion[] {
  const exclude = options.exclude ?? new Set<string>();

  const groups = new Map<string, RecurringCandidateInput[]>();
  for (const transaction of transactions) {
    const key = recurrenceKey(transaction.description);
    // Descrição que virou chave vazia (só números, ou só pontuação) não tem
    // como ser reconhecida pela pessoa depois — e uma sugestão que ninguém
    // reconhece não pode ser aprovada.
    if (!key || exclude.has(key)) continue;

    const group = groups.get(key);
    if (group) group.push(transaction);
    else groups.set(key, [transaction]);
  }

  const suggestions: RecurringSuggestion[] = [];

  for (const [key, group] of groups) {
    if (group.length < MIN_OCCURRENCES) continue;

    // Receita e despesa com o mesmo nome são grupos diferentes: "pix joão"
    // pago e recebido não é a mesma recorrência.
    for (const type of ['INCOME', 'EXPENSE'] as const) {
      const ofType = group.filter((t) => t.type === type);
      if (ofType.length < MIN_OCCURRENCES) continue;

      const ordered = ofType.slice().sort((a, b) => compareDates(a.date, b.date));

      const intervals: number[] = [];
      for (let i = 1; i < ordered.length; i += 1) {
        intervals.push(daysBetween(ordered[i - 1]!.date, ordered[i]!.date));
      }

      const cadence = cadenceOf(intervals);
      if (!cadence) continue;

      const window = CADENCES.find((c) => c.cadence === cadence)!;
      const regularity =
        intervals.filter((d) => d >= window.min && d <= window.max).length / intervals.length;

      const amounts = ordered.map((t) => t.amountCents);
      const amountCents = median(amounts);
      const minCents = Math.min(...amounts);
      const maxCents = Math.max(...amounts);
      const spread = maxCents - minCents;
      const variable = spread > toleranceFor(amountCents);
      const stability = amountCents > 0 ? Math.max(0, 1 - spread / amountCents) : 0;

      const last = ordered[ordered.length - 1]!;

      suggestions.push({
        key,
        // A descrição MAIS RECENTE, não a primeira: é a que a pessoa acabou de
        // ver no extrato, e o nome de um serviço muda com o tempo.
        label: last.description,
        type,
        cadence,
        dayOfMonth: cadence === 'WEEKLY' ? null : mode(ordered.map((t) => partsOf(t.date).day)),
        dayOfWeek: cadence === 'WEEKLY' ? mode(ordered.map((t) => dayOfWeek(t.date))) : null,
        amountCents,
        minCents,
        maxCents,
        variable,
        occurrences: ordered.length,
        firstDate: ordered[0]!.date,
        lastDate: last.date,
        nextExpectedDate: nextAfter(last.date, cadence),
        accountId: mode(ordered.map((t) => t.accountId)) ?? last.accountId,
        categoryId: mode(ordered.map((t) => t.categoryId)) ?? null,
        priceChange: priceChangeOf(ordered),
        score: scoreOf(ordered.length, regularity, stability),
      });
    }
  }

  suggestions.sort((a, b) => b.score - a.score || b.amountCents - a.amountCents);

  return options.limit === undefined ? suggestions : suggestions.slice(0, options.limit);
}

// ------------------------------------------------------ o previsto que parou

/** Uma ocorrência esperada de um previsto, para julgar se ele ainda existe. */
export interface ExpectedOccurrence {
  date: ISODate;
  realized: boolean;
  /** A pessoa disse "não vai acontecer" — uma resposta, não um silêncio. */
  skipped: boolean;
}

export interface StalePlannedInput {
  itemId: string;
  name: string;
  /** As ocorrências da janela, em qualquer ordem. */
  expected: readonly ExpectedOccurrence[];
}

export interface StalePlanned {
  itemId: string;
  name: string;
  /** Quantas ocorrências venceram sem virar transação e sem serem dispensadas. */
  missed: number;
  /** A última que deveria ter acontecido. */
  lastMissedDate: ISODate;
  /**
   * A última vez que ESTE previsto virou transação. Nunca nulo: um previsto
   * que jamais se realizou não "parou" de acontecer.
   */
  lastRealizedDate: ISODate;
}

/** Quantas ocorrências seguidas precisam passar em branco. */
const STALE_MISSED = 3;

/**
 * Previstos que não se realizam há tempo suficiente para a pergunta valer:
 * "isto ainda existe?".
 *
 * É o espelho de `detectRecurring`, e tão importante quanto: a previsão erra
 * dos dois lados. Um previsto que ficou — a academia que você cancelou, o
 * aluguel da casa de onde você saiu — reserva dinheiro todo mês para uma
 * despesa que não vem, e isso faz a Fina dizer que sobra menos do que sobra.
 * O erro é silencioso porque o número continua plausível.
 *
 * `SKIPPED` NÃO conta como falha. Quem marcou "não vai acontecer" já
 * respondeu a esta pergunta naquele mês; insistir seria perguntar de novo o
 * que a pessoa acabou de responder. Só o SILÊNCIO conta — a ocorrência que
 * venceu e ninguém tocou.
 *
 * E só entra quem JÁ SE REALIZOU ALGUMA VEZ. A primeira versão acusava também
 * o previsto que nunca aconteceu nenhuma vez, e olhar a tela mostrou o
 * problema: ela dizia "pararam de acontecer" e listava itens que nunca
 * começaram — um previsto cadastrado na semana passada, ou um que a pessoa
 * paga mas registra como lançamento solto em vez de confirmar a ocorrência.
 * Nunca ter começado não é ter parado, e acusar os dois casos na mesma frase
 * transforma a seção em ruído justamente para quem acabou de usar o
 * planejamento pela primeira vez.
 *
 * `today` entra por parâmetro, como em todo o domínio: ocorrência que ainda
 * não venceu não é falha, é futuro.
 */
export function findStalePlanned(
  items: readonly StalePlannedInput[],
  today: ISODate,
  minMissed: number = STALE_MISSED,
): StalePlanned[] {
  const stale: StalePlanned[] = [];

  for (const item of items) {
    const due = item.expected
      .filter((o) => compareDates(o.date, today) < 0)
      .sort((a, b) => compareDates(a.date, b.date));

    const realized = due.filter((o) => o.realized);
    const lastRealizedDate = realized[realized.length - 1]?.date ?? null;

    // Conta de trás para frente e PARA na primeira ocorrência que foi
    // realizada ou dispensada: o que interessa é a sequência recente de
    // silêncio, não o total histórico. Um previsto que falhou três vezes no
    // ano passado e vem sendo pago desde então está vivo.
    let missed = 0;
    let lastMissedDate: ISODate | null = null;
    for (let i = due.length - 1; i >= 0; i -= 1) {
      const occurrence = due[i]!;
      if (occurrence.realized || occurrence.skipped) break;
      missed += 1;
      lastMissedDate ??= occurrence.date;
    }

    if (missed >= minMissed && lastMissedDate && lastRealizedDate) {
      stale.push({
        itemId: item.itemId,
        name: item.name,
        missed,
        lastMissedDate,
        lastRealizedDate,
      });
    }
  }

  return stale.sort((a, b) => b.missed - a.missed);
}
