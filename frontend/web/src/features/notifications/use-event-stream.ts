'use client';

/**
 * UC-126 e UC-127 — a tela que se atualiza sozinha.
 *
 * O MAPA de evento para chaves de query mora aqui, no front, e não no
 * servidor. É deliberado (§11): as chaves são uma invenção do cliente, e se o
 * servidor precisasse conhecê-las, toda chave nova exigiria mexer na API. O
 * servidor manda o `subject` inteiro; quem sabe o que fazer com ele é quem tem
 * o cache.
 *
 * Na RECONEXÃO tudo é invalidado, não só o que chegou. Enquanto a conexão
 * esteve caída os eventos se perderam — de propósito (§9.4) — então não há
 * como saber o que mudou. Refazer tudo é a única resposta correta, e é barata
 * porque só as queries montadas na tela são refeitas.
 */

import { useEffect, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { StreamMessage } from '@fina/contracts';
import { queryKeys } from '@/lib/query-keys';

/** `fina.ws.<id>.goal.completed` → `goal.completed`. */
function shortSubject(subject: string): string {
  const parts = subject.split('.');
  if (parts[1] === 'sys') return parts.slice(2).join('.');
  return parts.slice(3).join('.');
}

/**
 * Que prefixos de cache cada evento derruba.
 *
 * Grosso de propósito: `transaction.created` invalida contas, lançamentos,
 * planejamento e previsão, porque um lançamento muda os quatro. Invalidação
 * fina exigiria saber qual filtro está montado na tela, e errar por falta é
 * pior que por excesso — o excesso custa uma requisição, a falta mostra número
 * velho.
 */
function keysFor(
  subject: string,
  wsId: string | null,
  queryClient: QueryClient,
): readonly (readonly unknown[])[] {
  const ws = wsId ?? '';

  switch (subject) {
    case 'transaction.created':
    case 'transaction.updated':
    case 'transaction.deleted':
      return [
        queryKeys.accounts(ws),
        queryKeys.transactions(ws),
        queryKeys.planned(ws),
        queryKeys.forecast(ws),
        queryKeys.budgets(ws),
        queryKeys.reports(ws),
        // Uma compra é um lançamento E uma linha de fatura: sem isto, a aba
        // aberta na fatura continuaria mostrando o total de antes da compra.
        queryKeys.cards(ws),
      ];

    case 'planned.item_changed':
    case 'planned.occurrence_confirmed':
      return [
        queryKeys.planned(ws),
        queryKeys.forecast(ws),
        queryKeys.accounts(ws),
        queryKeys.transactions(ws),
        queryKeys.goals(ws),
        queryKeys.reports(ws),
      ];

    case 'goal.completed':
      return [queryKeys.goals(ws), queryKeys.forecast(ws)];

    case 'invoice.closed':
      return [queryKeys.cards(ws), queryKeys.accounts(ws), queryKeys.forecast(ws)];

    case 'invoice.due_soon':
      return [queryKeys.cards(ws)];

    /**
     * A barra de progresso. Invalida SÓ a importação — não o espaço inteiro.
     *
     * Este evento chega dezenas de vezes por importação, de propósito. Um
     * `invalidateQueries` largo aqui refaria todas as queries da tela a cada
     * bloco de 25 linhas.
     */
    case 'import.progress':
    case 'import.ready_for_review':
    case 'import.failed':
      return [queryKeys.importsRoot(ws)];

    case 'import.committed':
      return [
        queryKeys.importsRoot(ws),
        queryKeys.accounts(ws),
        queryKeys.transactions(ws),
        queryKeys.planned(ws),
        queryKeys.forecast(ws),
        queryKeys.budgets(ws),
        queryKeys.reports(ws),
        queryKeys.cards(ws),
      ];

    case 'budget.threshold_reached':
      return [queryKeys.budgets(ws), queryKeys.reports(ws)];

    case 'forecast.negative_balance':
    case 'forecast.savings_at_risk':
      return [queryKeys.forecast(ws)];

    case 'notification.created':
      return [queryKeys.notifications()];

    default:
      // Evento que o front ainda não usa. Não invalidar nada é o certo:
      // invalidar "por via das dúvidas" faria cada evento novo do backend
      // provocar uma enxurrada de requisições sem motivo.
      void queryClient;
      return [];
  }
}

const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;

export function useEventStream(enabled: boolean): void {
  const queryClient = useQueryClient();
  // Refs porque o efeito não pode reconectar a cada render: uma conexão SSE
  // por aba, e só.
  const retry = useRef(FIRST_RETRY_MS);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const source = useRef<EventSource | null>(null);
  const everConnected = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;

    const connect = () => {
      if (disposed) return;

      const es = new EventSource('/api/v1/events/stream', { withCredentials: true });
      source.current = es;

      es.addEventListener('open', () => {
        // Só é RE-conexão a partir da segunda vez; na primeira as queries
        // acabaram de ser montadas e refazê-las seria duplicar tudo.
        if (everConnected.current) void queryClient.invalidateQueries();
        everConnected.current = true;
        retry.current = FIRST_RETRY_MS;
      });

      es.addEventListener('event', (raw) => {
        try {
          const message = JSON.parse((raw as MessageEvent<string>).data) as StreamMessage;
          for (const key of keysFor(
            shortSubject(message.subject),
            message.workspaceId,
            queryClient,
          )) {
            void queryClient.invalidateQueries({ queryKey: key });
          }
        } catch {
          // Mensagem ilegível não pode derrubar o fluxo inteiro.
        }
      });

      es.addEventListener('error', () => {
        es.close();
        source.current = null;
        if (disposed) return;

        // Backoff com teto: reconectar de 1 s para sempre transformaria uma
        // API fora do ar numa enxurrada vinda de cada aba aberta.
        timer.current = setTimeout(connect, retry.current);
        retry.current = Math.min(retry.current * 2, MAX_RETRY_MS);
      });
    };

    connect();

    return () => {
      disposed = true;
      if (timer.current) clearTimeout(timer.current);
      source.current?.close();
      source.current = null;
    };
  }, [enabled, queryClient]);
}
