import { cn } from '@/lib/utils';

/**
 * O logo: um "F" feito do rio. A faixa de cima é o livre, que segue inteira; a de
 * baixo se desprende e cai.
 *
 * O desenho é o mesmo em toda parte. `src/app/icon.svg` é este arquivo com
 * fundo, e os PNGs de `public/` saem dele; nenhum outro
 * lugar desenha um "F".
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" aria-hidden className={cn('size-7 shrink-0', className)}>
      <path className="fill-free" d="M2 2h24v9H2z" />
      <path fill="currentColor" d="M2 13h15v7h-7v6H2z" />
    </svg>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2.5 text-xl font-bold font-stretch-[110%]',
        className,
      )}
    >
      <Logo />
      Fina
    </span>
  );
}
