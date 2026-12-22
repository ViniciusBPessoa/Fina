'use client';

import { addMonthsToKey, currentMonth, formatMonthLong } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Passar de um mês para o outro: o mês de antes, o aberto e o de depois, pelo
 * nome.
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
  /** "novembro", sem o ano: quem diz o ano é o mês aberto. */
  const name = (key: string) => formatMonthLong(key).split(' ')[0];

  const step = (delta: number, label: string) => {
    const target = addMonthsToKey(month, delta);
    return (
      <button
        type="button"
        onClick={() => onChange(target)}
        aria-label={`${label}: ${formatMonthLong(target)}`}
        className="lk text-muted-foreground hover:text-foreground min-w-[44px]"
      >
        {/* Três nomes por extenso não cabem em 390px: "dezembro de 2026" no meio
            já ocupa metade da linha. */}
        <span className="sm:hidden">{name(target)!.slice(0, 3)}</span>
        <span className="hidden sm:inline">{name(target)}</span>
      </button>
    );
  };

  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 sm:gap-x-6', className)}>
      {step(-1, 'Mês anterior')}
      <span className="font-bold" aria-live="polite">
        {formatMonthLong(month)}
      </span>
      {step(1, 'Mês seguinte')}

      {month !== atual && (
        <button type="button" onClick={() => onChange(atual)} className="lk">
          Hoje
        </button>
      )}
    </div>
  );
}
