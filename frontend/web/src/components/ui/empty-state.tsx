import { cn } from '@/lib/utils';

/**
 * O que a tela mostra quando ainda não há nada.
 *
 * Um espaço em branco faz o usuário achar que algo falhou. Aqui ele lê o que
 * aquela tela serve e qual é o próximo passo.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'border-border flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-12 text-center',
        className,
      )}
    >
      <Icon className="text-muted-foreground size-6" />
      <p className="font-medium">{title}</p>
      <p className="text-muted-foreground max-w-sm text-sm">{description}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
