/**
 * Contratos de lançamento (UC-046 a UC-055, UC-058).
 *
 * A decisão que organiza este arquivo inteiro: **transferência é UM registro**,
 * não dois (UC-048). `accountId` é a origem, `toAccountId` é o destino, e o
 * saldo das duas contas sai do mesmo lançamento. Dois registros espelhados
 * dariam o mesmo saldo e um relatório errado — a transferência apareceria como
 * despesa numa conta e receita na outra, inflando as duas pontas.
 */

import { z } from 'zod';
import { TransactionStatus, TransactionType } from './enums';
import { AuditAction } from './enums';
import { centsQuerySchema, isoDateSchema, positiveCentsSchema, uuidSchema } from './common';

export const descriptionSchema = z.string().trim().min(1, 'Descreva o lançamento').max(200);

const transactionFields = z.object({
  type: TransactionType,
  status: TransactionStatus.default('CLEARED'),
  date: isoDateSchema,
  amountCents: positiveCentsSchema,
  description: descriptionSchema,
  notes: z.string().trim().max(2000).nullish(),
  accountId: uuidSchema,
  toAccountId: uuidSchema.nullish(),
  categoryId: uuidSchema.nullish(),
  tagIds: z.array(uuidSchema).max(20).default([]),
});

/**
 * A forma do lançamento (§8.4). Vale igual na criação e na edição — por isso
 * mora aqui e é reaproveitada pelo `core` depois de juntar o que já existia
 * com o que veio no PATCH.
 */
export function checkTransactionShape(
  value: {
    type?: string;
    accountId?: string;
    toAccountId?: string | null;
    categoryId?: string | null;
  },
  ctx: z.RefinementCtx,
): void {
  if (value.type === 'TRANSFER') {
    if (!value.toAccountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['toAccountId'],
        message: 'Transferência precisa de conta de destino',
      });
    } else if (value.toAccountId === value.accountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['toAccountId'],
        message: 'A conta de destino precisa ser diferente da de origem',
      });
    }
    if (value.categoryId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['categoryId'],
        message: 'Transferência não tem categoria: não é receita nem despesa',
      });
    }
    return;
  }

  if (value.toAccountId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['toAccountId'],
      message: 'Só transferência tem conta de destino',
    });
  }
}

export const createTransactionSchema = transactionFields.superRefine(checkTransactionShape);
export type CreateTransactionInput = z.infer<typeof createTransactionSchema>;

/**
 * Sem `superRefine` aqui: um PATCH que só muda a data não carrega `type` nem
 * `accountId`, e a checagem de forma precisa rodar sobre o registro JÁ
 * mesclado. Ela acontece no `core`, com a mesma função acima.
 */
export const updateTransactionSchema = transactionFields.partial();
export type UpdateTransactionInput = z.infer<typeof updateTransactionSchema>;

// -------------------------------------------------------------------- filtros

/**
 * UC-055. Todo filtro aqui vira query string, e a tela guarda na URL: o
 * recorte que a pessoa montou é compartilhável e sobrevive ao reload.
 */
export const transactionFilterSchema = z.object({
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  accountId: uuidSchema.optional(),
  categoryId: uuidSchema.optional(),
  /**
   * Só o que ficou SEM categoria (etapa 11).
   *
   * Um booleano separado, e não um valor especial em `categoryId`, porque as
   * duas coisas são perguntas diferentes: `categoryId` pede uma categoria, e
   * nenhuma categoria é justamente o que não cabe nesse campo. Serve ao passo
   * do fecho do mês, onde o problema é achar 7 lançamentos entre 300.
   *
   * `TRANSFER` nunca entra: transferência não tem categoria por regra (§8.4),
   * e incluí-la aqui mostraria uma pendência impossível de resolver.
   */
  uncategorized: z
    .enum(['1', 'true'])
    .transform(() => true)
    .optional(),
  tagId: uuidSchema.optional(),
  type: TransactionType.optional(),
  status: TransactionStatus.optional(),
  /** Busca em descrição e observações, sem diferenciar maiúsculas. */
  q: z.string().trim().max(120).optional(),
  // `centsQuerySchema` e não `centsSchema`: estes dois chegam pela URL, como
  // texto (§10).
  minCents: centsQuerySchema.optional(),
  maxCents: centsQuerySchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  /** `campo:direção` — `date:desc` (padrão), `amount:asc`, `description:asc`. */
  sort: z.enum(['date:desc', 'date:asc', 'amount:desc', 'amount:asc']).default('date:desc'),
});
export type TransactionFilter = z.infer<typeof transactionFilterSchema>;

