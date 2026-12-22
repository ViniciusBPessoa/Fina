import { cn } from '@/lib/utils';

/**
 * A coluna de leitura: o tempo na margem, o texto ao lado.
 *
 * É a estrutura do Início e da tela de escrever. Como tudo ali é "quando" e "o
 * quê", a data não precisa competir com o texto: ela tem o lugar dela, à
 * esquerda, e quem quer só o dinheiro lê uma coluna só. No celular a margem vira
 * a linha de cima, ou uma coluna estreita nas listas (`compact`).
 */
export function Column({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('mx-auto max-w-[49.5rem] lg:-translate-x-[3.4rem]', className)} {...props} />
  );
}

export function MarginRow({
  margin,
  compact = false,
  late = false,
  className,
  children,
}: {
  margin?: React.ReactNode;
  /** Linha de lista: no celular a margem continua ao lado. */
  compact?: boolean;
  late?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'md:grid md:grid-cols-[10.5rem_minmax(0,1fr)] md:gap-x-9',
        compact && 'grid grid-cols-[3.4rem_minmax(0,1fr)] gap-x-3',
        className,
      )}
    >
      <p
        className={cn(
          'text-sm leading-relaxed md:pt-[0.2em] md:text-right',
          !compact && !margin && 'hidden md:block',
          !compact && 'mb-1 md:mb-0',
          late ? 'text-warning' : 'text-muted-foreground',
        )}
      >
        {margin}
      </p>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Nome à esquerda, valor à direita, alinhados pela linha do texto. */
export function Line({
  name,
  note,
  value,
  className,
}: {
  name: React.ReactNode;
  note?: React.ReactNode;
  value: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-baseline justify-between gap-x-6 py-1.5', className)}>
      <span className="min-w-0">
        <span className="break-words">{name}</span>
        {note && (
          <span className="text-muted-foreground block text-sm font-normal not-italic no-underline">
            {note}
          </span>
        )}
      </span>
      <span className="shrink-0">{value}</span>
    </div>
  );
}
