'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleAlert, Loader2, Send } from 'lucide-react';
import { useState } from 'react';
import type { HealthResponse } from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';

type Health = HealthResponse & { pendingOutbox: number };

/**
 * Painel de fundação — ETAPA 1.
 *
 * Esta página existe para você VER a fundação funcionando, em vez de acreditar:
 * ela fala com a API pelo proxy do Next (nenhuma porta de back no browser) e o
 * botão dispara o caminho completo de escrita.
 *
 * O dashboard de verdade toma este lugar na etapa 6.
 */
export default function FoundationPage() {
  const queryClient = useQueryClient();
  const [lastEventId, setLastEventId] = useState<string | null>(null);

  const health = useQuery({
    queryKey: queryKeys.health,
    queryFn: () => api.get<Health>('/health'),
    refetchInterval: 5000,
  });

  const relay = useQuery({
    queryKey: ['relay'],
    queryFn: () => api.get<{ published: number }>('/system/relay'),
    refetchInterval: 2000,
  });

  const ping = useMutation({
    mutationFn: () => api.post<{ eventId: string }>('/system/ping', { message: 'fundação de pé' }),
    onSuccess: (data) => {
      setLastEventId(data.eventId);
      void queryClient.invalidateQueries({ queryKey: queryKeys.health });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Fundação</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Etapa 1 de 10. Ainda não há nada financeiro — o que está de pé é o caminho que todo o
          resto vai usar.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardTitle>API</CardTitle>
          <CardDescription>
            Pelo proxy do Next, em <code className="text-xs">/api/v1/health</code>
          </CardDescription>

          <div className="mt-4 space-y-2">
            {health.isPending ? (
              <Status label="consultando" state="loading" />
            ) : health.isError ? (
              <Status label="API fora do ar" state="fail" />
            ) : (
              <>
                {Object.entries(health.data.checks).map(([name, state]) => (
                  <Status key={name} label={name} state={state === 'ok' ? 'ok' : 'fail'} />
                ))}
                <p className="text-muted-foreground pt-2 text-xs">
                  versão {health.data.version} · no ar há {health.data.uptimeSeconds}s
                </p>
              </>
            )}
          </div>
        </Card>

        <Card>
          <CardTitle>Outbox → NATS → worker</CardTitle>
          <CardDescription>
            O botão grava um evento na outbox dentro de uma transação. O relay publica depois do
            commit e o worker consome.
          </CardDescription>

          <div className="mt-4 flex items-center gap-4">
            <Button onClick={() => ping.mutate()} disabled={ping.isPending}>
              {ping.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              Disparar ping
            </Button>

            <div className="text-sm">
              <span className="text-muted-foreground">publicados: </span>
              <span className="tabular font-medium">{relay.data?.published ?? '—'}</span>
              <span className="text-muted-foreground"> · na fila: </span>
              <span className="tabular font-medium">{health.data?.pendingOutbox ?? '—'}</span>
            </div>
          </div>

          {lastEventId && (
            <p className="text-muted-foreground mt-4 text-xs">
              último evento: <code className="text-xs">{lastEventId}</code>
              <br />
              o mesmo id aparece no log do worker e em{' '}
              <code className="text-xs">localhost:3002/health</code>
            </p>
          )}

          {ping.isError && (
            <p className="text-expense mt-4 text-xs">{(ping.error as Error).message}</p>
          )}
        </Card>
      </div>

      <Card>
        <CardTitle>O que vem a seguir</CardTitle>
        <CardDescription>
          Etapa 2: registro, login, sessões, workspaces, membros e convites. A partir dela esta
          página dá lugar ao login.
        </CardDescription>
      </Card>
    </div>
  );
}

function Status({ label, state }: { label: string; state: 'ok' | 'fail' | 'loading' }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      {state === 'loading' ? (
        <Loader2 className="text-muted-foreground size-4 animate-spin" />
      ) : state === 'ok' ? (
        <CheckCircle2 className="text-income size-4" />
      ) : (
        <CircleAlert className="text-expense size-4" />
      )}
      <span className="capitalize">{label}</span>
    </div>
  );
}
