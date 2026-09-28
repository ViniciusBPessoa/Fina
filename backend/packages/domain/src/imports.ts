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

function daysBetween(a: ISODate, b: ISODate): number {
  const at = Date.UTC(Number(a.slice(0, 4)), Number(a.slice(5, 7)) - 1, Number(a.slice(8, 10)));
  const bt = Date.UTC(Number(b.slice(0, 4)), Number(b.slice(5, 7)) - 1, Number(b.slice(8, 10)));
  return Math.round(Math.abs(at - bt) / 86_400_000);
}

export function amountTolerance(expectedCents: number): number {
  return Math.max(TOLERANCE_FLOOR_CENTS, Math.round((expectedCents * TOLERANCE_PERCENT) / 100));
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
    if (candidate.accountId !== target.accountId) continue;
    if (candidate.type !== target.type) continue;

    const dateDelta = daysBetween(candidate.date, target.date);
    if (dateDelta > MATCH_WINDOW_DAYS) continue;

    const amountDelta = Math.abs(candidate.amountCents - target.amountCents);
    if (amountDelta > amountTolerance(candidate.amountCents)) continue;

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
