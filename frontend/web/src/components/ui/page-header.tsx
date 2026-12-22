import { cn } from '@/lib/utils';

/** O topo de toda tela: título, uma linha do que ela serve, e as ações. */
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
    <header className={cn('flex flex-wrap items-end justify-between gap-x-8 gap-y-3', className)}>
      <div className="min-w-0">
        <h1 className="font-title text-[1.8rem] leading-[1.18] tracking-[-0.018em] md:text-[2.4rem]">
          {title}
        </h1>
        {description && (
          <p className="text-muted-foreground mt-1.5 max-w-prose text-pretty">{description}</p>
        )}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-x-4 gap-y-1">{actions}</div>}
    </header>
  );
}
