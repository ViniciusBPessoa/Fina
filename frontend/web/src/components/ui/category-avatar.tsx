import { categoryIcon } from '@/lib/category-icons';
import { cn } from '@/lib/utils';

/**
 * O círculo com o ícone da categoria, à esquerda de cada linha do extrato.
 *
 * Entrada ganha o fundo de entrada; o resto, o cinza neutro. Pintar cada
 * categoria de uma cor viraria um arco-íris em que nenhuma cor quer dizer
 * nada — a cor aqui é só de dinheiro, como no resto do app.
 */
export function CategoryAvatar({
  name,
  type,
  size = 'md',
  className,
}: {
  name: string | null | undefined;
  type?: 'INCOME' | 'EXPENSE' | 'TRANSFER';
  size?: 'sm' | 'md';
  className?: string;
}) {
  const Icon = categoryIcon(name, type);
  return (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center rounded-full',
        size === 'sm' ? 'size-8' : 'size-10',
        type === 'INCOME' ? 'bg-income-soft text-income' : 'bg-muted text-foreground',
        className,
      )}
    >
      <Icon className={size === 'sm' ? 'size-4' : 'size-[1.125rem]'} />
    </span>
  );
}
