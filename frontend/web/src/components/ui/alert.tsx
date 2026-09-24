import { cn } from '@/lib/utils';

type Tone = 'error' | 'success' | 'info';

const tones: Record<Tone, string> = {
  error: 'border-expense/40 bg-expense/10 text-expense',
  success: 'border-income/40 bg-income/10 text-income',
  info: 'border-border bg-muted text-muted-foreground',
};

export function Alert({
  tone = 'info',
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { tone?: Tone }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('rounded-md border px-3 py-2 text-sm', tones[tone], className)}
      {...props}
    />
  );
}
