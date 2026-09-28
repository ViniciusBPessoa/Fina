'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  BudgetsResponse,
  CopyBudgetsInput,
  CopyBudgetsResult,
  UpsertBudgetsInput,
} from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

export function useBudgets(wsId: string, month: string) {
  return useQuery({
    queryKey: queryKeys.budgetsByMonth(wsId, month),
    queryFn: () => api.get<BudgetsResponse>(`/workspaces/${wsId}/budgets?month=${month}`),
    placeholderData: (previous) => previous,
  });
}

/**
 * Gravar orçamento invalida também os relatórios: o painel mostra os
 * orçamentos, e deixá-lo com o limite antigo faria a mesma tela discordar de
 * si mesma ao navegar.
 */
function useBudgetsInvalidation(wsId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.budgets(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.reports(wsId) });
  };
}

export function useSaveBudgets(wsId: string) {
  const invalidate = useBudgetsInvalidation(wsId);
  return useMutation({
    mutationFn: (input: UpsertBudgetsInput) => api.put<void>(`/workspaces/${wsId}/budgets`, input),
    onSuccess: invalidate,
  });
}

export function useCopyBudgets(wsId: string) {
  const invalidate = useBudgetsInvalidation(wsId);
  return useMutation({
    mutationFn: (input: CopyBudgetsInput) =>
      api.post<CopyBudgetsResult>(`/workspaces/${wsId}/budgets/copy`, input),
    onSuccess: invalidate,
  });
}
