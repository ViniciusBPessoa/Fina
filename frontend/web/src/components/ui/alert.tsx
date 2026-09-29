import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

type Tone = 'error' | 'success' | 'info' | 'warning';

const tones: Record<Tone, string> = {
  error: 'bg-expense-soft text-expense',
  success: 'bg-income-soft text-income',
  info: 'bg-primary-soft text-primary',
  warning: 'bg-warning-soft text-warning',
};

const icons: Record<Tone, React.ComponentType<{ className?: string }>> = {
  error: XCircle,
  success: CheckCircle2,
  info: Info,
  warning: AlertTriangle,
};

/**
 * O aviso traz o seu próprio ícone.
 *
 * Antes cada chamador desenhava o dele quando lembrava, e o resultado era que
 * metade dos avisos da aplicação era um parágrafo colorido sem nada que
 * dissesse, de relance, se aquilo era bom ou ruim. `icon={false}` desliga, para
 * o caso raro de o texto já vir com um ícone próprio no meio.
 */
export function Alert({
  tone = 'info',
  icon = true,
  className,
  children,
  ...props
}: Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & {
  tone?: Tone;
  icon?: boolean;
  children?: React.ReactNode;
}) {
  const Icon = icons[tone];

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-2.5 rounded-md px-3.5 py-3 text-sm leading-5',
        tones[tone],
        className,
      )}
      {...props}
    >
      {icon && <Icon className="mt-px size-4 shrink-0" aria-hidden />}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
