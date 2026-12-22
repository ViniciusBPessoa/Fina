import { cn } from '@/lib/utils';

/**
 * O que a tela mostra quando ainda não há nada.
 *
 * Um espaço em branco faz a pessoa achar que algo falhou. Aqui ela lê o que
 * aquela tela serve e qual é o próximo passo, na mesma letra e no mesmo lugar em
 * que o conteúdo vai aparecer.
 */
export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('max-w-prose py-4', className)}>
      <p className="font-title text-[1.4rem] leading-tight tracking-tight">{title}</p>
      <p className="text-muted-foreground mt-2">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
