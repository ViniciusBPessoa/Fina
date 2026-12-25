'use client';

import { forwardRef } from 'react';
import { cn } from '@/lib/utils';

type Variant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg' | 'icon';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

/**
 * A ação principal é um bloco; a resposta alternativa, um contorno. As outras são
 * palavras: sublinhada quando concorre com a principal, sem sublinhado quando
 * acompanha uma linha de lista.
 */
const variants: Record<Variant, string> = {
  primary: 'bg-primary text-primary-foreground font-[650] hover:opacity-90',
  secondary: 'border-input border bg-transparent font-semibold hover:bg-accent',
  outline: 'underline decoration-1 underline-offset-[0.28em] hover:decoration-2',
  ghost: 'hover:underline hover:underline-offset-[0.28em]',
  danger: 'bg-danger text-danger-foreground font-[650] hover:opacity-90',
};

/** A palavra não tem recuo: ela alinha pela margem do texto que a cerca. */
const padding: Record<Variant, Record<Size, string>> = {
  primary: { sm: 'px-4', md: 'px-6', lg: 'px-7', icon: '' },
  secondary: { sm: 'px-4', md: 'px-5', lg: 'px-6', icon: '' },
  outline: { sm: '', md: '', lg: '', icon: '' },
  ghost: { sm: '', md: '', lg: '', icon: '' },
  danger: { sm: 'px-4', md: 'px-6', lg: 'px-7', icon: '' },
};

/** Nenhum tamanho fica abaixo de 44px, que é o alvo do dedo. */
const sizes: Record<Size, string> = {
  sm: 'min-h-target min-w-target gap-1.5 text-sm',
  md: 'min-h-control gap-2',
  lg: 'min-h-control-lg gap-2 text-lg',
  icon: 'size-target',
};

/**
 * As classes do botão, sem o botão.
 *
 * Existe para os casos em que o elemento PRECISA ser outra coisa: exportar CSV
 * é um `<a download>`, porque é o servidor que manda o `Content-Disposition`,
 * e muita ação é um `next/link`.
 */
export function buttonClass({
  variant = 'primary',
  size = 'md',
  className,
}: { variant?: Variant; size?: Size; className?: string } = {}): string {
  return cn(
    'inline-flex shrink-0 items-center justify-center rounded-control whitespace-nowrap',
    'disabled:pointer-events-none disabled:opacity-45',
    '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
    variants[variant],
    sizes[size],
    padding[variant][size],
    className,
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'primary', size = 'md', ...props },
  ref,
) {
  return <button ref={ref} className={buttonClass({ variant, size, className })} {...props} />;
});
