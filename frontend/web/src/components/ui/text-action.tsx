import Link from 'next/link';
import { cn } from '@/lib/utils';

type Tone = 'default' | 'strong' | 'quiet' | 'warning' | 'danger';

const tones: Record<Tone, string> = {
  default: '',
  /** A resposta que quase sempre é a certa, entre outras na mesma lista. */
  strong: 'font-[650] decoration-2',
  /** O que acompanha a linha sem pedir atenção. */
  quiet: 'text-muted-foreground hover:text-foreground',
  warning: 'text-warning',
  danger: 'text-danger',
};

interface Common {
  tone?: Tone;
  size?: 'sm' | 'md';
  /** A escolhida entre alternativas: marcada, e não sublinhada. */
  current?: boolean;
  className?: string;
  children: React.ReactNode;
}

type AsLink = Common & { href: string } & Omit<React.ComponentProps<typeof Link>, keyof Common>;
type AsButton = Common & { href?: undefined } & Omit<
    React.ComponentProps<'button'>,
    keyof Common | 'href'
  >;

/**
 * A ação escrita como palavra: "Editar", "Ver o extrato", "Desfazer".
 *
 * Com `href` é um link; sem, um botão. Tem 44px de altura porque se toca, e é o
 * único lugar que decide como uma ação em texto se parece. A principal de cada
 * tela é um `Button`.
 */
export function TextAction({
  tone = 'default',
  size = 'md',
  current,
  className,
  ...props
}: AsLink | AsButton) {
  const classes = cn(
    'lk',
    size === 'sm' && 'text-sm',
    tones[tone],
    current && 'lk-quiet font-bold',
    className,
  );
  const aria = current === undefined ? undefined : current ? ('page' as const) : undefined;

  return props.href === undefined ? (
    <button type="button" aria-current={aria} {...props} className={classes} />
  ) : (
    <Link aria-current={aria} {...props} className={classes} />
  );
}
