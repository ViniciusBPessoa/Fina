import { cn } from '@/lib/utils';

/** O título de uma seção da página. `h3` quando ela mora dentro de outra. */
export function SectionTitle({
  as: Heading = 'h2',
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement> & { as?: 'h2' | 'h3' }) {
  return <Heading className={cn('type-section', className)} {...props} />;
}
