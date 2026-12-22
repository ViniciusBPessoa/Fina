import { cn } from '@/lib/utils';

/**
 * Uma seção da página.
 *
 * O nome ficou de quando isto era um cartão com borda e sombra. Agora não há
 * caixa nenhuma: o que separa uma seção da outra é o espaço, e quem o dá é o
 * pai (`space-y-14` nas telas), para uma seção sozinha não carregar uma margem
 * que ninguém pediu.
 */
export function Card({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section className={cn('min-w-0', className)} {...props} />;
}

/** Cabeçalho da seção: título à esquerda, ação à direita. */
export function CardHeader({
  className,
  action,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { action?: React.ReactNode }) {
  return (
    <div
      className={cn('mb-4 flex flex-wrap items-baseline justify-between gap-x-6', className)}
      {...props}
    >
      <div className="min-w-0">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2
      className={cn(
        'font-title text-[1.4rem] leading-tight tracking-tight md:text-[1.6rem]',
        className,
      )}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-muted-foreground max-w-prose text-sm', className)} {...props} />;
}

/**
 * O link no canto da seção — "Ver tudo", "Ajustar".
 *
 * É uma constante e não um componente porque quem a usa é sempre um
 * `next/link`, e embrulhar o `Link` só para carregar uma classe daria um
 * componente a mais sem nada em troca.
 */
export const cardLinkClass = 'lk text-sm';
