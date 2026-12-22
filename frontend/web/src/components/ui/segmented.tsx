'use client';

import { cn } from '@/lib/utils';

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  /** Rótulo para leitor de tela, quando o visível é só um ícone ou um número. */
  title?: string;
}

/**
 * Escolha única entre poucas opções — a janela da previsão, o modo de ver o
 * planejamento, o período do relatório.
 *
 * Antes eram botões soltos lado a lado, um deles azul. Quatro botões iguais
 * não dizem que são um grupo, e o azul lia como "ação", não como "selecionado":
 * na captura da previsão, "6 meses" parecia um botão que faz alguma coisa. Um
 * trilho com a pastilha deslizando por dentro diz as duas coisas — que são
 * alternativas e qual está valendo.
 *
 * `role="tablist"` não serve aqui: isto escolhe um valor, não troca de painel.
 * São botões com `aria-pressed`, que é o que descreve um grupo de alternativas.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  size = 'md',
  className,
}: {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  /** O que este grupo escolhe, para quem não vê a tela. */
  label: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        // Três opções compridas não cabem em 360px: o trilho rola por dentro.
        'bg-muted scrollbar-none inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1',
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
              'shrink-0 rounded-full font-semibold whitespace-nowrap transition-colors',
              size === 'sm' ? 'h-7 px-2 text-[0.8125rem] sm:px-3' : 'h-8 px-2.5 text-sm sm:px-3.5',
              active
                ? 'bg-card text-foreground shadow-card'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
