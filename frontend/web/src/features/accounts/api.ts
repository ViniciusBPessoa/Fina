'use client';

import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AccountsResponse,
  BalanceHistory,
  CreateAccountInput,
  ReconcileAccountInput,
  UpdateAccountInput,
} from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

export function useAccounts(wsId: string, includeArchived = false) {
  return useQuery({
    queryKey: queryKeys.accountsList(wsId, includeArchived),
    queryFn: () =>
      api.get<AccountsResponse>(
        `/workspaces/${wsId}/accounts${includeArchived ? '?includeArchived=true' : ''}`,
      ),
  });
}

export function useBalanceHistory(wsId: string, accountId: string | null) {
  return useQuery({
    queryKey: queryKeys.balanceHistory(wsId, accountId ?? ''),
    queryFn: () =>
      api.get<BalanceHistory>(`/workspaces/${wsId}/accounts/${accountId}/balance-history`),
    enabled: Boolean(accountId),
  });
}

/** O saldo dia a dia de várias contas no mesmo período. */
export function useBalanceHistories(
  wsId: string,
  accountIds: readonly string[],
  { from, to }: { from: string; to: string },
) {
  return useQueries({
    queries: accountIds.map((accountId) => ({
      queryKey: [...queryKeys.balanceHistory(wsId, accountId), from, to],
      queryFn: () =>
        api.get<BalanceHistory>(
          `/workspaces/${wsId}/accounts/${accountId}/balance-history?from=${from}&to=${to}`,
        ),
    })),
  });
}

/**
 * Mexer em conta invalida TAMBÉM os lançamentos: arquivar uma conta muda quais
 * contas o formulário oferece, e reconciliar cria uma transação que precisa
 * aparecer na tabela.
 */
function useFinanceInvalidation(wsId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.accounts(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.transactions(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.reports(wsId) });
  };
}

export function useCreateAccount(wsId: string) {
  const invalidate = useFinanceInvalidation(wsId);
  return useMutation({
    mutationFn: (input: CreateAccountInput) =>
      api.post<{ id: string }>(`/workspaces/${wsId}/accounts`, input),
    onSuccess: invalidate,
  });
}

export function useUpdateAccount(wsId: string) {
  const invalidate = useFinanceInvalidation(wsId);
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateAccountInput }) =>
      api.patch<void>(`/workspaces/${wsId}/accounts/${id}`, input),
    onSuccess: invalidate,
  });
}

export function useArchiveAccount(wsId: string) {
  const invalidate = useFinanceInvalidation(wsId);
  return useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      api.post<void>(`/workspaces/${wsId}/accounts/${id}/archive`, { archived }),
    onSuccess: invalidate,
  });
}

export function useDeleteAccount(wsId: string) {
  const invalidate = useFinanceInvalidation(wsId);
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/workspaces/${wsId}/accounts/${id}`),
    onSuccess: invalidate,
  });
}

/** UC-037. Devolve `created: false` quando o saldo já batia. */
export function useReconcileAccount(wsId: string) {
  const invalidate = useFinanceInvalidation(wsId);
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: ReconcileAccountInput }) =>
      api.post<{ created: boolean; differenceCents: number; transactionId?: string }>(
        `/workspaces/${wsId}/accounts/${id}/reconcile`,
        input,
      ),
    onSuccess: invalidate,
  });
}
