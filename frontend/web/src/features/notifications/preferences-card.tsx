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
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { LoadError, failedToLoad } from '@/components/ui/load-error';
import { usePreferences, useSavePreferences } from './api';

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
        <CardTitle>Avisos</CardTitle>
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
      <CardTitle>Avisos</CardTitle>
      <CardDescription className="mt-1">
        O que você quer saber, e por onde. Sem servidor de e-mail configurado, só o sino funciona —
        e o resto do sistema segue igual.
      </CardDescription>

      {saved && (
        <Alert tone="success" className="mt-4">
          Preferências salvas.
        </Alert>
      )}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-border text-muted-foreground border-b text-left">
            <tr>
              <th className="py-2 text-xs font-semibold">Aviso</th>
              <th className="w-14 py-2 text-center text-xs font-semibold sm:w-20">Sino</th>
              <th className="w-14 py-2 text-center text-xs font-semibold sm:w-20">E-mail</th>
            </tr>
          </thead>
          <tbody>
            {CONFIGURABLE_NOTIFICATION_TYPES.map((spec) => {
              const current = byType.get(spec.type);
              if (!current) return null;

              return (
                <tr key={spec.type} className="border-border border-b last:border-0">
                  <td className="py-3 pr-4">
                    <p className="font-semibold">{spec.label}</p>
                    <p className="text-muted-foreground text-xs">{spec.description}</p>
                  </td>
                  <td className="py-3 text-center">
                    <input
                      type="checkbox"
                      className="accent-primary size-4"
                      checked={current.inApp}
                      onChange={(e) => toggle(spec.type, 'inApp', e.target.checked)}
                      aria-label={`${spec.label} no sino`}
                    />
                  </td>
                  <td className="py-3 text-center">
                    <input
                      type="checkbox"
                      className="accent-primary size-4"
                      checked={current.email}
                      onChange={(e) => toggle(spec.type, 'email', e.target.checked)}
                      aria-label={`${spec.label} por e-mail`}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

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
