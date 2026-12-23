import { cn } from '@/lib/utils';

/** Quanto da tela o conteúdo ocupa. As medidas moram em `globals.css`. */
const widths = {
  form: 'max-w-form',
  settings: 'max-w-settings',
  short: 'max-w-short',
  read: 'max-w-read',
  chart: 'max-w-chart',
  list: 'max-w-list',
  wide: 'max-w-wide',
} as const;

/** A moldura de uma tela: a largura dela, e nada mais. O vão entre seções é de quem usa. */
export function Page({
  width = 'read',
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { width?: keyof typeof widths }) {
  return <div className={cn('mx-auto', widths[width], className)} {...props} />;
}
