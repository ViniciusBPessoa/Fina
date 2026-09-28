'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdminSettings,
  AdminSystemHealth,
  AdminUserListResponse,
  DlqListResponse,
  DlqReplayResult,
  ResetLinkResult,
} from '@fina/contracts';
import { api } from '@/lib/api-client';

/**
 * As chaves do admin ficam fora de `queryKeys`: elas não pertencem a workspace
 * nenhum, e enfiá-las na hierarquia `['workspaces', wsId, …]` faria trocar de
 * espaço invalidar a lista de usuários do sistema.
 */
const adminKeys = {
  users: ['admin', 'users'] as const,
  settings: ['admin', 'settings'] as const,
  system: ['admin', 'system'] as const,
  dlq: ['admin', 'dlq'] as const,
};

export function useAdminUsers() {
  return useQuery({
    queryKey: adminKeys.users,
    queryFn: () => api.get<AdminUserListResponse>('/admin/users'),
  });
}

export function useAdminSettings() {
  return useQuery({
    queryKey: adminKeys.settings,
    queryFn: () => api.get<AdminSettings>('/admin/settings'),
  });
}

/** O painel de saúde se atualiza sozinho: é o que ele existe para mostrar. */
export function useSystemHealth() {
  return useQuery({
    queryKey: adminKeys.system,
    queryFn: () => api.get<AdminSystemHealth>('/admin/system'),
    refetchInterval: 15_000,
  });
}

export function useDlq() {
  return useQuery({
    queryKey: adminKeys.dlq,
    queryFn: () => api.get<DlqListResponse>('/admin/dlq'),
  });
}

export function useSetUserActive() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api.patch<{ revokedSessions: number }>(`/admin/users/${id}`, { isActive }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: adminKeys.users }),
  });
}

export function useSetRegistration() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (allowRegistration: boolean) =>
      api.patch<AdminSettings>('/admin/settings', { allowRegistration }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: adminKeys.settings }),
  });
}

export function useResetLink() {
  return useMutation({
    mutationFn: (userId: string) =>
      api.post<ResetLinkResult>(`/admin/users/${userId}/reset-link`, {}),
  });
}

export function useReplayDlq() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<DlqReplayResult>(`/admin/dlq/${id}/replay`, {}),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: adminKeys.dlq }),
  });
}
