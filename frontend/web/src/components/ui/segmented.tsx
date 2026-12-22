'use client';

import { cn } from '@/lib/utils';

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  /** Rótulo para leitor de tela, quando o visível é só um número. */
  title?: string;
}

/**
 * Escolha única entre poucas opções — a janela da previsão, o tipo do
 * lançamento, o mês no celular.
 *
 * São palavras numa linha, e a escolhida é a negritada com o traço embaixo. O
 * traço claro sob o grupo inteiro é o que diz que são alternativas da mesma
 * coisa, e não botões soltos.
 *
 * `role="tablist"` não serve aqui: isto escolhe um valor, não troca de painel.
 * São botões com `aria-pressed`, que é o que descreve um grupo de alternativas.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  /** O que este grupo escolhe, para quem não vê a tela. */
  label: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        // Opções compridas não cabem em 360px: a linha rola por dentro.
        'scrollbar-none border-border inline-flex max-w-full gap-x-3 sm:gap-x-5 overflow-x-auto border-b',
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-h-[44px] min-w-[44px] shrink-0 border-b-[3px] whitespace-nowrap',
              // O negrito é mais largo: a cópia invisível reserva o lugar, e a
              // linha não anda quando a escolha muda.
              'after:invisible after:block after:h-0 after:overflow-hidden after:font-bold after:content-[attr(data-label)]',
              active
                ? 'border-foreground font-bold'
                : 'text-muted-foreground hover:text-foreground border-transparent',
            )}
            data-label={typeof option.label === 'string' ? option.label : undefined}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
