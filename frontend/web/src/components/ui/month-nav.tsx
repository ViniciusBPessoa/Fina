'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addMonthsToKey, currentMonth, formatMonthLong } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Passar de um mês para o outro.
 *
 * Quatro telas faziam isto, e as quatro de um jeito: no painel eram dois
 * botões com seta e sem o nome do mês; nos orçamentos, seta + nome + seta; nos
 * relatórios, dois botões escritos "Mês anterior" e "Mês seguinte"; nas
 * faturas, outro arranjo ainda. Trocar de tela mudava o gesto, e em duas delas
 * nem dava para saber que mês estava aberto sem procurar o título.
 *
 * O botão "Hoje" aparece só quando se está fora do mês corrente: sem ele, quem
 * navegou seis meses para a frente precisava de seis cliques para voltar.
 */
export function MonthNav({
  month,
  onChange,
  className,
}: {
  month: string;
  onChange: (month: string) => void;
  className?: string;
}) {
  const atual = currentMonth();

  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div className="bg-card border-border flex items-center rounded-full border">
        <button
          type="button"
          onClick={() => onChange(addMonthsToKey(month, -1))}
          aria-label="Mês anterior"
          className="hover:bg-accent text-muted-foreground hover:text-foreground grid size-9 place-items-center rounded-l-full transition-colors"
        >
          <ChevronLeft className="size-4" aria-hidden />
        </button>

        <span
          className="min-w-40 px-2 text-center text-sm font-semibold first-letter:uppercase"
          aria-live="polite"
        >
          {formatMonthLong(month)}
        </span>

        <button
          type="button"
          onClick={() => onChange(addMonthsToKey(month, 1))}
          aria-label="Mês seguinte"
          className="hover:bg-accent text-muted-foreground hover:text-foreground grid size-9 place-items-center rounded-r-full transition-colors"
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>

      {month !== atual && (
        <button
          type="button"
          onClick={() => onChange(atual)}
          className="text-primary-ink rounded-full px-2 py-1 text-sm font-semibold transition-colors hover:underline hover:underline-offset-4"
        >
          Hoje
        </button>
      )}
    </div>
  );
}
