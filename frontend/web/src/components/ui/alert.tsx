import { AlertTriangle, Check, X } from 'lucide-react';
import { cn } from '@/lib/utils';

type Tone = 'error' | 'success' | 'info' | 'warning';

/** Erro e atraso têm cor própria, que não é a do dinheiro. O resto é tinta. */
const tones: Record<Tone, string> = {
  error: 'text-danger',
  success: 'text-foreground',
  info: 'text-muted-foreground',
  warning: 'text-warning',
};

const icons: Partial<Record<Tone, React.ComponentType<{ className?: string }>>> = {
  error: X,
  success: Check,
  warning: AlertTriangle,
};

/**
 * Um recado no meio da tela, sem caixa.
 *
 * O sinal antes do texto não é enfeite: é o que diz "deu errado" para quem não
 * distingue as cores. `icon={false}` desliga, para o texto que já traz a
 * palavra no começo.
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
      className={cn('flex max-w-prose items-start gap-2.5 py-1', tones[tone], className)}
      {...props}
    >
      {icon && Icon && <Icon className="mt-[0.3em] size-4 shrink-0" aria-hidden />}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
