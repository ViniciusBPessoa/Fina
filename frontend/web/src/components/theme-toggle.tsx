'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/providers/theme-provider';
import { cn } from '@/lib/utils';

const OPTIONS = [
  { value: 'light', label: 'Claro', Icon: Sun },
  { value: 'dark', label: 'Escuro', Icon: Moon },
  { value: 'system', label: 'Sistema', Icon: Monitor },
] as const;

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  return (
    <div className="flex items-center gap-1 rounded-md border border-border p-1" role="group">
      {OPTIONS.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => setTheme(value)}
          aria-label={label}
          aria-pressed={theme === value}
          className={cn(
            'rounded p-1.5 transition',
            theme === value
              ? 'bg-accent text-accent-foreground'
              : 'text-muted-foreground hover:bg-accent',
          )}
        >
          <Icon className="size-4" />
        </button>
      ))}
    </div>
  );
}
