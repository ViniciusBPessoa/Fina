'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ForecastComparison,
  SavingsPlan,
  SavingsPlanStatus,
  SimulationInput,
  SimulationResponse,
  UpsertSavingsPlanInput,
} from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

/**
 * Os três cenários numa requisição só (UC-090).
 *
 * O gráfico desenha as três linhas juntas; pedir uma por cenário faria o
 * servidor expandir as mesmas ocorrências três vezes.
 */
export function useForecastComparison(wsId: string, months: number, from?: string) {
  return useQuery({
    queryKey: queryKeys.forecastComparison(wsId, months, from),
    queryFn: () => {
      const params = new URLSearchParams({ months: String(months) });
      if (from) params.set('from', from);
      return api.get<ForecastComparison>(`/workspaces/${wsId}/forecast/comparison?${params}`);
    },
    // Trocar a janela não deve esvaziar o gráfico enquanto o novo recorte vem.
    placeholderData: (previous) => previous,
  });
}

export function useSavingsPlan(wsId: string) {
  return useQuery({
    queryKey: queryKeys.savingsPlan(wsId),
    queryFn: () => api.get<SavingsPlan | null>(`/workspaces/${wsId}/savings-plan`),
  });
}

export function useSavingsStatus(wsId: string, months: number) {
  return useQuery({
    queryKey: queryKeys.savingsStatus(wsId, months),
    queryFn: () =>
      api.get<SavingsPlanStatus>(`/workspaces/${wsId}/savings-plan/status?months=${months}`),
    placeholderData: (previous) => previous,
  });
}

export function useUpsertSavingsPlan(wsId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpsertSavingsPlanInput) =>
      api.put<SavingsPlan>(`/workspaces/${wsId}/savings-plan`, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.forecast(wsId) });
    },
  });
}

/**
 * UC-137: simular uma decisão contra a previsão.
 *
 * `useMutation` para uma operação de LEITURA, o que contraria o hábito e está
 * certo aqui: o gatilho é um clique em "simular", não a abertura da tela, e o
 * resultado não deve ser cacheado por chave — cada hipótese é diferente da
 * anterior e ninguém volta à mesma. Um `useQuery` com a hipótese na chave
 * encheria o cache de respostas que nunca serão reusadas.
 *
 * Nada é invalidado no sucesso: a simulação não muda nada no servidor.
 */
export function useSimulateForecast(wsId: string) {
  return useMutation({
    mutationFn: (input: SimulationInput) =>
      api.post<SimulationResponse>(`/workspaces/${wsId}/forecast/simulate`, input, {
        // Sem `Idempotency-Key`: não há criação para duplicar, e gravar uma
        // chave por simulação encheria `IdempotencyKey` de lixo.
        idempotencyKey: null,
      }),
  });
}
