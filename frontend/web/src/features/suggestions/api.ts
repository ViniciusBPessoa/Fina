'use client';

/**
 * As sugestões (etapa 11).
 *
 * Note o que NÃO tem aqui: um `useAcceptSuggestion`. Aprovar uma recorrência é
 * `useCreatePlannedItem` com o formulário preenchido, e aprovar uma regra é
 * `useCreateRule` — os hooks que já existem. A tela monta o objeto a partir da
 * sugestão e segue o caminho normal de escrita, com a validação e a auditoria
 * que ele já tem.
 *
 * Aceitar e recusar invalidam o prefixo das sugestões porque a lista muda nos
 * dois casos: a recorrência aprovada passa a ter previsto e sai por
 * `keysWithPlannedItem`; a recusada sai pela tabela de recusas.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DismissSuggestionInput, SuggestionsResponse } from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

export function useSuggestions(wsId: string, options: { months?: number; limit?: number } = {}) {
  const params = { months: options.months ?? 13, limit: options.limit ?? 10 };

  return useQuery({
    queryKey: queryKeys.suggestionList(wsId, params),
    queryFn: () =>
      api.get<SuggestionsResponse>(
        `/workspaces/${wsId}/suggestions?months=${params.months}&limit=${params.limit}`,
      ),
    /**
     * A análise varre até 5.000 transações e agrupa tudo na memória do
     * servidor. Não é caro o suficiente para virar read model (§8.6), mas é
     * caro demais para refazer a cada foco de janela — e o resultado não muda
     * de minuto a minuto, porque depende de meses de histórico.
     */
    staleTime: 5 * 60 * 1000,
    placeholderData: (previous) => previous,
  });
}

function useSuggestionsInvalidation(wsId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.suggestions(wsId) });
  };
}

export function useDismissSuggestion(wsId: string) {
  const invalidate = useSuggestionsInvalidation(wsId);
  return useMutation({
    mutationFn: (input: DismissSuggestionInput) =>
      api.post<void>(`/workspaces/${wsId}/suggestions/dismiss`, input),
    onSuccess: () => invalidate(),
  });
}

export function useRestoreSuggestion(wsId: string) {
  const invalidate = useSuggestionsInvalidation(wsId);
  return useMutation({
    mutationFn: (input: DismissSuggestionInput) =>
      api.post<void>(`/workspaces/${wsId}/suggestions/restore`, input),
    onSuccess: () => invalidate(),
  });
}

/** Invalidar as sugestões de fora da feature, depois de criar previsto/regra. */
export function useInvalidateSuggestions(wsId: string) {
  return useSuggestionsInvalidation(wsId);
}
