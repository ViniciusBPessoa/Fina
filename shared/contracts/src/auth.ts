/**
 * Contratos de identidade e sessão (UC-001 a UC-013).
 *
 * O mesmo schema valida o formulário no browser e o corpo do request na API —
 * não existe DTO duplicado que possa divergir do que o front manda (§10.1).
 */

import { z } from 'zod';
import { UserRole, WorkspaceRole } from './enums';

/**
 * Senha: 8 caracteres é o mínimo, e é só isso.
 *
 * Regras de composição (maiúscula + número + símbolo) empurram o usuário para
 * `Senha1!` e para o post-it no monitor. Comprimento é o que de fato importa,
 * e o limite de 200 existe só para não passar um romance ao argon2.
 */
export const passwordSchema = z
  .string()
  .min(8, 'A senha precisa ter pelo menos 8 caracteres')
  .max(200, 'Senha longa demais');

/** E-mail sempre normalizado antes de comparar: a coluna é `citext` (§8.3). */
export const emailSchema = z.string().trim().toLowerCase().email('E-mail inválido').max(254);

export const nameSchema = z.string().trim().min(1, 'Informe seu nome').max(120);

// ------------------------------------------------------------------ registro

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  /** Presente quando o registro veio de um convite (UC-022). */
  inviteToken: z.string().min(1).optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

// --------------------------------------------------------------------- login

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Informe a senha'),
});
export type LoginInput = z.infer<typeof loginSchema>;

// ----------------------------------------------------------- reset de senha

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(1),
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

// -------------------------------------------------------------------- perfil

/** Preferências pessoais, guardadas em `User.settings` (§8.3). */
export const userSettingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).default('system'),
  /**
   * Em que dia começa o mês financeiro do usuário (UC-011). Quem recebe dia 5
   * pode querer que o mês comece no 5 — isso muda o recorte de TODO relatório.
   */
  monthStartDay: z.number().int().min(1).max(28).default(1),
  currency: z.string().length(3).default('BRL'),
});
export type UserSettings = z.infer<typeof userSettingsSchema>;

export const updateProfileSchema = z.object({
  name: nameSchema.optional(),
  settings: userSettingsSchema.partial().optional(),
  /** Trocar de e-mail exige a senha atual: é o que protege a conta. */
  email: emailSchema.optional(),
  currentPassword: z.string().optional(),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Informe a senha atual'),
  newPassword: passwordSchema,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

// ------------------------------------------------------------------ resposta

export const publicUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  name: z.string(),
  role: UserRole,
  isActive: z.boolean(),
  settings: userSettingsSchema,
  createdAt: z.string(),
  lastLoginAt: z.string().nullable(),
});
export type PublicUser = z.infer<typeof publicUserSchema>;

export const sessionSummarySchema = z.object({
  id: z.string().uuid(),
  userAgent: z.string().nullable(),
  ip: z.string().nullable(),
  createdAt: z.string(),
  lastUsedAt: z.string(),
  expiresAt: z.string(),
  /** A sessão a partir da qual esta lista foi pedida (UC-007). */
  current: z.boolean(),
});
export type SessionSummary = z.infer<typeof sessionSummarySchema>;

/** O que `GET /auth/me` devolve: o usuário e onde ele pode entrar. */
export const meSchema = z.object({
  user: publicUserSchema,
  memberships: z.array(
    z.object({
      workspaceId: z.string().uuid(),
      name: z.string(),
      role: WorkspaceRole,
    }),
  ),
});
export type Me = z.infer<typeof meSchema>;

// ------------------------------------------------------- preferências de aviso

export const notificationPreferenceSchema = z.object({
  type: z.string(),
  inApp: z.boolean(),
  email: z.boolean(),
});
export type NotificationPreferenceInput = z.infer<typeof notificationPreferenceSchema>;

export const updateNotificationPreferencesSchema = z.object({
  preferences: z.array(notificationPreferenceSchema),
});
export type UpdateNotificationPreferencesInput = z.infer<
  typeof updateNotificationPreferencesSchema
>;
