'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateInvitationInput,
  CreateWorkspaceInput,
  Invitation,
  InvitationPreview,
  Member,
  Workspace,
  WorkspaceRole,
} from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

export function useWorkspaces() {
  return useQuery({
    queryKey: queryKeys.workspaces,
    queryFn: () => api.get<Workspace[]>('/workspaces'),
  });
}

export function useCreateWorkspace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateWorkspaceInput) => api.post<{ id: string }>('/workspaces', input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces });
      void queryClient.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useUpdateWorkspace(wsId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name?: string; currency?: string }) =>
      api.patch<void>(`/workspaces/${wsId}`, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces });
      void queryClient.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useDeleteWorkspace(wsId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (confirmName: string) =>
      api.delete<void>(`/workspaces/${wsId}`, { body: { confirmName } }),
    onSuccess: () => queryClient.clear(),
  });
}

// ------------------------------------------------------------------- membros

export function useMembers(wsId: string) {
  return useQuery({
    queryKey: queryKeys.members(wsId),
    queryFn: () => api.get<Member[]>(`/workspaces/${wsId}/members`),
  });
}

export function useChangeMemberRole(wsId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: WorkspaceRole }) =>
      api.patch<void>(`/workspaces/${wsId}/members/${userId}`, { role }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.members(wsId) }),
  });
}

export function useRemoveMember(wsId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.delete<void>(`/workspaces/${wsId}/members/${userId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.members(wsId) }),
  });
}

export function useLeaveWorkspace(wsId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>(`/workspaces/${wsId}/leave`),
    onSuccess: () => queryClient.clear(),
  });
}

// ------------------------------------------------------------------ convites

export function useInvitations(wsId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.invitations(wsId),
    queryFn: () => api.get<Invitation[]>(`/workspaces/${wsId}/invitations`),
    enabled,
  });
}

export function useCreateInvitation(wsId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateInvitationInput) =>
      api.post<{ id: string; inviteUrl: string; expiresAt: string }>(
        `/workspaces/${wsId}/invitations`,
        input,
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.invitations(wsId) }),
  });
}

export function useCancelInvitation(wsId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/workspaces/${wsId}/invitations/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.invitations(wsId) }),
  });
}

/** Rota pública: não exige sessão (UC-020). */
export function useInvitePreview(token: string) {
  return useQuery({
    queryKey: queryKeys.invitePreview(token),
    queryFn: () => api.get<InvitationPreview>(`/invitations/${token}`),
    retry: false,
  });
}

export function useAcceptInvitation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (token: string) =>
      api.post<{ workspaceId: string; role: WorkspaceRole }>(`/invitations/${token}/accept`),
    onSuccess: () => queryClient.clear(),
  });
}
