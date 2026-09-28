'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CategoryRuleListResponse,
  CommitImportResult,
  CreateImportResult,
  ImportDetail,
  ImportListResponse,
  TestCategoryRuleResult,
  UpdateImportRowsInput,
  UpsertCategoryRuleInput,
} from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

export function useImports(wsId: string) {
  return useQuery({
    queryKey: queryKeys.imports(wsId),
    queryFn: () => api.get<ImportListResponse>(`/workspaces/${wsId}/imports`),
  });
}

/**
 * A importação em andamento.
 *
 * Sem `refetchInterval`: quem faz a tela andar é o SSE (UC-108). Um polling de
 * dois segundos ao lado de um evento que chega em tempo real seria a mesma
 * informação por dois caminhos, e o mais lento venceria metade das vezes.
 */
export function useImport(wsId: string, importId: string | null) {
  return useQuery({
    queryKey: queryKeys.import(wsId, importId ?? ''),
    queryFn: () => api.get<ImportDetail>(`/workspaces/${wsId}/imports/${importId}`),
    enabled: Boolean(importId),
  });
}

function useImportInvalidation(wsId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.importsRoot(wsId) });
  };
}

/**
 * O upload vai como `multipart/form-data`, montado à mão.
 *
 * O cliente de API do Fina serializa JSON; aqui o corpo é o arquivo. E o
 * `Content-Type` NÃO é definido: o browser precisa gerar o `boundary` sozinho,
 * e passar o cabeçalho na mão quebra o parse do lado do servidor.
 */
export function useUploadImport(wsId: string) {
  const invalidate = useImportInvalidation(wsId);

  return useMutation({
    mutationFn: async (input: {
      file: File;
      accountId: string;
      source: 'OFX' | 'CSV';
      columnMapping?: unknown;
    }) => {
      const form = new FormData();
      form.append('file', input.file);
      form.append('accountId', input.accountId);
      form.append('source', input.source);
      if (input.columnMapping) form.append('columnMapping', JSON.stringify(input.columnMapping));

      return api.postForm<CreateImportResult>(`/workspaces/${wsId}/imports`, form);
    },
    onSuccess: invalidate,
  });
}

export function useUpdateImportRows(wsId: string, importId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateImportRowsInput) =>
      api.patch<{ affected: number }>(`/workspaces/${wsId}/imports/${importId}/rows`, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.import(wsId, importId) });
    },
  });
}

/**
 * Confirmar a importação mexe em tudo: saldo, extrato, orçamento, previsão,
 * relatório e — quando alguma linha casou com um previsto — o planejamento.
 */
export function useCommitImport(wsId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (importId: string) =>
      api.post<CommitImportResult>(`/workspaces/${wsId}/imports/${importId}/commit`, {}),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.workspace(wsId) });
    },
  });
}

export function useDiscardImport(wsId: string) {
  const invalidate = useImportInvalidation(wsId);
  return useMutation({
    mutationFn: (importId: string) => api.delete<void>(`/workspaces/${wsId}/imports/${importId}`),
    onSuccess: invalidate,
  });
}

// ---------------------------------------------------------------- regras

export function useRules(wsId: string) {
  return useQuery({
    queryKey: queryKeys.rules(wsId),
    queryFn: () => api.get<CategoryRuleListResponse>(`/workspaces/${wsId}/rules`),
  });
}

function useRulesInvalidation(wsId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.rules(wsId) });
  };
}

export function useCreateRule(wsId: string) {
  const invalidate = useRulesInvalidation(wsId);
  return useMutation({
    mutationFn: (input: UpsertCategoryRuleInput) =>
      api.post<{ id: string }>(`/workspaces/${wsId}/rules`, input),
    onSuccess: invalidate,
  });
}

export function useDeleteRule(wsId: string) {
  const invalidate = useRulesInvalidation(wsId);
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/workspaces/${wsId}/rules/${id}`),
    onSuccess: invalidate,
  });
}

export function useTestRule(wsId: string) {
  return useMutation({
    mutationFn: (pattern: string) =>
      api.post<TestCategoryRuleResult>(`/workspaces/${wsId}/rules/test`, { pattern }),
  });
}
