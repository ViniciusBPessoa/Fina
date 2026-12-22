import { cn } from '@/lib/utils';

/**
 * A superfície onde quase tudo mora.
 *
 * O que mudou: o cartão ganhou sombra e o fundo da página deixou de ser branco
 * (ver `globals.css`). Antes os dois eram praticamente a mesma cor e a única
 * coisa que dizia "isto é um bloco" era uma borda de um pixel — a tela virava
 * uma lista de retângulos de peso igual, sem começo nem fim. Com o cartão
 * branco flutuando sobre um fundo cinza, a hierarquia se lê antes de se ler
 * qualquer palavra.
 *
 * `flush` desliga o espaçamento interno, para quem coloca uma tabela que
 * precisa encostar nas bordas. `className="p-0"` não faz o mesmo: o `sm:p-6`
 * continua valendo a partir de 640px e a tabela fica com margem dupla.
 */
export function Card({
  className,
  flush,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { flush?: boolean }) {
  return (
    <div
      className={cn(
        'bg-card text-card-foreground border-border/70 shadow-card rounded-xl border',
        // Sem respiro, a linha pintada de uma tabela encosta no canto arredondado.
        flush ? 'overflow-hidden' : 'p-5 sm:p-6',
        className,
      )}
      {...props}
    />
  );
}

/**
 * Cabeçalho do cartão: título à esquerda, ação à direita.
 *
 * Existe porque esse arranjo aparecia escrito à mão em treze lugares, cada um
 * com um espaçamento e um alinhamento próprios — o que se via como um
 * desalinho de poucos pixels repetido tela a tela.
 */
export function CardHeader({
  className,
  action,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { action?: React.ReactNode }) {
  return (
    <div className={cn('mb-4 flex items-start justify-between gap-3', className)} {...props}>
      <div className="min-w-0">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2 className={cn('text-base leading-6 font-bold tracking-tight', className)} {...props} />
  );
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-muted-foreground text-sm leading-5', className)} {...props} />;
}

/**
 * A classe do link discreto no canto do cartão — "Ver tudo", "Ajustar".
 *
 * É uma constante e não um componente porque quem a usa é sempre um
 * `next/link`, e embrulhar o `Link` só para carregar três classes daria um
 * componente a mais sem nada em troca.
 *
 * Ganhou sublinhado no hover: cinza liso não parecia clicável, e nas capturas
 * dava para ver que esses atalhos estavam passando despercebidos.
 */
export const cardLinkClass =
  'text-primary-ink rounded-sm text-sm font-semibold transition-colors hover:underline hover:underline-offset-4';
