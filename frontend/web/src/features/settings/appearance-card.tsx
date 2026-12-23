'use client';

import { usePrivacy } from '@/providers/privacy-provider';
import { useTheme } from '@/providers/theme-provider';
import { Card, CardDescription } from '@/components/ui/card';
import { Segmented } from '@/components/ui/segmented';
import { SectionTitle } from '@/components/ui/section-title';

const THEMES = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Escuro' },
  { value: 'system', label: 'Do sistema' },
] as const;

/**
 * Aparência e privacidade (etapa 12).
 *
 * "Escuro" e "do sistema" são diferentes, e a diferença precisa ser dita: o do
 * sistema acompanha o celular quando ele escurece à noite.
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
        <SectionTitle>Aparência</SectionTitle>
        <CardDescription className="mt-1">
          Vale para este aparelho. “Do sistema” acompanha o claro e o escuro do seu celular ou
          computador.
        </CardDescription>
      </div>

      <Segmented label="Tema" value={theme} onChange={setTheme} options={THEMES} />

      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={hidden}
          onChange={(e) => setHidden(e.target.checked)}
          className="mt-1 shrink-0"
        />
        <span>
          Ocultar valores neste aparelho
          <span className="text-muted-foreground block text-sm">
            Os números viram tarjas até você desligar aqui ou em “Tudo”. Bom para abrir o Fina em
            público.
          </span>
        </span>
      </label>
    </Card>
  );
}
