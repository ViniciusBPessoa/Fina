/**
 * Contratos de anexo (UC-056, UC-057) e de administração (UC-128 a UC-133).
 *
 * O que NÃO está aqui é o ponto principal: **nenhum tipo de administração
 * carrega dado financeiro.** `AdminUser` tem e-mail, papel e último login, e
 * uma CONTAGEM de espaços — saber que alguém tem três workspaces é informação
 * de operação; saber quais são já é o começo de saber o que há dentro deles.
 * Saldo, lançamento e nome de conta não aparecem em rota de admin nenhuma, e
 * é isso que o critério de aceite da etapa 10 verifica.
 */

import { z } from 'zod';
import { UserRole } from './enums';
import { uuidSchema } from './common';

// ------------------------------------------------------------------ anexos

export const attachmentSchema = z.object({
  id: uuidSchema,
  transactionId: uuidSchema,
  /** O nome que o usuário enviou. No disco o arquivo tem nome de UUID. */
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  uploadedById: z.string(),
  createdAt: z.string(),
});
export type Attachment = z.infer<typeof attachmentSchema>;

export const attachmentListSchema = z.object({ attachments: z.array(attachmentSchema) });
export type AttachmentListResponse = z.infer<typeof attachmentListSchema>;

// ----------------------------------------------------------------- usuários

export const adminUserSchema = z.object({
  id: uuidSchema,
  email: z.string(),
  name: z.string(),
  role: UserRole,
  isActive: z.boolean(),
  lastLoginAt: z.string().nullable(),
  createdAt: z.string(),
  /** Quantos espaços — nunca quais. */
  workspaceCount: z.number().int(),
  sessionCount: z.number().int(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

export const adminUserListSchema = z.object({ users: z.array(adminUserSchema) });
export type AdminUserListResponse = z.infer<typeof adminUserListSchema>;

export const setUserActiveSchema = z.object({ isActive: z.boolean() });
export type SetUserActiveInput = z.infer<typeof setUserActiveSchema>;

export const resetLinkResultSchema = z.object({
  /** O token em claro. Ele existe aqui e em lugar nenhum mais. */
  token: z.string(),
  email: z.string(),
  /** Já montado, para o admin copiar e entregar. */
  url: z.string(),
});
export type ResetLinkResult = z.infer<typeof resetLinkResultSchema>;

// ------------------------------------------------------------ configuração

export const adminSettingsSchema = z.object({
  allowRegistration: z.boolean(),
  /** `null` enquanto ninguém mexeu: o valor ainda é o do `.env`. */
  updatedAt: z.string().nullable(),
});
export type AdminSettings = z.infer<typeof adminSettingsSchema>;

export const updateAdminSettingsSchema = z.object({ allowRegistration: z.boolean() });
export type UpdateAdminSettingsInput = z.infer<typeof updateAdminSettingsSchema>;

// ------------------------------------------------------------------- saúde

export const jobRunSchema = z.object({
  name: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  ok: z.boolean(),
  detail: z.string().nullable(),
  /** Falhas seguidas. Zera no primeiro sucesso. */
  failures: z.number().int(),
});
export type JobRunDto = z.infer<typeof jobRunSchema>;

export const adminSystemHealthSchema = z.object({
  natsConnected: z.boolean(),
  /** `null` quando o NATS não respondeu: não é zero, é desconhecido. */
  streamMessages: z.number().int().nullable(),
  dlqMessages: z.number().int().nullable(),
  pendingOutbox: z.number().int(),
  /** Pendente há mais de dez minutos: isso não é fila, é relay parado. */
  stuckOutbox: z.number().int(),
  jobs: z.array(jobRunSchema),
  counts: z.object({
    users: z.number().int(),
    workspaces: z.number().int(),
    transactions: z.number().int(),
  }),
});
export type AdminSystemHealth = z.infer<typeof adminSystemHealthSchema>;

// --------------------------------------------------------------------- DLQ

export const dlqMessageSchema = z.object({
  id: z.string(),
  /** Qual consumer desistiu dela. */
  consumer: z.string(),
  subject: z.string(),
  error: z.string().nullable(),
  failedAt: z.string(),
  eventId: z.string().nullable(),
});
export type DlqMessage = z.infer<typeof dlqMessageSchema>;

export const dlqListSchema = z.object({ messages: z.array(dlqMessageSchema) });
export type DlqListResponse = z.infer<typeof dlqListSchema>;

export const dlqReplayResultSchema = z.object({
  replayed: z.boolean(),
  /**
   * `true` quando o consumer já tinha processado o evento: o replay foi
   * seguro e não fez nada (UC-133). É informação, não erro.
   */
  alreadyProcessed: z.boolean(),
});
export type DlqReplayResult = z.infer<typeof dlqReplayResultSchema>;
