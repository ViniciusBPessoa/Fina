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
 * Nenhuma cor aqui: gastar mais não é dinheiro que sai mais colorido. A alta é
 * barra cheia para a direita e a queda é barra vazada para a esquerda, e as duas
 * se distinguem também numa folha impressa.
 *
 * O percentual aparece SÓ quando existe base para ele. Categoria nova mostra
 * "nova" e categoria que parou mostra "parou" — ver `percent: null` em
 * `computeVariations` para o motivo de não inventar número aqui.
 */

import type { CategoryVariationDto, VariationKind } from '@fina/contracts';
import { formatDayMonth, signedPercent } from '@/lib/format';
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
    <ul className="space-y-7">
      {categories.map((category) => {
        const up = category.deltaCents > 0;
        const width = (Math.abs(category.deltaCents) / scale) * 50;

        return (
          <li key={category.categoryId}>
            <div className="flex items-baseline justify-between gap-6">
              <span className="min-w-0 text-[1.1rem]">{category.categoryName}</span>
              <span className="shrink-0">
                <Money
                  cents={Math.abs(category.deltaCents)}
                  currency={currency}
                  className="font-bold"
                />{' '}
                a {up ? 'mais' : 'menos'}
              </span>
            </div>

            {/* A barra sai do centro. O eixo no meio é o "não mudou nada". */}
            <div className="relative mt-2 h-3.5" aria-hidden>
              <div className="bg-muted-foreground absolute -top-1 -bottom-1 left-1/2 w-px" />
              <div
                className={cn(
                  'absolute top-0 bottom-0',
                  up ? 'bg-foreground left-1/2' : 'border-foreground right-1/2 border-2',
                )}
                style={{ width: `${width}%` }}
              />
            </div>

            <p className="text-muted-foreground mt-2 text-sm">
              Era <Money cents={category.baselineCents} currency={currency} />, foi{' '}
              <Money cents={category.currentCents} currency={currency} />
              {', '}
              {category.percent === null
                ? KIND_LABEL[category.kind]
                : signedPercent(category.percent)}
              .
            </p>

            {/* Os lançamentos que explicam a mudança. Sem eles a linha é um
                número; com eles é uma resposta. */}
            {category.drivers.length > 0 && (
              <ul className="text-muted-foreground mt-1 text-sm">
                {category.drivers.map((driver) => (
                  <li key={driver.id} className="flex justify-between gap-6">
                    <span className="truncate">
                      {formatDayMonth(driver.date)}, {driver.description}
                    </span>
                    <span className="shrink-0">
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
