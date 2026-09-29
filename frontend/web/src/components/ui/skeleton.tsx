import { cn } from '@/lib/utils';

/**
 * O lugar do conteúdo enquanto ele não chega.
 *
 * Substitui o "Carregando…" solto no canto. A frase não diz onde a coisa vai
 * aparecer, então a tela salta quando o dado chega: primeiro uma linha de
 * texto, depois um painel inteiro empurrando tudo para baixo. O esqueleto já
 * ocupa o espaço final, e o que muda é só o conteúdo.
 *
 * `aria-hidden`: quem usa leitor de tela não ganha nada ouvindo "caixa cinza"
 * seis vezes. O anúncio de carregamento é a `<p>` com `role="status"` que
 * acompanha cada bloco.
 */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div aria-hidden className={cn('bg-muted animate-pulse rounded-md', className)} {...props} />
  );
}

/** Um cartão de número, do tamanho do `Stat` que vai ficar no lugar. */
export function SkeletonStat({ className }: { className?: string }) {
  return (
    <div className={cn('space-y-2', className)}>
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-8 w-36" />
      <Skeleton className="h-3.5 w-28" />
    </div>
  );
}

/** Linhas de lista ou de tabela. */
export function SkeletonRows({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-3', className)}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center justify-between gap-4">
          <Skeleton className="h-4 flex-1" style={{ maxWidth: `${65 - index * 7}%` }} />
          <Skeleton className="h-4 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}
