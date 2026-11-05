import { cn } from '@/lib/utils';

/**
 * O topo de toda tela: título, uma linha do que ela serve, e as ações.
 *
 * Cada página escrevia o seu, e nas capturas dava para ver a diferença — o
 * mesmo `h1` com `mt-1` aqui e `mt-2` ali, o botão de ação alinhado ao topo
 * numa tela e ao meio na outra. Agora o título de qualquer tela cai no mesmo
 * pixel, e trocar de tela deixa de parecer um pulo.
 */
export function PageHeader({
  title,
  description,
  actions,
  className,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <header className={cn('flex flex-wrap items-start justify-between gap-x-4 gap-y-3', className)}>
      <div className="min-w-0">
        <h1 className="text-[1.625rem] leading-9 font-extrabold tracking-tight">{title}</h1>
        {description && (
          <p className="text-muted-foreground mt-0.5 text-sm leading-5">{description}</p>
        )}
        {children}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
