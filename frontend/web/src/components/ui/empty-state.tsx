import { cn } from '@/lib/utils';

/**
 * O que a tela mostra quando ainda não há nada.
 *
 * Um espaço em branco faz o usuário achar que algo falhou. Aqui ele lê o que
 * aquela tela serve e qual é o próximo passo.
 *
 * O ícone ganhou um disco atrás. Solto, um traço cinza de 24px no meio de uma
 * área vazia parecia sujeira na tela, não ilustração — e a caixa tracejada em
 * volta dizia "arraste algo aqui", que não é o que se quer dizer.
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
  description: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center gap-1.5 px-6 py-14 text-center', className)}>
      <div className="bg-muted text-muted-foreground mb-2 flex size-12 items-center justify-center rounded-full">
        <Icon className="size-5" />
      </div>
      <p className="font-semibold">{title}</p>
      <p className="text-muted-foreground max-w-sm text-sm leading-5">{description}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
