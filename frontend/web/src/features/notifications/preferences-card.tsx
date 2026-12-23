'use client';

/**
 * UC-125 — as preferências, por tipo e por canal.
 *
 * Os dois interruptores são INDEPENDENTES: desligar o e-mail não desliga o
 * sino. É o critério de aceite da etapa, e a razão é prática — quase todo
 * mundo quer o aviso na tela e quase ninguém quer mais e-mail.
 *
 * Só aparecem os tipos configuráveis e já existentes: o catálogo em
 * `@fina/contracts` traz os de cartão e importação, que só disparam nas etapas
 * 8 e 9, e oferecer um interruptor que não muda nada seria mentir.
 */

import { useEffect, useState } from 'react';
import { CONFIGURABLE_NOTIFICATION_TYPES, type ResolvedPreference } from '@fina/contracts';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription } from '@/components/ui/card';
import { LoadError, failedToLoad } from '@/components/ui/load-error';
import { usePreferences, useSavePreferences } from './api';
import { SectionTitle } from '@/components/ui/section-title';

export function NotificationPreferencesCard() {
  const preferences = usePreferences();
  const save = useSavePreferences();

  const [draft, setDraft] = useState<ResolvedPreference[] | null>(null);
  const [saved, setSaved] = useState(false);

  // O rascunho nasce do servidor, e só uma vez: recarregar a cada resposta
  // apagaria o que a pessoa acabou de marcar e ainda não salvou.
  useEffect(() => {
    if (preferences.data && draft === null) setDraft(preferences.data.preferences);
  }, [preferences.data, draft]);

  if (!draft) {
    return (
      <Card>
        <SectionTitle>Avisos</SectionTitle>
        {failedToLoad(preferences) ? (
          <LoadError queries={[preferences]} what="os avisos" className="mt-4" />
        ) : (
          <CardDescription className="mt-1">Carregando…</CardDescription>
        )}
      </Card>
    );
  }

  const byType = new Map(draft.map((p) => [p.type, p]));

  const toggle = (type: string, channel: 'inApp' | 'email', value: boolean) => {
    setSaved(false);
    setDraft((current) =>
      (current ?? []).map((p) => (p.type === type ? { ...p, [channel]: value } : p)),
    );
  };

  return (
    <Card>
      <SectionTitle>Avisos</SectionTitle>
      <CardDescription className="mt-1">
        O que você quer saber, e por onde. Sem servidor de e-mail configurado, o Fina avisa só aqui
        dentro, e o resto segue igual.
      </CardDescription>

      {saved && (
        <Alert tone="success" className="mt-4">
          Preferências salvas.
        </Alert>
      )}

      <table className="mt-4 w-full">
        <thead className="text-muted-foreground text-left text-sm">
          <tr>
            <th className="border-foreground border-b py-2 font-normal">Aviso</th>
            <th className="border-foreground w-20 border-b py-2 text-center font-normal">
              No Fina
            </th>
            <th className="border-foreground w-20 border-b py-2 text-center font-normal">E-mail</th>
          </tr>
        </thead>
        <tbody>
          {CONFIGURABLE_NOTIFICATION_TYPES.map((spec) => {
            const current = byType.get(spec.type);
            if (!current) return null;

            return (
              <tr key={spec.type} className="align-top">
                <td className="py-3 pr-4">
                  <p>{spec.label}</p>
                  <p className="text-muted-foreground text-sm">{spec.description}</p>
                </td>
                {(
                  [
                    ['inApp', 'no Fina'],
                    ['email', 'por e-mail'],
                  ] as const
                ).map(([channel, where]) => (
                  <td key={channel} className="py-1.5 text-center">
                    <label className="inline-grid size-target cursor-pointer place-items-center">
                      <input
                        type="checkbox"
                        checked={current[channel]}
                        onChange={(e) => toggle(spec.type, channel, e.target.checked)}
                        aria-label={`${spec.label} ${where}`}
                      />
                    </label>
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="mt-4">
        <Button
          disabled={save.isPending}
          onClick={async () => {
            await save.mutateAsync(draft);
            setSaved(true);
          }}
        >
          {save.isPending ? 'Salvando…' : 'Salvar avisos'}
        </Button>
      </div>
    </Card>
  );
}
