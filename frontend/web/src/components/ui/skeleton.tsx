import { cn } from '@/lib/utils';

/**
 * O lugar do conteúdo enquanto ele não chega.
 *
 * Já ocupa o espaço final, e o que muda é só o conteúdo: a frase "Carregando…"
 * não diz onde a coisa vai aparecer, e a tela saltava quando o dado chegava.
 *
 * `aria-hidden`: quem usa leitor de tela não ganha nada ouvindo "caixa cinza"
 * seis vezes. O anúncio de carregamento é a `<p>` com `role="status"` que
 * acompanha cada bloco.
 */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn('bg-muted animate-pulse', className)} {...props} />;
}

/** Um número com nome, do tamanho do `Stat` que vai ficar no lugar. */
export function SkeletonStat({ className }: { className?: string }) {
  return (
    <div className={cn('space-y-2', className)}>
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-7 w-36" />
      <Skeleton className="h-4 w-28" />
    </div>
  );
}

/** Linhas de lista ou de tabela. */
export function SkeletonRows({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-5 py-2', className)}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center justify-between gap-4">
          <Skeleton className="h-4 flex-1" style={{ maxWidth: `${65 - index * 7}%` }} />
          <Skeleton className="h-4 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}