// ------------------------------------------------------------------ resposta

export const transactionSchema = z.object({
  id: uuidSchema,
  type: TransactionType,
  status: TransactionStatus,
  date: z.string(),
  amountCents: z.number().int(),
  description: z.string(),
  notes: z.string().nullable(),
  accountId: z.string(),
  accountName: z.string(),
  toAccountId: z.string().nullable(),
  toAccountName: z.string().nullable(),
  categoryId: z.string().nullable(),
  categoryName: z.string().nullable(),
  categoryColor: z.string().nullable(),
  tags: z.array(z.object({ id: z.string(), name: z.string(), color: z.string().nullable() })),
  isAdjustment: z.boolean(),
  /** Presente quando o lançamento nasceu de um previsto (etapa 4). */
  plannedItemId: z.string().nullable(),
  /**
   * QUAL ocorrência este lançamento realizou: a data ORIGINAL dela, mesmo que
   * tenha sido adiada. Sem este campo não há como voltar do lançamento para a
   * ocorrência — e é o par `(plannedItemId, plannedDate)` que a identifica.
   */
  plannedDate: isoDateSchema.nullable(),

  /**
   * Cartão (etapa 8). `invoiceId` aparece em compra ou estorno lançado na
   * conta do cartão; `paysInvoiceId`, na transferência que paga a fatura.
   *
   * `installmentCount` vem do grupo e não da transação: é ele que permite
   * escrever "2 de 5" sem uma segunda requisição por linha da tabela.
   */
  invoiceId: z.string().nullable(),
  paysInvoiceId: z.string().nullable(),
  installmentGroupId: z.string().nullable(),
  installmentNumber: z.number().int().nullable(),
  installmentCount: z.number().int().nullable(),

  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
});
export type Transaction = z.infer<typeof transactionSchema>;

/**
 * Os totais do recorte filtrado, não da página. É o que responde "quanto eu
 * gastei com isso" sem obrigar a somar a tabela na mão.
 *
 * Transferência fica de fora das duas somas de propósito (UC-048): ela não é
 * receita nem despesa, só dinheiro mudando de lugar.
 */
export const transactionSummarySchema = z.object({
  incomeCents: z.number().int(),
  expenseCents: z.number().int(),
  transferCents: z.number().int(),
  netCents: z.number().int(),
  count: z.number().int(),
});
export type TransactionSummary = z.infer<typeof transactionSummarySchema>;

// --------------------------------------------------------------------- lote

/** UC-054. Um `AuditLog` por lote e um evento só, não um por item. */
export const bulkTransactionSchema = z.object({
  ids: z.array(uuidSchema).min(1, 'Selecione ao menos um lançamento').max(500),
  action: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('setCategory'), categoryId: uuidSchema }),
    z.object({ kind: z.literal('setStatus'), status: TransactionStatus }),
    z.object({ kind: z.literal('addTag'), tagId: uuidSchema }),
    z.object({ kind: z.literal('removeTag'), tagId: uuidSchema }),
    z.object({ kind: z.literal('delete') }),
  ]),
});
export type BulkTransactionInput = z.infer<typeof bulkTransactionSchema>;

export const bulkResultSchema = z.object({
  affected: z.number().int(),
  /** Id do registro de auditoria do lote, para achar depois. */
  auditId: z.string(),
});
export type BulkResult = z.infer<typeof bulkResultSchema>;

// ---------------------------------------------------------------- auditoria

/** UC-058. A linha do tempo de um lançamento. */
export const auditEntrySchema = z.object({
  id: uuidSchema,
  action: AuditAction,
  at: z.string(),
  userId: z.string(),
  userName: z.string(),
  requestId: z.string().nullable(),
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;
