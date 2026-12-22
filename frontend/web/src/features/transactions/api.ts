'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AuditEntry,
  BulkResult,
  BulkTransactionInput,
  CreateTransactionInput,
  Paginated,
  Transaction,
  TransactionFilter,
  TransactionSummary,
  UpdateTransactionInput,
} from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

export interface TransactionListResponse extends Paginated<Transaction> {
  summary: TransactionSummary;
}

/** Só o que está definido vira query string: filtro vazio não polui a URL. */
function toQueryString(filter: Partial<TransactionFilter>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

export function useTransactions(
  wsId: string,
  filter: Partial<TransactionFilter>,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    enabled: options.enabled ?? true,
    queryKey: queryKeys.transactionList(wsId, filter),
    queryFn: () =>
      api.get<TransactionListResponse>(`/workspaces/${wsId}/transactions${toQueryString(filter)}`),
    // A tabela pisca menos ao trocar de página ou de filtro se os dados
    // anteriores ficam na tela enquanto os novos chegam.
    placeholderData: (previous) => previous,
  });
}

export function useTransactionHistory(wsId: string, transactionId: string | null) {
  return useQuery({
    queryKey: queryKeys.transactionHistory(wsId, transactionId ?? ''),
    queryFn: () =>
      api.get<AuditEntry[]>(`/workspaces/${wsId}/transactions/${transactionId}/history`),
    enabled: Boolean(transactionId),
  });
}

/**
 * Toda escrita de lançamento mexe em saldo, então as contas entram na
 * invalidação junto. É a mesma razão pela qual o saldo não é gravado (§8.6):
 * ele é derivado, e quem muda a origem precisa invalidar o derivado.
 */
function useTransactionInvalidation(wsId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.transactions(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.accounts(wsId) });
    // O livre até o fim do mês e o cartão mudam na hora. O SSE também os
    // invalida, mas depende do worker, e a tela que acabou de salvar não espera.
    void queryClient.invalidateQueries({ queryKey: queryKeys.reports(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.cards(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.planned(wsId) });
  };
}

export function useCreateTransaction(wsId: string) {
  const invalidate = useTransactionInvalidation(wsId);
  return useMutation({
    mutationFn: (input: CreateTransactionInput) =>
      api.post<Transaction>(`/workspaces/${wsId}/transactions`, input),
    onSuccess: invalidate,
  });
}

export function useUpdateTransaction(wsId: string) {
  const invalidate = useTransactionInvalidation(wsId);
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTransactionInput }) =>
      api.patch<Transaction>(`/workspaces/${wsId}/transactions/${id}`, input),
    onSuccess: invalidate,
  });
}

export function useDeleteTransaction(wsId: string) {
  const invalidate = useTransactionInvalidation(wsId);
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/workspaces/${wsId}/transactions/${id}`),
    onSuccess: invalidate,
  });
}

export function useRestoreTransaction(wsId: string) {
  const invalidate = useTransactionInvalidation(wsId);
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Transaction>(`/workspaces/${wsId}/transactions/${id}/restore`),
    onSuccess: invalidate,
  });
}

export function useDuplicateTransaction(wsId: string) {
  const invalidate = useTransactionInvalidation(wsId);
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Transaction>(`/workspaces/${wsId}/transactions/${id}/duplicate`),
    onSuccess: invalidate,
  });
}

/** UC-054. */
export function useBulkTransactions(wsId: string) {
  const invalidate = useTransactionInvalidation(wsId);
  return useMutation({
    mutationFn: (input: BulkTransactionInput) =>
      api.post<BulkResult>(`/workspaces/${wsId}/transactions/bulk`, input),
    onSuccess: invalidate,
  });
}
