/**
 * Os enums do domínio, definidos UMA vez (§4.3).
 *
 * Este arquivo é a fonte: o `schema.prisma` repete estes valores e o teste
 * `enums.parity.test.ts` em @fina/db falha se os dois divergirem. O front e o
 * back importam daqui — nunca redeclaram.
 */

import { z } from 'zod';

export const UserRole = z.enum(['ADMIN', 'USER']);
export type UserRole = z.infer<typeof UserRole>;

export const WorkspaceRole = z.enum(['OWNER', 'EDITOR', 'VIEWER']);
export type WorkspaceRole = z.infer<typeof WorkspaceRole>;

/** Hierarquia de papéis: OWNER > EDITOR > VIEWER (§7.1). */
export const WORKSPACE_ROLE_RANK: Record<WorkspaceRole, number> = {
  OWNER: 3,
  EDITOR: 2,
  VIEWER: 1,
};

/** `true` quando `actual` satisfaz o papel mínimo `required`. */
export function roleAtLeast(actual: WorkspaceRole, required: WorkspaceRole): boolean {
  return WORKSPACE_ROLE_RANK[actual] >= WORKSPACE_ROLE_RANK[required];
}

export const AccountType = z.enum(['CHECKING', 'SAVINGS', 'CASH', 'INVESTMENT', 'CREDIT_CARD']);
export type AccountType = z.infer<typeof AccountType>;

export const CategoryType = z.enum(['INCOME', 'EXPENSE']);
export type CategoryType = z.infer<typeof CategoryType>;

/** Natureza do gasto, só para despesa (§8.4). Alimenta o relatório fixas × variáveis. */
export const CategoryNature = z.enum(['FIXED', 'VARIABLE', 'OCCASIONAL']);
export type CategoryNature = z.infer<typeof CategoryNature>;

export const TransactionType = z.enum(['INCOME', 'EXPENSE', 'TRANSFER']);
export type TransactionType = z.infer<typeof TransactionType>;

/** `PENDING` só entra no saldo projetado; `CLEARED` entra no saldo real (§8.6). */
export const TransactionStatus = z.enum(['PENDING', 'CLEARED']);
export type TransactionStatus = z.infer<typeof TransactionStatus>;

/** Só o ciclo de datas. "Paga" é derivado dos pagamentos (§8.4). */
export const InvoiceStatus = z.enum(['OPEN', 'CLOSED']);
export type InvoiceStatus = z.infer<typeof InvoiceStatus>;

/** Situação derivada da fatura, calculada na leitura — nunca gravada. */
export const InvoiceSituation = z.enum(['OPEN', 'CLOSED', 'PARTIAL', 'PAID']);
export type InvoiceSituation = z.infer<typeof InvoiceSituation>;

export const PlannedFrequency = z.enum(['ONCE', 'WEEKLY', 'MONTHLY', 'YEARLY']);
export type PlannedFrequency = z.infer<typeof PlannedFrequency>;

export const PlannedAmountMode = z.enum(['FIXED', 'VARIABLE', 'RANGE']);
export type PlannedAmountMode = z.infer<typeof PlannedAmountMode>;

/**
 * Como um `VARIABLE` resume as últimas N realizações (etapa 11).
 *
 * `MEDIAN` é o padrão: a média é contaminada por um mês atípico e passa a
 * reservar, pelos N meses seguintes, um dinheiro que não vai ser gasto. O
 * raciocínio inteiro está em `estimateVariable`, em @fina/domain.
 */
export const PlannedEstimateMode = z.enum(['MEAN', 'MEDIAN']);
export type PlannedEstimateMode = z.infer<typeof PlannedEstimateMode>;

/** Grau de certeza: define de quais cenários da previsão o item participa (§7.9). */
export const PlannedCertainty = z.enum(['CONFIRMED', 'PROBABLE', 'UNCERTAIN']);
export type PlannedCertainty = z.infer<typeof PlannedCertainty>;

/** As exceções gravadas de uma ocorrência prevista (§8.4). */
export const PlannedOverrideStatus = z.enum(['ADJUSTED', 'POSTPONED', 'SKIPPED']);
export type PlannedOverrideStatus = z.infer<typeof PlannedOverrideStatus>;

export const SavingsPlanMode = z.enum(['FIXED', 'PERCENT_OF_INCOME']);
export type SavingsPlanMode = z.infer<typeof SavingsPlanMode>;

export const ForecastScenario = z.enum(['conservative', 'expected', 'optimistic']);
export type ForecastScenario = z.infer<typeof ForecastScenario>;

export const ImportSource = z.enum(['OFX', 'CSV']);
export type ImportSource = z.infer<typeof ImportSource>;

export const ImportStatus = z.enum(['QUEUED', 'PARSING', 'REVIEW', 'COMMITTED', 'FAILED']);
export type ImportStatus = z.infer<typeof ImportStatus>;

export const AuditAction = z.enum(['CREATE', 'UPDATE', 'DELETE', 'RESTORE', 'BULK']);
export type AuditAction = z.infer<typeof AuditAction>;

/**
 * O tipo de sugestão que a pessoa pode recusar (etapa 11).
 *
 * O "não" é gravado por ASSUNTO, não por sugestão: a sugestão é recalculada a
 * cada leitura a partir de transações novas, e sem memória do assunto ela
 * reapareceria amanhã. Ver `SuggestionDismissal` no schema.
 */
export const SuggestionKind = z.enum(['RECURRING', 'RULE', 'STALE_PLANNED']);
export type SuggestionKind = z.infer<typeof SuggestionKind>;

export const NotificationType = z.enum([
  'WELCOME',
  'PASSWORD_RESET',
  'WORKSPACE_INVITATION',
  'BUDGET_THRESHOLD',
  'INVOICE_CLOSED',
  'INVOICE_DUE_SOON',
  'IMPORT_READY',
  'IMPORT_FAILED',
  'GOAL_COMPLETED',
  'PLANNED_DUE',
  'PLANNED_OVERDUE',
  'PLANNED_AUTO_CONFIRMED',
  'FORECAST_NEGATIVE_BALANCE',
  'FORECAST_SAVINGS_AT_RISK',
]);
export type NotificationType = z.infer<typeof NotificationType>;
