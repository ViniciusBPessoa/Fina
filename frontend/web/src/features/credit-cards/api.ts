'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateInstallmentsInput,
  CreditCard,
  CreditCardListResponse,
  InstallmentsChangeResult,
  InstallmentsResult,
  InvoiceDetail,
  InvoiceListResponse,
  PayInvoiceInput,
  PayInvoiceResult,
  UpdateInstallmentsInput,
} from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

export function useCreditCards(wsId: string) {
  return useQuery({
    queryKey: queryKeys.creditCards(wsId),
    queryFn: () => api.get<CreditCardListResponse>(`/workspaces/${wsId}/credit-cards`),
  });
}

export function useCreditCard(wsId: string, accountId: string) {
  return useQuery({
    queryKey: queryKeys.creditCard(wsId, accountId),
    queryFn: () => api.get<CreditCard>(`/workspaces/${wsId}/credit-cards/${accountId}`),
    enabled: accountId.length > 0,
  });
}

export function useInvoices(wsId: string, accountId: string) {
  return useQuery({
    queryKey: queryKeys.invoices(wsId, accountId),
    // A API corta a lista pelas MAIS DISTANTES, e o padrão é doze: com uma
    // compra em doze vezes ou mais, a fatura atual ficava fora da lista.
    queryFn: () =>
      api.get<InvoiceListResponse>(
        `/workspaces/${wsId}/credit-cards/${accountId}/invoices?limit=36`,
      ),
    enabled: accountId.length > 0,
  });
}

export function useInvoice(wsId: string, invoiceId: string | null) {
  return useQuery({
    queryKey: queryKeys.invoice(wsId, invoiceId ?? ''),
    queryFn: () => api.get<InvoiceDetail>(`/workspaces/${wsId}/invoices/${invoiceId}`),
    enabled: Boolean(invoiceId),
  });
}

/**
 * Mexer em fatura derruba MUITO cache, e de propósito.
 *
 * Um pagamento muda a fatura, a seguinte (pelo saldo anterior), o limite do
 * cartão, o saldo da conta que pagou, a previsão e os relatórios. Invalidar só
 * a fatura deixaria o limite do cartão mostrando um número que já não vale —
 * e é justamente o número que a pessoa foi conferir.
 */
function useCardInvalidation(wsId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.cards(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.accounts(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.transactions(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.forecast(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.reports(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.budgets(wsId) });
  };
}

export function usePayInvoice(wsId: string) {
  const invalidate = useCardInvalidation(wsId);
  return useMutation({
    mutationFn: ({ invoiceId, input }: { invoiceId: string; input: PayInvoiceInput }) =>
      api.post<PayInvoiceResult>(`/workspaces/${wsId}/invoices/${invoiceId}/pay`, input),
    onSuccess: invalidate,
  });
}

export function useRemovePayment(wsId: string) {
  const invalidate = useCardInvalidation(wsId);
  return useMutation({
    mutationFn: ({ invoiceId, txId }: { invoiceId: string; txId: string }) =>
      api.delete<void>(`/workspaces/${wsId}/invoices/${invoiceId}/payments/${txId}`),
    onSuccess: invalidate,
  });
}

export function useCreateInstallments(wsId: string) {
  const invalidate = useCardInvalidation(wsId);
  return useMutation({
    mutationFn: (input: CreateInstallmentsInput) =>
      api.post<InstallmentsResult>(`/workspaces/${wsId}/installments`, input),
    onSuccess: invalidate,
  });
}

export function useUpdateInstallments(wsId: string) {
  const invalidate = useCardInvalidation(wsId);
  return useMutation({
    mutationFn: ({ groupId, input }: { groupId: string; input: UpdateInstallmentsInput }) => {
      const { from, ...body } = input;
      const query = from ? `?from=${from}` : '';
      return api.patch<InstallmentsChangeResult>(
        `/workspaces/${wsId}/installments/${groupId}${query}`,
        body,
      );
    },
    onSuccess: invalidate,
  });
}

export function useCancelInstallments(wsId: string) {
  const invalidate = useCardInvalidation(wsId);
  return useMutation({
    mutationFn: (groupId: string) =>
      api.delete<InstallmentsChangeResult>(`/workspaces/${wsId}/installments/${groupId}`),
    onSuccess: invalidate,
  });
}
