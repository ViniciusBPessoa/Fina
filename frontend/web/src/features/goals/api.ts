'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddGoalContributionInput,
  CreateGoalInput,
  Goal,
  GoalContributionResult,
  GoalProjection,
  GoalsResponse,
  UpdateGoalInput,
} from '@fina/contracts';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

export function useGoals(wsId: string, includeCompleted = false) {
  return useQuery({
    queryKey: queryKeys.goalsList(wsId, includeCompleted),
    queryFn: () =>
      api.get<GoalsResponse>(
        `/workspaces/${wsId}/goals?includeCompleted=${includeCompleted ? 'true' : 'false'}`,
      ),
  });
}

export function useGoalProjection(wsId: string, goalId: string | null) {
  return useQuery({
    queryKey: queryKeys.goalProjection(wsId, goalId ?? ''),
    queryFn: () => api.get<GoalProjection>(`/workspaces/${wsId}/goals/${goalId}/projection`),
    enabled: goalId !== null,
  });
}

/**
 * Qualquer escrita de meta invalida também a previsão.
 *
 * Não é exagero: o plano de poupança distribui a sobra entre as metas, então
 * criar, editar ou aportar muda o que `savings-plan/status` responde. Invalidar
 * só `goals` deixaria a tela de previsão mostrando a disputa antiga.
 */
function useGoalsInvalidation(wsId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.goals(wsId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.forecast(wsId) });
  };
}

export function useCreateGoal(wsId: string) {
  const invalidate = useGoalsInvalidation(wsId);
  return useMutation({
    mutationFn: (input: CreateGoalInput) => api.post<Goal>(`/workspaces/${wsId}/goals`, input),
    onSuccess: invalidate,
  });
}

export function useUpdateGoal(wsId: string) {
  const invalidate = useGoalsInvalidation(wsId);
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateGoalInput }) =>
      api.patch<Goal>(`/workspaces/${wsId}/goals/${id}`, input),
    onSuccess: invalidate,
  });
}

export function useDeleteGoal(wsId: string) {
  const invalidate = useGoalsInvalidation(wsId);
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/workspaces/${wsId}/goals/${id}`),
    onSuccess: invalidate,
  });
}

/** UC-101. A resposta diz se ESTE aporte fechou a meta (UC-103). */
export function useAddContribution(wsId: string) {
  const invalidate = useGoalsInvalidation(wsId);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: AddGoalContributionInput }) =>
      api.post<GoalContributionResult>(`/workspaces/${wsId}/goals/${id}/contributions`, input),
    onSuccess: () => {
      invalidate();
      // O aporte pode ter vindo de uma transferência real: o saldo muda.
      void queryClient.invalidateQueries({ queryKey: queryKeys.accounts(wsId) });
    },
  });
}
