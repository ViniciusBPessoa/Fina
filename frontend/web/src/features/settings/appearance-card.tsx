'use client';

import { Check, Eye, EyeOff, Monitor, Moon, Sun } from 'lucide-react';
import { usePrivacy } from '@/providers/privacy-provider';
import { useTheme } from '@/providers/theme-provider';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const THEMES = [
  { value: 'light', label: 'Claro', Icon: Sun },
  { value: 'dark', label: 'Escuro', Icon: Moon },
  { value: 'system', label: 'Do sistema', Icon: Monitor },
] as const;

/**
 * Aparência e privacidade (etapa 12).
 *
 * O tema estava escondido no fim do menu do usuário, como três botõezinhos.
 * Aqui ele ganha o lugar de uma preferência de verdade, com uma miniatura de
 * cada modo — "escuro" e "do sistema" são diferentes e a diferença precisa ser
 * dita: o do sistema acompanha o celular quando ele escurece à noite.
 *
 * As duas escolhas valem para ESTE aparelho. É o que se quer: no computador
 * de casa a pessoa vê tudo e no celular, na rua, esconde.
 */
export function AppearanceCard() {
  const { theme, setTheme } = useTheme();
  const { hidden, setHidden } = usePrivacy();

  return (
    <Card className="space-y-6">
      <div>
        <CardTitle>Aparência</CardTitle>
        <CardDescription className="mt-1">
          Vale para este aparelho. &quot;Do sistema&quot; acompanha o claro e o escuro do seu
          celular ou computador.
        </CardDescription>
      </div>

      <div role="radiogroup" aria-label="Tema" className="grid grid-cols-3 gap-3">
        {THEMES.map(({ value, label, Icon }) => {
          const active = theme === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setTheme(value)}
              className={cn(
                'group rounded-2xl border-2 p-2 text-left transition-colors',
                active ? 'border-primary' : 'border-border hover:border-input',
              )}
            >
              <ThemePreview mode={value} />
              <span className="mt-2.5 flex items-center justify-between gap-1 px-1 text-sm font-semibold">
                <span className="flex items-center gap-1.5">
                  <Icon className="size-4" aria-hidden />
                  {label}
                </span>
                {active && <Check className="text-primary-ink size-4" aria-hidden />}
              </span>
            </button>
          );
        })}
      </div>

      <div className="border-border border-t pt-5">
        <label className="flex cursor-pointer items-start justify-between gap-4">
          <span className="flex items-start gap-3">
            <span className="bg-muted grid size-10 shrink-0 place-items-center rounded-full">
              {hidden ? (
                <EyeOff className="size-5" aria-hidden />
              ) : (
                <Eye className="size-5" aria-hidden />
              )}
            </span>
            <span>
              <span className="block text-sm font-semibold">Ocultar valores neste aparelho</span>
              <span className="text-muted-foreground block text-xs leading-5">
                Os números viram tarjas até você tocar no olho do topo. Bom para abrir o Fina em
                público.
              </span>
            </span>
          </span>
          <Switch checked={hidden} onChange={setHidden} label="Ocultar valores" />
        </label>
      </div>
    </Card>
  );
}

function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative mt-1 h-7 w-12 shrink-0 rounded-full transition-colors',
        checked ? 'bg-primary' : 'bg-input',
      )}
    >
      <span
        className={cn(
          'bg-card shadow-card absolute top-1 left-1 size-5 rounded-full transition-transform',
          checked && 'translate-x-5',
        )}
      />
    </button>
  );
}

/**
 * A miniatura do tema. As cores são as do PRÓPRIO tema que ela representa,
 * e não as do tema em uso — por isso os valores fixos aqui, tirados de
 * `globals.css`: a miniatura do escuro tem que ser escura mesmo com o app
 * claro.
 */
function ThemePreview({ mode }: { mode: 'light' | 'dark' | 'system' }) {
  if (mode === 'system') {
    return (
      <span className="relative block h-16 overflow-hidden rounded-xl">
        <span className="absolute inset-0 [clip-path:polygon(0_0,100%_0,0_100%)]">
          <Mini dark={false} />
        </span>
        <span className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">
          <Mini dark />
        </span>
      </span>
    );
  }
  return (
    <span className="block h-16 overflow-hidden rounded-xl">
      <Mini dark={mode === 'dark'} />
    </span>
  );
}

function Mini({ dark }: { dark: boolean }) {
  return (
    <span
      className="flex h-full flex-col gap-1.5 p-2"
      style={{ background: dark ? '#0b0c12' : '#f5f5fa' }}
    >
      <span
        className="block h-5 rounded-md"
        style={{
          background: dark
            ? 'linear-gradient(160deg,#272b49,#373c63)'
            : 'linear-gradient(160deg,#353a5c,#4d5383)',
        }}
      />
      <span className="flex gap-1">
        <span
          className="block h-4 flex-1 rounded"
          style={{ background: dark ? '#14151d' : '#ffffff' }}
        />
        <span
          className="block h-4 flex-1 rounded"
          style={{ background: dark ? '#14151d' : '#ffffff' }}
        />
      </span>
    </span>
  );
}
