/**
 * Contratos de cartão de crédito (UC-060 a UC-073).
 *
 * Duas coisas deste arquivo não são óbvias e valem o comentário:
 *
 * 1. **A fatura devolve `situation`, não só `status`.** `status` é o que está
 *    no banco e só tem `OPEN` e `CLOSED` — o ciclo de datas. `situation` é o
 *    derivado, com `PARTIAL` e `PAID`, calculado na leitura a partir dos
 *    pagamentos (§8.4). O front nunca decide "está paga?" sozinho.
 *
 * 2. **Toda rota vive sob `/workspaces/:wsId/`,** inclusive `/invoices/:id`,
 *    que a §10 lista como exceção. O `WorkspaceMemberGuard` só sabe checar o
 *    `:wsId` da rota: uma rota de fatura sem ele passaria sem NENHUMA
 *    verificação de vínculo, e conhecer o id de uma fatura bastaria para ler a
 *    dívida de outra pessoa. Um mecanismo de isolamento, não dois.
 */

import { z } from 'zod';
import { InvoiceSituation, InvoiceStatus, TransactionStatus } from './enums';
import { isoDateSchema, monthSchema, positiveCentsSchema, uuidSchema } from './common';
import { descriptionSchema, transactionSchema } from './transactions';

// ------------------------------------------------------------------ fatura

/** Os derivados do §8.4, calculados na leitura — nenhum deles é gravado. */
export const invoiceAmountsSchema = z.object({
  /** Compras menos estornos. */
  purchasesCents: z.number().int(),
  /** O que sobrou da fatura anterior (UC-069). */
  previousBalanceCents: z.number().int(),
  totalDueCents: z.number().int(),
  /** Só pagamentos `CLEARED`: agendar pagamento não quita (§8.4). */
  paymentsCents: z.number().int(),
  remainingCents: z.number().int(),
  situation: InvoiceSituation,
});
export type InvoiceAmountsDto = z.infer<typeof invoiceAmountsSchema>;

export const invoiceSummarySchema = invoiceAmountsSchema.extend({
  id: uuidSchema,
  accountId: uuidSchema,
  accountName: z.string(),
  /** `YYYY-MM`. No banco é o dia 1 desse mês. */
  referenceMonth: monthSchema,
  closingDate: z.string(),
  dueDate: z.string(),
  status: InvoiceStatus,
  transactionCount: z.number().int(),
});
export type InvoiceSummary = z.infer<typeof invoiceSummarySchema>;

export const invoiceDetailSchema = invoiceSummarySchema.extend({
  /** As compras e os estornos da fatura, na ordem da data. */
  transactions: z.array(transactionSchema),
  /** As transferências que apontam para esta fatura, inclusive as `PENDING`. */
  payments: z.array(transactionSchema),
});
export type InvoiceDetail = z.infer<typeof invoiceDetailSchema>;

export const invoicesQuerySchema = z.object({
  /** Quantas faturas para trás. A corrente do saldo anterior é calculada inteira. */
  limit: z.coerce.number().int().min(1).max(36).default(12),
});
export type InvoicesQuery = z.infer<typeof invoicesQuerySchema>;

export const invoiceListSchema = z.object({ invoices: z.array(invoiceSummarySchema) });
export type InvoiceListResponse = z.infer<typeof invoiceListSchema>;

// -------------------------------------------------------------------- cartão

export const creditCardSchema = z.object({
  accountId: uuidSchema,
  name: z.string(),
  color: z.string().nullable(),
  icon: z.string().nullable(),
  closingDay: z.number().int(),
  dueDay: z.number().int(),
  limitCents: z.number().int(),
  paymentAccountId: z.string().nullable(),
  paymentAccountName: z.string().nullable(),

  /** UC-072. `percentUsed` é `null` quando não há limite cadastrado. */
  usedCents: z.number().int(),
  availableCents: z.number().int(),
  percentUsed: z.number().nullable(),

  /** Faturas já fechadas e ainda não quitadas. */
  openInvoicesCents: z.number().int(),
  /** Compras que ainda não entraram em fatura fechada. */
  unbilledCents: z.number().int(),

  /** A fatura em que uma compra de hoje cairia. */
  currentInvoice: invoiceSummarySchema.nullable(),
});
export type CreditCard = z.infer<typeof creditCardSchema>;

