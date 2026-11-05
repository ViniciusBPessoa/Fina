'use client';

import { forwardRef } from 'react';
import { cn } from '@/lib/utils';

type Variant = 'primary' | 'outline' | 'ghost' | 'subtle' | 'danger';
type Size = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

/**
 * `hover:opacity-90` era o estado de hover do botão primário. Ele funciona em
 * qualquer cor e por isso não diz nada: o botão só desbota, como se estivesse
 * meio desligado. Agora cada variante escurece ou clareia de verdade, e o
 * primário afunda um pixel no clique — que é o retorno que a mão espera.
 */
const variants: Record<Variant, string> = {
  primary:
    'bg-primary text-primary-foreground shadow-card hover:brightness-110 active:brightness-95 active:scale-[0.98]',
  outline: 'border-input bg-card hover:bg-accent border active:scale-[0.98]',
  ghost: 'hover:bg-accent text-foreground',
  // Para ações secundárias dentro de um cartão, onde uma borda a mais seria
  // ruído: o preenchimento sozinho já separa o botão do fundo branco.
  subtle: 'bg-muted text-foreground hover:brightness-95 dark:hover:brightness-110',
  danger: 'bg-expense-vivid text-white shadow-card hover:brightness-110 active:scale-[0.98]',
};

const sizes: Record<Size, string> = {
  sm: 'h-8 gap-1.5 px-3.5 text-[0.8125rem]',
  md: 'h-10 gap-2 px-4.5 text-sm',
  lg: 'h-12 gap-2 px-6 text-[0.9375rem]',
  // Quadrados, para o botão que é só um ícone. Antes eles usavam `md` com um
  // ícone dentro e saíam retangulares, cada um com uma largura.
  icon: 'size-9.5',
  'icon-sm': 'size-8',
};

/**
 * As classes do botão, sem o botão.
 *
 * Existe para os casos em que o elemento PRECISA ser outra coisa: exportar CSV
 * é um `<a download>`, porque é o servidor que manda o `Content-Disposition`,
 * e "Novo lançamento" na barra lateral é um `next/link`. Os dois eram escritos
 * à mão com uma imitação das classes do botão, e as imitações já tinham ficado
 * para trás — o link de exportar ainda tinha a altura antiga.
 */
export function buttonClass({
  variant = 'primary',
  size = 'md',
  className,
}: { variant?: Variant; size?: Size; className?: string } = {}): string {
  return cn(
    // Pílula, como nos bancos digitais: o botão se distingue do campo (que é
    // retangular) pela forma, antes da cor.
    'inline-flex shrink-0 items-center justify-center rounded-full font-semibold whitespace-nowrap',
    'transition-[background-color,border-color,filter,transform] duration-100',
    'disabled:pointer-events-none disabled:opacity-45',
    // O ícone dentro do botão nunca encolhe nem estica quando o texto é
    // longo — sem isto um ícone ao lado de "Editar plano de poupança"
    // virava um oval.
    '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
    variants[variant],
    sizes[size],
    className,
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'primary', size = 'md', ...props },
  ref,
) {
  return <button ref={ref} className={buttonClass({ variant, size, className })} {...props} />;
});
