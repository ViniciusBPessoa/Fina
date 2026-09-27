/**
 * Contratos de metas e aportes (UC-100 a UC-105).
 *
 * A decisão que atravessa este arquivo: o aporte pode apontar para uma
 * transação real (`transactionId`). Quando aponta, o dinheiro NÃO é contado
 * duas vezes — a transferência para a conta da meta já saiu do saldo, e o
 * aporte é só o registro de que aquela transferência pertence a esta meta
 * (UC-101). Quando não aponta, é um aporte puramente contábil, para quem
 * guarda dinheiro sem mover de conta.
 */

import { z } from 'zod';
import { colorSchema } from './accounts';
import { centsSchema, isoDateSchema, positiveCentsSchema, uuidSchema } from './common';
import { monthSchema } from './common';

export const goalNameSchema = z.string().trim().min(1, 'Dê um nome à meta').max(80);

const goalFields = z.object({
  name: goalNameSchema,
  targetCents: positiveCentsSchema,
  deadline: isoDateSchema.nullish(),
  /**
   * Menor número disputa a sobra primeiro (UC-105). O padrão é 0, então metas
   * criadas sem pensar em prioridade ficam todas no mesmo nível e o desempate
   * vira o prazo mais próximo — que é o que uma pessoa esperaria.
   */
  priority: z.number().int().min(0).max(100).default(0),
  /** A conta onde o dinheiro da meta fica, quando existe uma. */
  accountId: uuidSchema.nullish(),
  color: colorSchema.nullish(),
  icon: z.string().max(40).nullish(),
});

export const createGoalSchema = goalFields;
export type CreateGoalInput = z.infer<typeof createGoalSchema>;

export const updateGoalSchema = goalFields.partial();
export type UpdateGoalInput = z.infer<typeof updateGoalSchema>;

export const goalSchema = z.object({
  id: uuidSchema,
  workspaceId: uuidSchema,
  name: z.string(),
  targetCents: centsSchema,
  deadline: isoDateSchema.nullable(),
  priority: z.number().int(),
  accountId: uuidSchema.nullable(),
  color: z.string().nullable(),
  icon: z.string().nullable(),
  /** Quanto já foi aportado. Somado na leitura, não gravado. */
  accumulatedCents: centsSchema,
  /** `accumulatedCents / targetCents`, de 0 a 100, já arredondado. */
  progressPercent: z.number().int(),
  completedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type Goal = z.infer<typeof goalSchema>;

export const listGoalsQuerySchema = z.object({
  /** `'true'` porque `z.coerce.boolean()` transforma `'false'` em `true`. */
  includeCompleted: z.enum(['true', 'false']).default('false'),
});
export type ListGoalsQuery = z.infer<typeof listGoalsQuerySchema>;

export const goalsResponseSchema = z.object({
  goals: z.array(goalSchema),
  totals: z.object({
    targetCents: centsSchema,
    accumulatedCents: centsSchema,
  }),
});
export type GoalsResponse = z.infer<typeof goalsResponseSchema>;

// ------------------------------------------------------------- aportes

export const addGoalContributionSchema = z.object({
  amountCents: positiveCentsSchema,
  date: isoDateSchema,
  note: z.string().trim().max(200).nullish(),
  /**
   * A transferência que moveu o dinheiro de verdade, quando houve uma.
   * Sem ela, o aporte é só registro (UC-101).
   */
  transactionId: uuidSchema.nullish(),
});
export type AddGoalContributionInput = z.infer<typeof addGoalContributionSchema>;

export const goalContributionSchema = z.object({
  id: uuidSchema,
  goalId: uuidSchema,
  transactionId: uuidSchema.nullable(),
  amountCents: centsSchema,
  date: isoDateSchema,
  note: z.string().nullable(),
  createdAt: z.string().datetime(),
});
export type GoalContribution = z.infer<typeof goalContributionSchema>;

/**
 * A resposta do aporte carrega a meta atualizada e diz se ESTE aporte foi o
 * que fechou a meta (UC-103). Sem esse campo a tela teria que comparar o
 * antes e o depois para saber se deve comemorar.
 */
export const goalContributionResultSchema = z.object({
  contribution: goalContributionSchema,
  goal: goalSchema,
  completedNow: z.boolean(),
});
export type GoalContributionResult = z.infer<typeof goalContributionResultSchema>;

// ------------------------------------------------------------- projeção

export const goalProjectionSchema = z.object({
  goalId: uuidSchema,
  accumulatedCents: centsSchema,
  remainingCents: centsSchema,
  /** Média mensal por meses corridos, não por aporte. */
  monthlyPaceCents: centsSchema,
  estimatedCompletionMonth: monthSchema.nullable(),
  requiredMonthlyCents: centsSchema.nullable(),
  reached: z.boolean(),
  onTrack: z.boolean(),
});
export type GoalProjection = z.infer<typeof goalProjectionSchema>;
