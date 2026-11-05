/**
 * Contratos de conta (UC-030 a UC-037).
 *
 * A conta é o que dá lastro ao saldo: toda transação sai de uma e, quando é
 * transferência, entra em outra. Dois campos aqui carregam mais peso do que
 * aparentam:
 *
 *   `initialBalanceDate` — o corte do §8.6. Lançamento anterior a esta data é
 *   histórico importado: aparece nos relatórios do período, mas NÃO soma ao
 *   saldo, porque o saldo inicial já o contém.
 *
 *   `includeInTotal` — quem entra no patrimônio consolidado. Cartão entra
 *   negativo, porque o saldo dele é a dívida.
 */

import { z } from 'zod';
import { AccountType } from './enums';
import { centsSchema, isoDateSchema, uuidSchema } from './common';

export const accountNameSchema = z.string().trim().min(1, 'Dê um nome à conta').max(60);

export const colorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Cor precisa estar no formato #rrggbb');

/**
 * Dados do cartão (UC-031). Dia > 28 é aceito: o clamp por mês curto acontece
 * na resolução da fatura (§9.6), não aqui — travar em 28 mentiria sobre o
 * cartão de quem fecha dia 30.
 */
export const creditCardInfoSchema = z.object({
  closingDay: z.number().int().min(1).max(31),
  dueDay: z.number().int().min(1).max(31),
  limitCents: centsSchema.min(0).default(0),
  /** Conta de onde a fatura costuma ser paga. Só sugestão, na etapa 8. */
  paymentAccountId: uuidSchema.nullish(),
});
export type CreditCardInfoInput = z.infer<typeof creditCardInfoSchema>;

const accountFields = z.object({
  name: accountNameSchema,
  type: AccountType,
  initialBalanceCents: centsSchema.default(0),
  initialBalanceDate: isoDateSchema,
  currency: z.string().length(3).default('BRL'),
  color: colorSchema.nullish(),
  icon: z.string().max(40).nullish(),
  includeInTotal: z.boolean().default(true),
  creditCard: creditCardInfoSchema.optional(),
});

/** Cartão exige os dados de fatura; as outras contas não podem tê-los. */
function checkCardShape(
  value: { type?: string; creditCard?: unknown },
  ctx: z.RefinementCtx,
): void {
  if (value.type === 'CREDIT_CARD' && !value.creditCard) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['creditCard'],
      message: 'Cartão precisa de dia de fechamento e vencimento',
    });
  }
  if (value.type && value.type !== 'CREDIT_CARD' && value.creditCard) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['creditCard'],
      message: 'Só conta do tipo cartão tem fatura',
    });
  }
}

export const createAccountSchema = accountFields.superRefine(checkCardShape);
export type CreateAccountInput = z.infer<typeof createAccountSchema>;

/**
 * O que NÃO se edita, de propósito (UC-032):
 *
 *   `type`     — virar cartão depois de ter lançamento deixaria compras sem
 *                fatura e faturas sem compras.
 *   `currency` — trocar a moeda depois de transferir para outra conta quebraria
 *                a regra de mesma moeda que já foi validada no passado.
 *
 * Quem precisa disso cria outra conta e arquiva esta.
 */
export const updateAccountSchema = accountFields
  .omit({ type: true, currency: true, creditCard: true })
  .partial()
  .extend({ creditCard: creditCardInfoSchema.partial().optional() });
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;

/** UC-037. Diferença zero não cria transação nenhuma. */
export const reconcileAccountSchema = z.object({
  targetBalanceCents: centsSchema,
  date: isoDateSchema,
});
export type ReconcileAccountInput = z.infer<typeof reconcileAccountSchema>;

export const accountSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  type: AccountType,
  initialBalanceCents: z.number().int(),
  initialBalanceDate: z.string(),
  currency: z.string(),
  color: z.string().nullable(),
  icon: z.string().nullable(),
  includeInTotal: z.boolean(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  /** Só `CLEARED`, e só a partir da `initialBalanceDate` (§8.6). */
  balanceCents: z.number().int(),
  /** O mesmo saldo incluindo o que está `PENDING` (UC-050). */
  projectedBalanceCents: z.number().int(),
  /**
   * `false` quando a conta já teve qualquer lançamento — inclusive como destino
   * de transferência, inclusive apagado. A tela usa isto para oferecer
   * "arquivar" em vez de "apagar" antes de o usuário levar um 409 (UC-034).
   */
  canDelete: z.boolean(),
  creditCard: z
    .object({
      closingDay: z.number().int(),
      dueDay: z.number().int(),
      limitCents: z.number().int(),
      paymentAccountId: z.string().nullable(),
    })
    .nullable(),
});
export type Account = z.infer<typeof accountSchema>;

export const accountsResponseSchema = z.object({
  accounts: z.array(accountSchema),
  totals: z.object({
    /** Soma das contas com `includeInTotal`; cartão entra negativo (UC-035). */
    netWorthCents: z.number().int(),
    projectedNetWorthCents: z.number().int(),
    /**
     * O mesmo total SEM os cartões: o dinheiro que está nas contas. É a base
     * da previsão de caixa, e o número principal do Início (etapa 12).
     */
    cashCents: z.number().int(),
    projectedCashCents: z.number().int(),
  }),
});
export type AccountsResponse = z.infer<typeof accountsResponseSchema>;

/**
 * Query da listagem. `includeArchived` chega como texto na URL, e por isso não
 * usa `z.coerce.boolean()`: `Boolean('false')` é `true`, e o filtro faria
 * exatamente o contrário do que a tela pediu.
 */
export const listAccountsQuerySchema = z.object({
  includeArchived: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});
export type ListAccountsQuery = z.infer<typeof listAccountsQuerySchema>;

/** UC-033. `archived: false` desarquiva. */
export const archiveAccountSchema = z.object({
  archived: z.boolean().default(true),
});

/** UC-036. Série diária para o gráfico. */
export const balanceHistoryQuerySchema = z.object({
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});
export type BalanceHistoryQuery = z.infer<typeof balanceHistoryQuerySchema>;

export const balanceHistorySchema = z.object({
  points: z.array(z.object({ date: z.string(), balanceCents: z.number().int() })),
});
export type BalanceHistory = z.infer<typeof balanceHistorySchema>;
