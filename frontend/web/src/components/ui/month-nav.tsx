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
      <div className="bg-card border-border shadow-card flex items-center rounded-md border">
        <button
          type="button"
          onClick={() => onChange(addMonthsToKey(month, -1))}
          aria-label="Mês anterior"
          className="hover:bg-accent text-muted-foreground hover:text-foreground grid size-9 place-items-center rounded-l-md transition-colors"
        >
          <ChevronLeft className="size-4" aria-hidden />
        </button>

        <span
          className="border-border min-w-44 border-x px-3 text-center text-sm font-medium"
          aria-live="polite"
        >
          {formatMonthLong(month)}
        </span>

        <button
          type="button"
          onClick={() => onChange(addMonthsToKey(month, 1))}
          aria-label="Mês seguinte"
          className="hover:bg-accent text-muted-foreground hover:text-foreground grid size-9 place-items-center rounded-r-md transition-colors"
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>

      {month !== atual && (
        <button
          type="button"
          onClick={() => onChange(atual)}
          className="text-muted-foreground hover:text-foreground rounded-md px-2 py-1 text-sm font-medium transition-colors hover:underline hover:underline-offset-4"
        >
          Hoje
        </button>
      )}
    </div>
  );
}
