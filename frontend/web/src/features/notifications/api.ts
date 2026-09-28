'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  NotificationsResponse,
  PreferencesResponse,
  ResolvedPreference,
  UnreadCount,
} from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

/**
 * O contador do sino.
 *
 * Sem `refetchInterval`: quem avisa que mudou é o SSE (UC-126). Um polling
 * aqui seria um segundo mecanismo fazendo o mesmo trabalho, e o pior dos dois
 * — o que gasta requisição mesmo quando nada aconteceu.
 */
export function useUnreadCount(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.notificationUnread(),
    queryFn: () => api.get<UnreadCount>('/notifications/unread-count'),
    enabled,
  });
}

export function useNotifications(unreadOnly: boolean) {
  return useQuery({
    queryKey: queryKeys.notificationList(unreadOnly),
    queryFn: () =>
      api.get<NotificationsResponse>(
        `/notifications?unreadOnly=${unreadOnly ? 'true' : 'false'}&pageSize=50`,
      ),
  });
}

function useNotificationsInvalidation() {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: queryKeys.notifications() });
}

export function useMarkRead() {
  const invalidate = useNotificationsInvalidation();
  return useMutation({
    mutationFn: (id: string) => api.post<void>(`/notifications/${id}/read`),
    onSuccess: invalidate,
  });
}

export function useMarkAllRead() {
  const invalidate = useNotificationsInvalidation();
  return useMutation({
    mutationFn: () => api.post<void>('/notifications/read-all'),
    onSuccess: invalidate,
  });
}

export function usePreferences() {
  return useQuery({
    queryKey: queryKeys.notificationPreferences,
    queryFn: () => api.get<PreferencesResponse>('/notifications/preferences'),
  });
}

export function useSavePreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (preferences: ResolvedPreference[]) =>
      api.put<PreferencesResponse>('/notifications/preferences', { preferences }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.notificationPreferences, data);
    },
  });
}
