'use client';

import { useQuery } from '@tanstack/react-query';
import type {
  ByCategoryResponse,
  ByNatureResponse,
  NetWorthResponse,
  SavingsRateResponse,
  SummaryResponse,
} from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

/** UC-117: o painel inteiro numa chamada só. */
export function useSummary(wsId: string, month: string) {
  return useQuery({
    queryKey: queryKeys.report(wsId, 'summary', { month }),
    queryFn: () => api.get<SummaryResponse>(`/workspaces/${wsId}/reports/summary?month=${month}`),
    placeholderData: (previous) => previous,
  });
}

export function useByCategory(wsId: string, month: string, parentId?: string) {
  return useQuery({
    queryKey: queryKeys.report(wsId, 'by-category', { month, parentId }),
    queryFn: () => {
      const params = new URLSearchParams({ month, type: 'EXPENSE' });
      if (parentId) params.set('parentId', parentId);
      return api.get<ByCategoryResponse>(`/workspaces/${wsId}/reports/by-category?${params}`);
    },
    placeholderData: (previous) => previous,
  });
}

export function useByNature(wsId: string, month: string) {
  return useQuery({
    queryKey: queryKeys.report(wsId, 'by-nature', { month }),
    queryFn: () =>
      api.get<ByNatureResponse>(`/workspaces/${wsId}/reports/by-nature?month=${month}`),
  });
}

export function useNetWorth(wsId: string, months: number) {
  return useQuery({
    queryKey: queryKeys.report(wsId, 'net-worth', { months }),
    queryFn: () =>
      api.get<NetWorthResponse>(`/workspaces/${wsId}/reports/net-worth?months=${months}`),
  });
}

export function useSavingsRate(wsId: string, months: number) {
  return useQuery({
    queryKey: queryKeys.report(wsId, 'savings-rate', { months }),
    queryFn: () =>
      api.get<SavingsRateResponse>(`/workspaces/${wsId}/reports/savings-rate?months=${months}`),
  });
}

/**
 * O link de export.
 *
 * Um `<a href>` e não `fetch`: o browser precisa receber o
 * `Content-Disposition` para baixar o arquivo, e um fetch traria o CSV para a
 * memória do JavaScript sem nunca virar arquivo.
 */
export function exportUrl(wsId: string, params: Record<string, string>): string {
  return `/api/v1/workspaces/${wsId}/reports/export.csv?${new URLSearchParams(params)}`;
}
