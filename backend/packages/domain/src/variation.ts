/**
 * O que mudou de um período para o outro (etapa 11). Puro.
 *
 * POR QUE ISTO EXISTE. Os relatórios respondem "quanto gastei em mercado" —
 * uma pergunta cuja resposta a pessoa já sabe de cabeça, com erro de uns 20%.
 * A pergunta que leva alguém a abrir um aplicativo de finanças é outra: **por
 * que este mês foi pior?**. Para respondê-la não basta o valor do mês; precisa
 * do valor do mês anterior ao lado, e da lista ordenada pelo que MUDOU — não
 * pelo que é grande.
 *
 * A diferença entre as duas ordenações é o ponto do arquivo. Ordenado por
 * valor, o aluguel lidera todo mês e não informa nada, porque ele é igual
 * todo mês. Ordenado por variação, o aluguel desaparece da lista — e aparece
 * o mercado que subiu R$ 430, que é a resposta.
 *
 * Três armadilhas de honestidade, todas resolvidas aqui:
 *
 *   1. PERCENTUAL SOBRE ZERO NÃO EXISTE. Categoria que não teve gasto no mês
 *      anterior e teve R$ 300 agora não subiu "infinito por cento" nem
 *      "100%": ela é NOVA, e é isso que a resposta diz. Inventar um
 *      percentual aqui produz o número mais chamativo da tela, sempre, e ele
 *      não significa nada.
 *
 *   2. VARIAÇÃO MINÚSCULA É RUÍDO. Sem piso, a lista enche de "padaria
 *      +R$ 2,30" e a informação real afunda. O piso é parâmetro porque o que
 *      é ruído depende da escala de quem usa.
 *
 *   3. QUEDA TAMBÉM É NOTÍCIA. A ordenação é por módulo da variação, não pela
 *      variação: o mês em que o transporte caiu R$ 400 explica a sobra tanto
 *      quanto o mês em que o mercado subiu R$ 400.
 */

/** Um lado da comparação: quanto cada categoria somou no período. */
export interface PeriodSlice {
  categoryId: string;
  categoryName: string;
  parentId: string | null;
  color: string | null;
  amountCents: number;
  transactionCount: number;
}

/**
 * O que aconteceu com a categoria.
 *
 * `NEW` e `GONE` existem separados de `UP`/`DOWN` porque a frase que a tela
 * escreve é diferente — "nova" e "parou" em vez de "+38%" — e porque nos dois
 * casos não há percentual que signifique algo (armadilha 1).
 */
export type VariationKind = 'NEW' | 'GONE' | 'UP' | 'DOWN' | 'FLAT';

export interface CategoryVariation {
  categoryId: string;
  categoryName: string;
  parentId: string | null;
  color: string | null;
  currentCents: number;
  baselineCents: number;
  /** Atual − base. Negativo quando caiu. */
  deltaCents: number;
  /** Pontos percentuais sobre a base. `null` quando a base é zero. */
  percent: number | null;
  kind: VariationKind;
  currentCount: number;
  baselineCount: number;
}

export interface VariationSummary {
  currentTotalCents: number;
  baselineTotalCents: number;
  deltaCents: number;
  /** Sobre o total da base. `null` quando a base é zero. */
  percent: number | null;
  /** Ordenadas pelo tamanho da mudança, maior primeiro. */
  categories: CategoryVariation[];
}

/** Abaixo disto a mudança não é notícia, é ruído (armadilha 2). */
const DEFAULT_MIN_DELTA_CENTS = 500;

function kindOf(currentCents: number, baselineCents: number, deltaCents: number): VariationKind {
  if (baselineCents === 0 && currentCents > 0) return 'NEW';
  if (currentCents === 0 && baselineCents > 0) return 'GONE';
  if (deltaCents === 0) return 'FLAT';
  return deltaCents > 0 ? 'UP' : 'DOWN';
}

/**
 * Compara dois períodos por categoria.
 *
 * `baseline` pode ser o mês anterior ou a média de N meses — quem chama
 * decide, e o domínio não precisa saber qual dos dois é, porque a conta é a
 * mesma. É por isso que o parâmetro se chama `baseline` e não
 * `previousMonth`.
 *
 * Categorias que existem só num dos lados entram igual: a que apareceu é o
 * gasto novo, e a que sumiu é a economia. Filtrar qualquer uma das duas
 * esconderia metade da resposta.
 */
