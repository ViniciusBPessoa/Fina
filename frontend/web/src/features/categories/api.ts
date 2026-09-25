'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Category,
  CategoryTree,
  CreateCategoryInput,
  CreateTagInput,
  Tag,
  UpdateCategoryInput,
  UpdateTagInput,
} from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

export function useCategories(wsId: string) {
  return useQuery({
    queryKey: queryKeys.categories(wsId),
    queryFn: () => api.get<Category[]>(`/workspaces/${wsId}/categories`),
  });
}

export function useCategoryTree(wsId: string) {
  return useQuery({
    queryKey: queryKeys.categoryTree(wsId),
    queryFn: () => api.get<CategoryTree>(`/workspaces/${wsId}/categories/tree`),
  });
}

/**
 * Mudar categoria invalida os lançamentos junto: a tabela mostra o nome e a
 * cor da categoria, e renomear sem invalidar deixaria o nome velho na tela.
 */
function useCategoryInvalidation(wsId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.categories(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.transactions(wsId) });
  };
}

export function useCreateCategory(wsId: string) {
  const invalidate = useCategoryInvalidation(wsId);
  return useMutation({
    mutationFn: (input: CreateCategoryInput) =>
      api.post<{ id: string }>(`/workspaces/${wsId}/categories`, input),
    onSuccess: invalidate,
  });
}

export function useUpdateCategory(wsId: string) {
  const invalidate = useCategoryInvalidation(wsId);
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateCategoryInput }) =>
      api.patch<void>(`/workspaces/${wsId}/categories/${id}`, input),
    onSuccess: invalidate,
  });
}

/** UC-042. Sem `moveTo`, a API responde 409 com a contagem — e a tela pergunta. */
export function useDeleteCategory(wsId: string) {
  const invalidate = useCategoryInvalidation(wsId);
  return useMutation({
    mutationFn: ({ id, moveTo }: { id: string; moveTo?: string }) =>
      api.delete<{ moved: number }>(
        `/workspaces/${wsId}/categories/${id}${moveTo ? `?moveTo=${moveTo}` : ''}`,
      ),
    onSuccess: invalidate,
  });
}

// ----------------------------------------------------------------- etiquetas

export function useTags(wsId: string) {
  return useQuery({
    queryKey: queryKeys.tags(wsId),
    queryFn: () => api.get<Tag[]>(`/workspaces/${wsId}/tags`),
  });
}

function useTagInvalidation(wsId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.tags(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.transactions(wsId) });
  };
}

export function useCreateTag(wsId: string) {
  const invalidate = useTagInvalidation(wsId);
  return useMutation({
    mutationFn: (input: CreateTagInput) =>
      api.post<{ id: string }>(`/workspaces/${wsId}/tags`, input),
    onSuccess: invalidate,
  });
}

export function useUpdateTag(wsId: string) {
  const invalidate = useTagInvalidation(wsId);
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTagInput }) =>
      api.patch<void>(`/workspaces/${wsId}/tags/${id}`, input),
    onSuccess: invalidate,
  });
}

export function useDeleteTag(wsId: string) {
  const invalidate = useTagInvalidation(wsId);
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/workspaces/${wsId}/tags/${id}`),
    onSuccess: invalidate,
  });
}
