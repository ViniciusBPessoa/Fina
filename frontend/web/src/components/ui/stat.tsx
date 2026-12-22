import { cn } from '@/lib/utils';

/**
 * Um número com nome — patrimônio, entrou no mês, saldo do período.
 *
 * O número não tem tom: quem diz a direção é o sinal, que vem no `<Money
 * signed>` de quem chama, e entrada já traz a cor dela. Pintar um saldo de
 * vermelho por ser negativo repetiria o "−" que está escrito.
 */
export function Stat({
  label,
  value,
  hint,
  size = 'md',
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  size?: 'md' | 'lg';
  className?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <p className="text-muted-foreground text-sm">{label}</p>
      <p
        className={cn(
          'font-title tracking-tight',
          size === 'lg' ? 'text-[2rem] leading-tight' : 'text-[1.4rem] leading-snug',
        )}
      >
        {value}
      </p>
      {hint && <div className="text-muted-foreground mt-0.5 text-sm">{hint}</div>}
    </div>
  );
}