export function computeVariations(
  current: readonly PeriodSlice[],
  baseline: readonly PeriodSlice[],
  options: { minDeltaCents?: number; limit?: number } = {},
): VariationSummary {
  const minDelta = options.minDeltaCents ?? DEFAULT_MIN_DELTA_CENTS;

  const byId = new Map<string, { current?: PeriodSlice; baseline?: PeriodSlice }>();
  for (const slice of current) {
    byId.set(slice.categoryId, { ...byId.get(slice.categoryId), current: slice });
  }
  for (const slice of baseline) {
    byId.set(slice.categoryId, { ...byId.get(slice.categoryId), baseline: slice });
  }

  const categories: CategoryVariation[] = [];

  for (const [categoryId, pair] of byId) {
    const currentCents = pair.current?.amountCents ?? 0;
    const baselineCents = pair.baseline?.amountCents ?? 0;
    const deltaCents = currentCents - baselineCents;

    if (Math.abs(deltaCents) < minDelta) continue;

    // O nome vem do lado ATUAL quando existe: categoria renomeada deve
    // aparecer com o nome de hoje, não com o de três meses atrás.
    const naming = pair.current ?? pair.baseline!;

    categories.push({
      categoryId,
      categoryName: naming.categoryName,
      parentId: naming.parentId,
      color: naming.color,
      currentCents,
      baselineCents,
      deltaCents,
      percent: baselineCents > 0 ? Math.round((deltaCents * 100) / baselineCents) : null,
      kind: kindOf(currentCents, baselineCents, deltaCents),
      currentCount: pair.current?.transactionCount ?? 0,
      baselineCount: pair.baseline?.transactionCount ?? 0,
    });
  }

  // Módulo: a queda de R$ 400 informa tanto quanto a alta de R$ 400
  // (armadilha 3). Empate pelo nome, para a ordem não dançar entre leituras.
  categories.sort(
    (a, b) =>
      Math.abs(b.deltaCents) - Math.abs(a.deltaCents) ||
      a.categoryName.localeCompare(b.categoryName),
  );

  const currentTotalCents = current.reduce((total, s) => total + s.amountCents, 0);
  const baselineTotalCents = baseline.reduce((total, s) => total + s.amountCents, 0);
  const deltaCents = currentTotalCents - baselineTotalCents;

  return {
    currentTotalCents,
    baselineTotalCents,
    deltaCents,
    percent: baselineTotalCents > 0 ? Math.round((deltaCents * 100) / baselineTotalCents) : null,
    categories: options.limit === undefined ? categories : categories.slice(0, options.limit),
  };
}

/**
 * A média por categoria de vários períodos, para servir de base.
 *
 * O divisor é o NÚMERO DE PERÍODOS, não o número de períodos em que a
 * categoria apareceu. Uma categoria que apareceu num mês de três tem média de
 * um terço do valor, e é isso que faz "você gastou muito mais que o normal"
 * ser verdade — dividir pelos meses em que apareceu diria que o gasto está
 * igual ao normal, porque o normal passaria a ser medido só nos meses em que
 * houve gasto. É o mesmo raciocínio do ritmo de meta em `projectGoal`.
 */
export function averageSlices(periods: readonly (readonly PeriodSlice[])[]): PeriodSlice[] {
  if (periods.length === 0) return [];

  const totals = new Map<string, { slice: PeriodSlice; amount: number; count: number }>();

  for (const period of periods) {
    for (const slice of period) {
      const current = totals.get(slice.categoryId);
      if (current) {
        current.amount += slice.amountCents;
        current.count += slice.transactionCount;
      } else {
        totals.set(slice.categoryId, {
          slice,
          amount: slice.amountCents,
          count: slice.transactionCount,
        });
      }
    }
  }

  return [...totals.values()].map(({ slice, amount, count }) => ({
    ...slice,
    amountCents: Math.round(amount / periods.length),
    transactionCount: Math.round(count / periods.length),
  }));
}
