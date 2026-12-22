import { cn } from '@/lib/utils';

/**
 * Quanto já foi de um limite ou de uma meta.
 *
 * Um bloco de tinta sobre a tarja, sem cor: quem diz se está bom ou ruim é a
 * frase ao lado. Passou de 100%, a barra não transborda, mas o fim dela fica
 * hachurado — e o número, que quem chama escreve, continua mostrando o valor
 * real. Esconder que o limite estourou em 140% seria mentir por arredondamento.
 */
export function Progress({
  percent,
  className,
  label,
}: {
  percent: number;
  className?: string;
  /** Descrição para leitor de tela, já que a barra sozinha não diz do que é. */
  label?: string;
}) {
  const filled = Math.min(100, Math.max(0, percent));
  // Do que foi gasto, a parte que passou do limite.
  const excess = percent > 100 ? Math.min(60, Math.round(((percent - 100) * 100) / percent)) : 0;

  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(percent)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className={cn('bg-muted flex h-2.5 w-full', className)}
    >
      <div className="bg-foreground h-full" style={{ width: `${filled - excess}%` }} />
      {excess > 0 && (
        <div
          className="h-full"
          style={{
            width: `${excess}%`,
            backgroundImage:
              'repeating-linear-gradient(115deg, var(--foreground) 0 2px, transparent 2px 5px)',
          }}
        />
      )}
    </div>
  );
}
