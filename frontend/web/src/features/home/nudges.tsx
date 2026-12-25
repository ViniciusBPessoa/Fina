'use client';

import type { SummaryResponse } from '@fina/contracts';
import { useMonthClose } from '@/features/reports/api';
import { useSuggestions } from '@/features/suggestions/api';
import { addMonthsToKey, currentMonth, formatMonthLong, plural } from '@/lib/format';
import { TextAction } from '@/components/ui/text-action';

/** Quantos recados cabem. O que sobra está na tela de cada um. */
const LIMIT = 4;

/**
 * "Vale olhar" — o que mora em outras telas e só interessa quando há o que
 * dizer: o mês que vai ficar negativo, o orçamento no fim, o fecho pendente, a
 * cobrança que se repete. Sem nada disso, o bloco não existe.
 *
 * Qual mês fechar: nos dez primeiros dias, o anterior (é quando se confere o que
 * acabou); depois, o corrente só se já tiver pendência.
 */
export function Nudges({
  wsId,
  base,
  data,
}: {
  wsId: string;
  base: string;
  data: SummaryResponse;
}) {
  const atual = currentMonth();
  const closeMonth = new Date().getDate() <= 10 ? addMonthsToKey(atual, -1) : atual;

  const suggestions = useSuggestions(wsId, { limit: 5 });
  const close = useMonthClose(wsId, closeMonth);

  const recurring = suggestions.data?.recurring.length ?? 0;
  const pendingSteps = close.data?.pendingSteps ?? 0;
  const items: Array<{ key: string; href: string; text: string; action: string }> = [];

  if (data.firstNegativeMonth) {
    items.push({
      key: 'negativo',
      href: `${base}/previsao`,
      text: `O saldo previsto fica negativo em ${formatMonthLong(data.firstNegativeMonth)}.`,
      action: 'Ver a previsão',
    });
  }
  for (const budget of data.budgets.filter((b) => b.percent >= 80)) {
    items.push({
      key: budget.id,
      href: `${base}/orcamentos`,
      text:
        budget.percent > 100
          ? `${budget.categoryName} passou do limite do mês: ${budget.percent}%.`
          : `${budget.categoryName} já usou ${budget.percent}% do limite do mês.`,
      action: 'Ver os orçamentos',
    });
  }
  if (pendingSteps > 0) {
    items.push({
      key: 'fecho',
      href: `${base}/fecho?mes=${closeMonth}`,
      text: `Fechar ${formatMonthLong(closeMonth)}: ${plural(pendingSteps, 'passo pendente', 'passos pendentes')}.`,
      action: 'Fechar o mês',
    });
  }
  if (recurring > 0) {
    items.push({
      key: 'recorrencia',
      href: `${base}/sugestoes`,
      text: `${plural(recurring, 'cobrança se repete', 'cobranças se repetem')} todo mês e ${recurring === 1 ? 'não está' : 'não estão'} no planejamento.`,
      action: 'Ver as sugestões',
    });
  }

  if (items.length === 0) return null;

  return (
    <section aria-labelledby="vale-olhar" className="border-border border-t-2 pt-4">
      <div className="desk:grid desk:grid-cols-[12rem_minmax(0,1fr)] desk:gap-x-6">
        <h2 id="vale-olhar" className="text-lg font-[650]">
          Vale olhar
        </h2>
        <ul className="mt-1 desk:mt-0">
          {items.slice(0, LIMIT).map(({ key, href, text, action }) => (
            <li
              key={key}
              className="border-border flex flex-wrap items-baseline justify-between gap-x-6 border-b py-1 last:border-b-0"
            >
              <span>{text}</span>
              <TextAction href={href} size="sm" className="font-semibold">
                {action}
              </TextAction>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
