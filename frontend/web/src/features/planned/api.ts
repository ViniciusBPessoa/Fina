'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ConfirmOccurrenceInput,
  CreatePlannedItemInput,
  LinkOccurrenceInput,
  OccurrencesResponse,
  OverdueOccurrencesResponse,
  PlannedItem,
  PlannedItemsResponse,
  PlannedVsActual,
  Transaction,
  UpdatePlannedItemInput,
  UpsertOverridesInput,
} from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

export function usePlannedItems(wsId: string, includeInactive = false) {
  return useQuery({
    queryKey: queryKeys.plannedItems(wsId, includeInactive),
    queryFn: () =>
      api.get<PlannedItemsResponse>(
        `/workspaces/${wsId}/planned-items${includeInactive ? '?includeInactive=true' : ''}`,
      ),
  });
}

export function useOccurrences(wsId: string, range: { from: string; to: string }) {
  return useQuery({
    queryKey: queryKeys.plannedOccurrences(wsId, range),
    queryFn: () =>
      api.get<OccurrencesResponse>(
        `/workspaces/${wsId}/planned-occurrences?from=${range.from}&to=${range.to}`,
      ),
    // A grade pisca menos ao navegar entre meses se o recorte anterior fica na
    // tela enquanto o novo chega.
    placeholderData: (previous) => previous,
  });
}

export function usePlannedVsActual(wsId: string, month: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.plannedVsActual(wsId, month),
    queryFn: () =>
      api.get<PlannedVsActual>(`/workspaces/${wsId}/forecast/planned-vs-actual?month=${month}`),
    enabled,
  });
}

/**
 * Toda escrita de planejamento invalida o prefixo `planned` inteiro — e as
 * contas e lançamentos junto quando cria transação.
 *
 * O motivo de não ser mais fino: confirmar uma ocorrência muda a lista de
 * itens (`realizedCount`), a grade (a ocorrência vira REALIZED), o relatório e
 * o saldo. Invalidar seletivamente cada um seria quatro chances de esquecer um.
 */
function usePlannedInvalidation(wsId: string) {
  const queryClient = useQueryClient();
  return (touchesMoney = false) => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.planned(wsId) });
    // Todo previsto até o fim do mês entra na conta do livre.
    void queryClient.invalidateQueries({ queryKey: queryKeys.reports(wsId) });
    // A faixa no pé da grade e a frase do mês saem da previsão.
    void queryClient.invalidateQueries({ queryKey: queryKeys.forecast(wsId) });
    if (touchesMoney) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.transactions(wsId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.accounts(wsId) });
    }
  };
}

export function useCreatePlannedItem(wsId: string) {
  const invalidate = usePlannedInvalidation(wsId);
  return useMutation({
    mutationFn: (input: CreatePlannedItemInput) =>
      api.post<PlannedItem>(`/workspaces/${wsId}/planned-items`, input),
    onSuccess: () => invalidate(),
  });
}

export function useUpdatePlannedItem(wsId: string) {
  const invalidate = usePlannedInvalidation(wsId);
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdatePlannedItemInput }) =>
      api.patch<PlannedItem>(`/workspaces/${wsId}/planned-items/${id}`, input),
    onSuccess: () => invalidate(),
  });
}

export function usePausePlannedItem(wsId: string) {
  const invalidate = usePlannedInvalidation(wsId);
  return useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      api.post<PlannedItem>(`/workspaces/${wsId}/planned-items/${id}/pause`, { active }),
    onSuccess: () => invalidate(),
  });
}

export function useDeletePlannedItem(wsId: string) {
  const invalidate = usePlannedInvalidation(wsId);
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/workspaces/${wsId}/planned-items/${id}`),
    onSuccess: () => invalidate(),
  });
}

/** UC-078, UC-083, UC-084, UC-085 — as quatro ações da grade. */
export function useUpsertOverrides(wsId: string) {
  const invalidate = usePlannedInvalidation(wsId);
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpsertOverridesInput }) =>
      api.put<{ saved: number; cleared: number }>(
        `/workspaces/${wsId}/planned-items/${id}/overrides`,
        input,
      ),
    onSuccess: () => invalidate(),
  });
}

/** UC-082 — cria transação, então mexe em dinheiro. */
export function useConfirmOccurrence(wsId: string) {
  const invalidate = usePlannedInvalidation(wsId);
  return useMutation({
    mutationFn: (input: ConfirmOccurrenceInput) =>
      api.post<Transaction>(`/workspaces/${wsId}/planned-occurrences/confirm`, input),
    onSuccess: () => invalidate(true),
  });
}

/** UC-143: as saídas que passaram da data, com os lançamentos que parecem ser cada uma. */
export function useOverdueOccurrences(wsId: string) {
  return useQuery({
    queryKey: queryKeys.plannedOverdue(wsId),
    queryFn: () =>
      api.get<OverdueOccurrencesResponse>(`/workspaces/${wsId}/planned-occurrences/overdue`),
  });
}

/** UC-142: "já lancei". Não cria lançamento: aponta o que existe para o previsto. */
export function useLinkOccurrence(wsId: string) {
  const invalidate = usePlannedInvalidation(wsId);
  return useMutation({
    mutationFn: (input: LinkOccurrenceInput) =>
      api.post<Transaction>(`/workspaces/${wsId}/planned-occurrences/link`, input),
    onSuccess: () => invalidate(true),
  });
}

/** Desfaz o vínculo e mantém o lançamento. */
export function useUnlinkOccurrence(wsId: string) {
  const invalidate = usePlannedInvalidation(wsId);
  return useMutation({
    mutationFn: (transactionId: string) =>
      api.delete<Transaction>(`/workspaces/${wsId}/planned-occurrences/link/${transactionId}`),
    onSuccess: () => invalidate(true),
  });
}
