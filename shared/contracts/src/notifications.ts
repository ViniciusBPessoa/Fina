/**
 * Contratos de notificação e tempo real (UC-123 a UC-127).
 *
 * O vocabulário de tipos é o `NotificationType` de `enums.ts`, que já existia
 * desde a etapa 1 e cobre o catálogo inteiro da §9.2 — inclusive os tipos que
 * só passam a ser publicados nas etapas 8 e 9. O que este arquivo acrescenta é
 * o que cada tipo SIGNIFICA: o texto que o usuário lê nas preferências, o
 * padrão de cada canal e duas marcas.
 *
 * `transactional` é o tipo que NÃO passa por preferência: redefinição de senha
 * e convite não são avisos, são o mecanismo. Desligar o e-mail do reset
 * deixaria a pessoa sem como voltar para a conta, e o convite vai para alguém
 * que talvez nem tenha conta onde configurar preferência.
 *
 * `available` é o tipo cujo evento já existe. Fatura e importação só começam a
 * disparar nas etapas 8 e 9; mostrar o interruptor antes seria oferecer uma
 * configuração que não muda nada. Quando a etapa chegar, vira `true` aqui.
 */

import { z } from 'zod';
import { NotificationType } from './enums';
import { paginationQuerySchema, uuidSchema } from './common';

export interface NotificationTypeSpec {
  type: NotificationType;
  label: string;
  description: string;
  defaultInApp: boolean;
  defaultEmail: boolean;
  transactional: boolean;
  available: boolean;
}

export const NOTIFICATION_TYPES: readonly NotificationTypeSpec[] = [
  {
    type: 'WELCOME',
    label: 'Boas-vindas',
    description: 'Quando você cria a conta.',
    defaultInApp: true,
    defaultEmail: true,
    transactional: false,
    available: true,
  },
  {
    type: 'PASSWORD_RESET',
    label: 'Redefinição de senha',
    description: 'O link para voltar à sua conta.',
    defaultInApp: false,
    defaultEmail: true,
    transactional: true,
    available: true,
  },
  {
    type: 'WORKSPACE_INVITATION',
    label: 'Convite para um espaço',
    description: 'Quando alguém te convida.',
    defaultInApp: false,
    defaultEmail: true,
    transactional: true,
    available: true,
  },
  {
    type: 'PLANNED_DUE',
    label: 'Previsto vencendo hoje',
    description: 'O lembrete da manhã do que vence hoje.',
    defaultInApp: true,
    defaultEmail: false,
    transactional: false,
    available: true,
  },
  {
    type: 'PLANNED_OVERDUE',
    label: 'Previsto atrasado',
    description: 'Passou da data e não foi confirmado nem descartado.',
    defaultInApp: true,
    defaultEmail: false,
    transactional: false,
    available: true,
  },
  {
    type: 'PLANNED_AUTO_CONFIRMED',
    label: 'Confirmação automática',
    description: 'Quando o Fina confirma um previsto sozinho por você.',
    defaultInApp: true,
    defaultEmail: false,
    transactional: false,
    available: true,
  },
  {
    type: 'FORECAST_NEGATIVE_BALANCE',
    label: 'Saldo previsto negativo',
    description: 'Quando a previsão aponta um mês no vermelho.',
    defaultInApp: true,
    defaultEmail: true,
    transactional: false,
    available: true,
  },
  {
    type: 'FORECAST_SAVINGS_AT_RISK',
    label: 'Poupança em risco',
    description: 'Quando a sobra prevista não cobre o que você quer guardar.',
    defaultInApp: true,
    defaultEmail: false,
    transactional: false,
    available: true,
  },
  {
    type: 'GOAL_COMPLETED',
    label: 'Meta atingida',
    description: 'Quando uma meta chega ao alvo.',
    defaultInApp: true,
    defaultEmail: false,
    transactional: false,
    available: true,
  },
  {
    type: 'BUDGET_THRESHOLD',
    label: 'Orçamento estourando',
    description: 'Quando o gasto de uma categoria cruza 80% ou 100% do limite.',
    defaultInApp: true,
    defaultEmail: false,
    transactional: false,
    available: true,
  },
  {
    type: 'INVOICE_CLOSED',
    label: 'Fatura fechou',
    description: 'Quando a fatura do cartão fecha.',
    defaultInApp: true,
    defaultEmail: false,
    transactional: false,
    available: false,
  },
  {
    type: 'INVOICE_DUE_SOON',
    label: 'Fatura vencendo',
    description: 'Três dias antes do vencimento, se ainda não foi paga.',
    defaultInApp: true,
    defaultEmail: true,
    transactional: false,
    available: false,
  },
  {
    type: 'IMPORT_READY',
    label: 'Importação pronta para revisão',
    description: 'Quando o extrato terminou de ser lido.',
    defaultInApp: true,
    defaultEmail: false,
    transactional: false,
    available: false,
  },
  {
    type: 'IMPORT_FAILED',
    label: 'Importação falhou',
    description: 'Quando o arquivo não pôde ser lido.',
    defaultInApp: true,
    defaultEmail: false,
    transactional: false,
    available: false,
  },
] as const;

const BY_TYPE = new Map(NOTIFICATION_TYPES.map((spec) => [spec.type, spec]));

export function notificationSpec(type: string): NotificationTypeSpec | undefined {
  return BY_TYPE.get(type as NotificationType);
}

/** O que a tela de preferências mostra: configurável e já existente. */
export const CONFIGURABLE_NOTIFICATION_TYPES = NOTIFICATION_TYPES.filter(
  (spec) => !spec.transactional && spec.available,
);

// ------------------------------------------------------------- notificações

export const notificationSchema = z.object({
  id: uuidSchema,
  workspaceId: uuidSchema.nullable(),
  type: z.string(),
  title: z.string(),
  body: z.string(),
  data: z.record(z.unknown()),
  readAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type Notification = z.infer<typeof notificationSchema>;

export const listNotificationsQuerySchema = paginationQuerySchema.extend({
  /** `'true'` porque `z.coerce.boolean()` transforma `'false'` em `true`. */
  unreadOnly: z.enum(['true', 'false']).default('false'),
});
export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

export const notificationsResponseSchema = z.object({
  items: z.array(notificationSchema),
  unreadCount: z.number().int(),
});
export type NotificationsResponse = z.infer<typeof notificationsResponseSchema>;

export const unreadCountSchema = z.object({ unreadCount: z.number().int() });
export type UnreadCount = z.infer<typeof unreadCountSchema>;

/** A preferência resolvida: catálogo + o que o usuário mudou. */
export const resolvedPreferenceSchema = z.object({
  type: NotificationType,
  inApp: z.boolean(),
  email: z.boolean(),
});
export type ResolvedPreference = z.infer<typeof resolvedPreferenceSchema>;

export const preferencesResponseSchema = z.object({
  preferences: z.array(resolvedPreferenceSchema),
});
export type PreferencesResponse = z.infer<typeof preferencesResponseSchema>;

/**
 * O que o SSE entrega ao browser.
 *
 * `subject` vai inteiro para o front poder mapear evento → chaves de query sem
 * o servidor precisar saber quais chaves existem (§11). Se o mapa morasse no
 * servidor, cada chave nova no front exigiria mexer na API.
 */
export const streamMessageSchema = z.object({
  subject: z.string(),
  workspaceId: uuidSchema.nullable(),
  data: z.record(z.unknown()),
});
export type StreamMessage = z.infer<typeof streamMessageSchema>;
