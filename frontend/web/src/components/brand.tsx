import { cn } from '@/lib/utils';

/**
 * O logo: um "F" feito de três linhas de uma conta escrita, com a última, a que
 * sobra, passada de marca-texto.
 *
 * O desenho é o mesmo em toda parte. `src/app/icon.svg` é este arquivo com
 * fundo, e os PNGs de `public/` saem dele; nenhum outro lugar desenha um "F".
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="9 10 46 45" aria-hidden className={cn('h-6 w-auto shrink-0', className)}>
      <path fill="var(--marker)" d="M9 37h46v16H9z" />
      <path fill="currentColor" d="M9 12h46v5H9zM9 24h33v5H9z" />
      <path fill="var(--marker-foreground)" d="M15 42.5h26v5H15z" />
    </svg>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-3 text-[1.15rem] font-[650]', className)}>
      <Logo />
      Fina
    </span>
  );
}
