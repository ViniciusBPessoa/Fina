/**
 * Orçamento (§9.6, UC-096 a UC-099). Puro: recebe gasto e limite, devolve a
 * situação e o limiar cruzado.
 *
 * Duas regras moram aqui, e as duas erram de forma plausível se ficarem soltas
 * no consumer.
 *
 *   1. **A ÁRVORE.** Gasto de categoria filha soma na mãe (UC-098). Um
 *      orçamento em "Alimentação" precisa cobrir "Supermercado", "Delivery" e
 *      "Restaurantes", porque é isso que alguém quer dizer ao pôr um teto em
 *      comida. Somar só o gasto lançado DIRETO na mãe daria quase sempre zero.
 *
 *   2. **O LIMIAR CRUZADO.** O que interessa não é "passou de 80%", é "passou
 *      de 80% AGORA". A cada compra o gasto sobe e continua acima de 80% — e
 *      avisar em toda uma delas transformaria vinte compras em vinte avisos
 *      (UC-099). Esta função devolve o limiar alcançado; quem guarda os já
 *      avisados é a tabela `BudgetAlert`, porque a memória precisa sobreviver
 *      ao restart e ser compartilhada entre réplicas.
 */

import { invariant } from './assert';

/** Os dois limiares que geram aviso. Fixos de propósito: não são configuráveis. */
export const BUDGET_THRESHOLDS = [80, 100] as const;
export type BudgetThreshold = (typeof BUDGET_THRESHOLDS)[number];

export interface BudgetStatus {
  limitCents: number;
  spentCents: number;
  /** Sem teto em 100: estourou em 140% e o número diz 140. */
  percent: number;
  /** O que ainda cabe. Nunca negativo. */
  remainingCents: number;
  exceeded: boolean;
}

export function budgetStatus(limitCents: number, spentCents: number): BudgetStatus {
  invariant(limitCents >= 0, 'limite de orçamento não pode ser negativo');

  return {
    limitCents,
    spentCents,
    percent: limitCents > 0 ? Math.round((spentCents * 100) / limitCents) : 0,
    remainingCents: Math.max(0, limitCents - spentCents),
    exceeded: limitCents > 0 && spentCents > limitCents,
  };
}

/**
 * O MAIOR limiar que este gasto alcança, ou `null`.
 *
 * Devolve só um: quem pula de 0 para 150% de uma vez recebe o aviso de 100%,
 * não dois avisos. O de 80% naquele mês fica registrado como já resolvido por
 * quem grava — avisar "passou de 80%" depois de "estourou" seria absurdo.
 */
export function thresholdReached(limitCents: number, spentCents: number): BudgetThreshold | null {
  if (limitCents <= 0) return null;

  const percent = (spentCents * 100) / limitCents;
  if (percent >= 100) return 100;
  if (percent >= 80) return 80;
  return null;
}

/**
 * Quais limiares um gasto cobre — o alcançado e todos abaixo dele.
 *
 * Existe para que passar direto de 0% a 150% marque 80 E 100 como já avisados.
 * Sem isso, o gasto cair para 90% depois de um estorno dispararia o aviso de
 * 80% como se fosse novidade.
 */
export function thresholdsCovered(limitCents: number, spentCents: number): BudgetThreshold[] {
  const reached = thresholdReached(limitCents, spentCents);
  if (reached === null) return [];
  return BUDGET_THRESHOLDS.filter((t) => t <= reached);
}

export interface CategoryNode {
  id: string;
  parentId: string | null;
}

/**
 * Soma o gasto das filhas na mãe (UC-098).
 *
 * Sobe a árvore inteira, não um nível: uma neta soma na filha E na avó. A
 * profundidade é limitada pelo próprio modelo (§8.4 permite dois níveis), mas
 * a guarda contra ciclo fica aqui porque um ciclo no banco travaria o
 * servidor, não uma tela.
 */
export function rollUpByCategory(
  categories: readonly CategoryNode[],
  directAmounts: ReadonlyMap<string, number>,
): Map<string, number> {
  const parentOf = new Map(categories.map((c) => [c.id, c.parentId]));
  const total = new Map<string, number>();

  for (const [categoryId, amount] of directAmounts) {
    let current: string | null = categoryId;
    const visited = new Set<string>();

    while (current && !visited.has(current)) {
      visited.add(current);
      total.set(current, (total.get(current) ?? 0) + amount);
      current = parentOf.get(current) ?? null;
    }
  }

  return total;
}

/**
 * Taxa de poupança do período (UC-121).
 *
 * `null` quando não entrou nada. Não é zero: "poupei 0% de nada" e "não dá
 * para dizer" são afirmações diferentes, e mostrar 0% num mês sem renda
 * acusaria a pessoa de algo que ela não fez.
 */
export function savingsRate(incomeCents: number, expenseCents: number): number | null {
  if (incomeCents <= 0) return null;
  return Math.round(((incomeCents - expenseCents) * 100) / incomeCents);
}
