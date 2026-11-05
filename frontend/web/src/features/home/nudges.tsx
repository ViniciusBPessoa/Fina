'use client';

import Link from 'next/link';
import { CalendarCheck, ChevronRight, Repeat, TrendingDown } from 'lucide-react';
import { useMonthClose } from '@/features/reports/api';
import { useSuggestions } from '@/features/suggestions/api';
import { addMonthsToKey, currentMonth, formatMonthLong, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * "Para você" — o que antes morava em telas que ninguém visitava.
 *
 * As sugestões e o fecho do mês tinham itens próprios no menu, e uma tela que
 * se abre uma vez por mês é uma tela que se esquece. O conteúdo delas agora
 * vem até a pessoa, aqui, e SÓ quando há o que dizer: sem recorrência nova e
 * sem passo pendente, este bloco não ocupa espaço nenhum.
 *
 * Qual mês fechar: nos dez primeiros dias, o anterior (é quando se confere o
 * que acabou); depois, o corrente só se já tiver pendência.
 */
export function Nudges({
  wsId,
  base,
  firstNegativeMonth,
}: {
  wsId: string;
  base: string;
  firstNegativeMonth: string | null;
}) {
  const atual = currentMonth();
  const day = new Date().getDate();
  const closeMonth = day <= 10 ? addMonthsToKey(atual, -1) : atual;

  const suggestions = useSuggestions(wsId, { limit: 5 });
  const close = useMonthClose(wsId, closeMonth);

  const recurring = suggestions.data?.recurring.length ?? 0;
  const pendingSteps = close.data?.pendingSteps ?? 0;

  const items: Array<{
    key: string;
    href: string;
    icon: React.ComponentType<{ className?: string }>;
    title: string;
    detail: string;
    tone: 'warning' | 'primary';
  }> = [];

  if (firstNegativeMonth) {
    items.push({
      key: 'negativo',
      href: `${base}/previsao`,
      icon: TrendingDown,
      title: `Seu saldo previsto fica negativo em ${formatMonthLong(firstNegativeMonth)}`,
      detail: 'Veja o que pesa e simule uma saída',
      tone: 'warning',
    });
  }
  if (pendingSteps > 0) {
    items.push({
      key: 'fecho',
      href: `${base}/fecho?mes=${closeMonth}`,
      icon: CalendarCheck,
      title: `Fechar ${formatMonthLong(closeMonth)}`,
      detail: `${plural(pendingSteps, 'passo pendente', 'passos pendentes')} para conferir`,
      tone: 'primary',
    });
  }
  if (recurring > 0) {
    items.push({
      key: 'recorrencia',
      href: `${base}/sugestoes`,
      icon: Repeat,
      title: `${plural(recurring, 'cobrança se repete', 'cobranças se repetem')} todo mês`,
      detail: 'Ponha no planejamento para a previsão contar com elas',
      tone: 'primary',
    });
  }

  if (items.length === 0) return null;

  return (
    <section aria-label="Para você" className="space-y-2">
      {items.map(({ key, href, icon: Icon, title, detail, tone }) => (
        <Link
          key={key}
          href={href}
          className={cn(
            'flex items-center gap-3.5 rounded-2xl px-4 py-3.5 transition-[filter] hover:brightness-[0.98] dark:hover:brightness-110',
            tone === 'warning'
              ? 'bg-warning-soft text-foreground'
              : 'bg-primary-soft text-foreground',
          )}
        >
          <span
            className={cn(
              'grid size-9 shrink-0 place-items-center rounded-full',
              tone === 'warning' ? 'bg-warning-vivid/25 text-warning' : 'bg-card text-primary-ink',
            )}
          >
            <Icon className="size-[1.125rem]" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm leading-5 font-bold">{title}</span>
            <span className="text-muted-foreground block text-xs leading-4">{detail}</span>
          </span>
          <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
        </Link>
      ))}
    </section>
  );
}
