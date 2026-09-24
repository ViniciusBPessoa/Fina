/**
 * Contratos de workspace, membros e convites (UC-014 a UC-029).
 *
 * Todo dado financeiro pertence a um workspace; usuários são membros com
 * papéis. É a fronteira de isolamento do sistema inteiro (§1, princípio 4).
 */

import { z } from 'zod';
import { WorkspaceRole } from './enums';

export const workspaceNameSchema = z.string().trim().min(1, 'Dê um nome ao espaço').max(80);

export const createWorkspaceSchema = z.object({
  name: workspaceNameSchema,
  currency: z.string().length(3).default('BRL'),
});
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

export const updateWorkspaceSchema = z.object({
  name: workspaceNameSchema.optional(),
  /** Trocar a moeda NÃO converte valores já lançados (UC-016). */
  currency: z.string().length(3).optional(),
});
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;

/** Confirmação por digitação: apagar workspace é irreversível depois de 30 dias. */
export const deleteWorkspaceSchema = z.object({
  confirmName: z.string().min(1),
});

export const workspaceSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  currency: z.string(),
  ownerId: z.string().uuid(),
  /** O papel de QUEM está pedindo — é o que a UI usa para habilitar ações. */
  role: WorkspaceRole,
  memberCount: z.number().int(),
  createdAt: z.string(),
});
export type Workspace = z.infer<typeof workspaceSchema>;

// ------------------------------------------------------------------- membros

export const memberSchema = z.object({
  userId: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  role: WorkspaceRole,
  joinedAt: z.string(),
});
export type Member = z.infer<typeof memberSchema>;

export const changeMemberRoleSchema = z.object({
  role: WorkspaceRole,
});

// ------------------------------------------------------------------ convites

export const createInvitationSchema = z.object({
  email: z.string().trim().toLowerCase().email('E-mail inválido').max(254),
  role: WorkspaceRole.exclude(['OWNER']).default('EDITOR'),
});
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

export const invitationSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  role: WorkspaceRole,
  invitedByName: z.string(),
  expiresAt: z.string(),
  createdAt: z.string(),
});
export type Invitation = z.infer<typeof invitationSchema>;

/**
 * O que a tela pública do convite mostra (UC-020).
 *
 * Não exige sessão e não revela nada além do necessário para a pessoa decidir:
 * qual espaço, qual papel e quem convidou.
 */
export const invitationPreviewSchema = z.object({
  workspaceName: z.string(),
  role: WorkspaceRole,
  invitedByName: z.string(),
  email: z.string(),
  expiresAt: z.string(),
  /** `true` quando já existe conta com esse e-mail: a tela oferece login. */
  hasAccount: z.boolean(),
});
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;
