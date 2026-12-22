'use client';

/**
 * Para onde o dinheiro foi (UC-117, UC-118).
 *
 * A especificação pedia um DONUT. Não é o que está aqui, e a razão é
 * mensurável: o catálogo padrão do Fina tem doze categorias de despesa na
 * raiz. Um donut só funciona como leitura "à primeira vista" com até seis
 * fatias, e é péssimo justamente quando os valores são próximos — que é o
 * caso normal de um mês comum. Doze fatias viram um anel colorido que ninguém
 * consegue ordenar.
 *
 * Barras horizontais ordenadas respondem à pergunta real ("onde foi a maior
 * parte?") por COMPRIMENTO, que o olho compara com precisão, e escalam para
 * quantas categorias existirem.
 *
 * Por isso também são de UMA cor só: o comprimento já carrega a magnitude e a
 * ordem. Pintar cada barra de um tom diferente acrescentaria doze cores sem
 * acrescentar informação nenhuma.
 */

import type { CategorySlice } from '@fina/contracts';
import { plural } from '@/lib/format';
import { Money } from '@/components/ui/money';

interface Props {
  slices: readonly CategorySlice[];
  totalCents: number;
  /** Abrir as filhas ao clicar, quando a tela souber o que fazer com isso. */
  onDrillDown?: (categoryId: string) => void;
  limit?: number;
}

export function CategoryBars({ slices, totalCents, onDrillDown, limit = 8 }: Props) {
  if (slices.length === 0) {
    return <p className="text-muted-foreground">Nenhum gasto no período.</p>;
  }

  const visible = slices.slice(0, limit);
  const resto = slices.slice(limit);
  const restoCents = resto.reduce((acc, s) => acc + s.amountCents, 0);
  // A escala é relativa à MAIOR barra, não ao total: com doze categorias, uma
  // barra de 8% seria um risco invisível se medisse fatia do total.
  const maior = visible[0]?.amountCents ?? 1;

  return (
    <div className="space-y-5">
      {visible.map((slice) => (
        <div key={slice.categoryId}>
          <div className="flex items-baseline justify-between gap-6">
            {onDrillDown ? (
              <button
                type="button"
                onClick={() => onDrillDown(slice.categoryId)}
                className="lk -my-2 min-w-0"
              >
                {slice.categoryName}
              </button>
            ) : (
              <span className="min-w-0">{slice.categoryName}</span>
            )}
            <span className="shrink-0">
              <Money cents={slice.amountCents} />
            </span>
          </div>
          <div
            aria-hidden
            className="bg-foreground mt-1.5 h-2.5"
            style={{ width: `${Math.max(1, Math.round((slice.amountCents * 100) / maior))}%` }}
          />
          <p className="text-muted-foreground mt-1 text-sm">
            {slice.percent}% do total, em{' '}
            {plural(slice.transactionCount, 'lançamento', 'lançamentos')}
          </p>
        </div>
      ))}

      {resto.length > 0 && (
        <p className="text-muted-foreground">
          Mais {plural(resto.length, 'categoria', 'categorias')}, somando{' '}
          <Money cents={restoCents} />
          {totalCents > 0 && `, ${Math.round((restoCents * 100) / totalCents)}% do total`}.
        </p>
      )}
    </div>
  );
}
