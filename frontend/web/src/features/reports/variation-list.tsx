'use client';

/**
 * UC-138 — a lista do que mudou (etapa 11).
 *
 * Um componente separado da tela de relatórios porque ele tem uma regra de
 * apresentação que não existe em nenhuma outra lista da aplicação: a BARRA É
 * BIDIRECIONAL e sai do centro. Alta para a direita, queda para a esquerda, e
 * o comprimento é proporcional à maior mudança do mês — não ao maior gasto.
 *
 * O desenho vem da pergunta. "Por que este mês foi pior?" se responde achando
 * a maior mudança, e uma barra que cresce da esquerda (como a de `by-category`)
 * não tem como mostrar sinal: a queda de R$ 400 e a alta de R$ 400 sairiam
 * idênticas, quando são notícias opostas.
 *
 * O percentual aparece SÓ quando existe base para ele. Categoria nova mostra
 * "nova" e categoria que parou mostra "parou" — ver `percent: null` em
 * `computeVariations` para o motivo de não inventar número aqui.
 */

import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { CategoryVariationDto, VariationKind } from '@fina/contracts';
import { formatDayMonth } from '@/lib/format';
import { cn } from '@/lib/utils';

import { Money } from '@/components/ui/money';
const KIND_LABEL: Record<VariationKind, string> = {
  NEW: 'nova',
  GONE: 'parou',
  UP: 'subiu',
  DOWN: 'caiu',
  FLAT: 'igual',
};

export function VariationList({
  categories,
  currency,
}: {
  categories: readonly CategoryVariationDto[];
  currency: string;
}) {
  // A escala é a maior mudança da lista, não o maior gasto: é a mudança que
  // está sendo comparada entre as linhas.
  const scale = Math.max(1, ...categories.map((c) => Math.abs(c.deltaCents)));

  return (
    <ul className="divide-border divide-y">
      {categories.map((category) => {
        const up = category.deltaCents > 0;
        const width = (Math.abs(category.deltaCents) / scale) * 50;
        const Icon = category.deltaCents === 0 ? Minus : up ? ArrowUpRight : ArrowDownRight;

        return (
          <li key={category.categoryId} className="py-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                {category.color && (
                  <span
                    aria-hidden
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: category.color }}
                  />
                )}
                <span className="truncate text-sm font-medium">{category.categoryName}</span>
              </span>

              <span
                className={cn(
                  'flex shrink-0 items-center gap-1 text-sm font-bold tabular-nums',
                  up ? 'text-expense' : 'text-income',
                )}
              >
                <Icon className="size-3.5" aria-hidden />
                {up ? '+' : '−'}
                <Money cents={Math.abs(category.deltaCents)} currency={currency} />
              </span>
            </div>

            {/* A barra bidirecional. O eixo no meio é o "não mudou nada". */}
            <div className="relative mt-2 h-1.5" aria-hidden>
              <div className="bg-muted absolute inset-0 rounded-full" />
              <div className="bg-border absolute top-0 bottom-0 left-1/2 w-px" />
              <div
                className={cn(
                  'absolute top-0 bottom-0 rounded-full',
                  up ? 'bg-expense-vivid left-1/2' : 'bg-income-vivid right-1/2',
                )}
                style={{ width: `${width}%` }}
              />
            </div>

            <p className="text-muted-foreground mt-1.5 text-xs">
              <Money cents={category.baselineCents} currency={currency} /> →{' '}
              <Money cents={category.currentCents} currency={currency} />
              {' · '}
              {category.percent === null
                ? KIND_LABEL[category.kind]
                : `${category.percent > 0 ? '+' : ''}${category.percent}%`}
            </p>

            {/* Os lançamentos que explicam a mudança. Sem eles a linha é um
                número; com eles é uma resposta. */}
            {category.drivers.length > 0 && (
              <ul className="text-muted-foreground mt-1.5 space-y-0.5 text-xs">
                {category.drivers.map((driver) => (
                  <li key={driver.id} className="flex justify-between gap-3">
                    <span className="truncate">
                      {formatDayMonth(driver.date)} · {driver.description}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      <Money cents={driver.amountCents} currency={currency} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
