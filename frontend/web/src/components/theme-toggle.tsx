'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/providers/theme-provider';
import { cn } from '@/lib/utils';

const OPTIONS = [
  { value: 'light', label: 'Claro', Icon: Sun },
  { value: 'dark', label: 'Escuro', Icon: Moon },
  { value: 'system', label: 'Sistema', Icon: Monitor },
] as const;

/**
 * A escolha do tema.
 *
 * Saiu do cabeçalho e entrou no menu do usuário. Três botões numa caixa com
 * borda ocupavam a metade do canto superior direito para uma preferência que
 * se ajusta uma vez e não se toca mais — enquanto o sino, que é o que muda
 * todo dia, disputava espaço com eles. No menu ele fica ao lado das outras
 * coisas da conta, que é onde a pessoa vai procurar.
 *
 * Continua sendo três alvos visíveis, e não um botão que alterna: com o
 * alternador não dá para saber se "escuro" está fixo ou se é o sistema que
 * está escuro agora — e essa é justamente a diferença entre as opções.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();

  return (
    <div
      className={cn('bg-muted flex items-center gap-0.5 rounded-full p-1', className)}
      role="group"
      aria-label="Tema"
    >
      {OPTIONS.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => setTheme(value)}
          aria-label={label}
          aria-pressed={theme === value}
          title={label}
          className={cn(
            'flex h-7 flex-1 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-colors',
            theme === value
              ? 'bg-card text-foreground shadow-card'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon className="size-3.5" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}