export const creditCardListSchema = z.object({ cards: z.array(creditCardSchema) });
export type CreditCardListResponse = z.infer<typeof creditCardListSchema>;

// ---------------------------------------------------------------- pagamento

/**
 * UC-068 e UC-069. O pagamento é uma TRANSFERÊNCIA da conta de pagamento para
 * a conta do cartão, com `paysInvoiceId`.
 *
 * Não é uma despesa: a compra já foi a despesa, no mês em que aconteceu.
 * Lançar o pagamento como despesa contaria o mesmo dinheiro duas vezes nos
 * relatórios — uma vez na categoria da compra e outra em "cartão".
 */
export const payInvoiceSchema = z.object({
  amountCents: positiveCentsSchema,
  date: isoDateSchema,
  /** De onde sai. Sem isto, usa a conta de pagamento cadastrada no cartão. */
  accountId: uuidSchema.optional(),
  /** `PENDING` agenda o pagamento e **não** quita a fatura (§8.4). */
  status: TransactionStatus.default('CLEARED'),
  notes: z.string().trim().max(2000).nullish(),
});
export type PayInvoiceInput = z.infer<typeof payInvoiceSchema>;

export const payInvoiceResultSchema = z.object({
  transactionId: uuidSchema,
  invoice: invoiceAmountsSchema,
});
export type PayInvoiceResult = z.infer<typeof payInvoiceResultSchema>;

// ------------------------------------------------------------ parcelamento

/** UC-061. O valor informado é o TOTAL da compra, não o da parcela. */
export const createInstallmentsSchema = z.object({
  totalCents: positiveCentsSchema,
  count: z.number().int().min(1).max(72),
  date: isoDateSchema,
  description: descriptionSchema,
  notes: z.string().trim().max(2000).nullish(),
  accountId: uuidSchema,
  categoryId: uuidSchema.nullish(),
  status: TransactionStatus.default('CLEARED'),
  tagIds: z.array(uuidSchema).max(20).default([]),
});
export type CreateInstallmentsInput = z.infer<typeof createInstallmentsSchema>;

export const installmentsResultSchema = z.object({
  groupId: uuidSchema,
  transactionIds: z.array(uuidSchema),
  /** Os valores de cada parcela, já com o resto na primeira. */
  amountsCents: z.array(z.number().int()),
});
export type InstallmentsResult = z.infer<typeof installmentsResultSchema>;

/**
 * UC-062. "Esta e as próximas" — `from` é o número da parcela, 1-based.
 *
 * Sem `from`, vale para a série inteira. Parcela em fatura já paga nunca é
 * tocada, e o resultado diz quantas ficaram de fora: silenciar isso faria a
 * pessoa acreditar que corrigiu a categoria do carnê todo.
 */
export const updateInstallmentsSchema = z.object({
  from: z.coerce.number().int().min(1).optional(),
  description: descriptionSchema.optional(),
  notes: z.string().trim().max(2000).nullish(),
  categoryId: uuidSchema.nullish(),
  /** Valor de CADA parcela alterada, não o total da compra. */
  amountCents: positiveCentsSchema.optional(),
  tagIds: z.array(uuidSchema).max(20).optional(),
});
export type UpdateInstallmentsInput = z.infer<typeof updateInstallmentsSchema>;

export const installmentsChangeSchema = z.object({
  affected: z.number().int(),
  /** Parcelas preservadas por estarem em fatura paga ou fechada. */
  skipped: z.number().int(),
});
export type InstallmentsChangeResult = z.infer<typeof installmentsChangeSchema>;

export const installmentGroupSchema = z.object({
  id: uuidSchema,
  description: z.string(),
  totalCents: z.number().int(),
  installmentCount: z.number().int(),
  firstDate: z.string(),
  transactions: z.array(transactionSchema),
});
export type InstallmentGroupDto = z.infer<typeof installmentGroupSchema>;
