/**
 * Contratos da importação de extrato (UC-106 a UC-116) e das regras de
 * categorização (UC-044, UC-045).
 *
 * O que organiza este arquivo: **nada vira transação antes do commit.** O
 * upload responde `202` com um id, o worker cria `ImportRow`s — que não são
 * lançamentos —, a pessoa revisa, e só o `POST /commit` escreve no extrato. É
 * o que permite que "possível duplicata" seja um aviso desmarcável em vez de
 * uma recusa, e é a razão de existir um tipo `ImportRow` separado de
 * `Transaction`.
 */

import { z } from 'zod';
import { ImportSource, ImportStatus, TransactionType } from './enums';
import { uuidSchema } from './common';
import { descriptionSchema } from './transactions';

// ------------------------------------------------------------- mapeamento

/** UC-107. Qual coluna do CSV é o quê, montado no preview do browser. */
export const csvColumnMappingSchema = z.object({
  date: z.string().min(1),
  /** Vazio quando entrada e saída vêm em colunas separadas (`credit`/`debit`). */
  amount: z.string(),
  description: z.string().min(1),
  externalId: z.string().optional(),
  debit: z.string().optional(),
  credit: z.string().optional(),
  /** `DD/MM/YYYY` ou `MM/DD/YYYY`. Declarado, nunca deduzido. */
  dateFormat: z.string().optional(),
  decimalComma: z.boolean().optional(),
  /** Etapa 12: ver `CsvColumnMapping` em `@fina/parsers`. */
  headerRow: z.number().int().min(0).optional(),
  invertSign: z.boolean().optional(),
  skipPattern: z.string().max(200).optional(),
});
export type CsvColumnMappingInput = z.infer<typeof csvColumnMappingSchema>;

/**
 * O corpo do upload.
 *
 * Viaja como `multipart/form-data`, então cada campo chega como TEXTO — e é
 * por isso que `columnMapping` é uma string JSON aqui, e não um objeto: o
 * navegador não tem como mandar um objeto aninhado num campo de formulário.
 */
export const createImportSchema = z.object({
  accountId: uuidSchema,
  source: ImportSource,
  columnMapping: z.string().optional(),
});
export type CreateImportInput = z.infer<typeof createImportSchema>;

export const createImportResultSchema = z.object({
  importId: uuidSchema,
  status: ImportStatus,
});
export type CreateImportResult = z.infer<typeof createImportResultSchema>;

// -------------------------------------------------------------- revisão

export const importRowSchema = z.object({
  id: uuidSchema,
  date: z.string(),
  amountCents: z.number().int(),
  type: TransactionType,
  description: z.string(),
  externalId: z.string().nullable(),

  suggestedCategoryId: z.string().nullable(),
  suggestedCategoryName: z.string().nullable(),

  /** UC-112: a ocorrência prevista que esta linha parece realizar. */
  suggestedPlannedItemId: z.string().nullable(),
  suggestedPlannedItemName: z.string().nullable(),
  suggestedPlannedDate: z.string().nullable(),

  /**
   * UC-110: id da transação parecida. Aviso, não bloqueio — a linha vem
   * desmarcada e a pessoa remarca se as duas compras forem de verdade.
   */
  duplicateOf: z.string().nullable(),
  /** Como o lançamento parecido está escrito, para a pessoa reconhecê-lo. */
  duplicate: z.object({ description: z.string(), date: z.string() }).nullable(),
  /** UC-111: o hash bate com algo APAGADO. Avisa e deixa importar. */
  wasDeletedBefore: z.boolean(),

  selected: z.boolean(),
  /** Preenchido depois do commit. */
  transactionId: z.string().nullable(),
});
export type ImportRowDto = z.infer<typeof importRowSchema>;

export const importBatchSchema = z.object({
  id: uuidSchema,
  accountId: uuidSchema,
  accountName: z.string(),
  source: ImportSource,
  fileName: z.string(),
  status: ImportStatus,
  rowsTotal: z.number().int(),
  rowsNew: z.number().int(),
  rowsDuplicated: z.number().int(),
  error: z.string().nullable(),
  requestedById: z.string(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type ImportBatchDto = z.infer<typeof importBatchSchema>;

export const importDetailSchema = importBatchSchema.extend({
  rows: z.array(importRowSchema),
  /** Avisos do parser: linha de saldo ignorada, rodapé, etc. */
  warnings: z.array(z.string()),
});
export type ImportDetail = z.infer<typeof importDetailSchema>;

export const importListSchema = z.object({ imports: z.array(importBatchSchema) });
export type ImportListResponse = z.infer<typeof importListSchema>;

/**
 * UC-113. Ajustes em lote antes de confirmar.
 *
 * As linhas vêm identificadas uma a uma porque a tela é uma grade em que cada
 * linha pode ter categoria e marcação próprias; mandar um `PATCH` por linha
 * daria cinquenta requisições para uma revisão comum.
 */
export const updateImportRowsSchema = z.object({
  rows: z
    .array(
      z.object({
        id: uuidSchema,
        selected: z.boolean().optional(),
        categoryId: uuidSchema.nullish(),
        description: descriptionSchema.optional(),
        /** `null` recusa a sugestão de casar com o previsto (UC-112). */
        plannedItemId: uuidSchema.nullish(),
      }),
    )
    .min(1)
    .max(1000),
});
export type UpdateImportRowsInput = z.infer<typeof updateImportRowsSchema>;

export const commitImportResultSchema = z.object({
  created: z.number().int(),
  /** Linhas desmarcadas ou recusadas pelo unique do `externalId`. */
  skipped: z.number().int(),
  /** Quantas viraram confirmação de ocorrência prevista (UC-112). */
  confirmedOccurrences: z.number().int(),
});
export type CommitImportResult = z.infer<typeof commitImportResultSchema>;

// ---------------------------------------------------------------- regras

export const categoryRuleSchema = z.object({
  id: uuidSchema,
  pattern: z.string(),
  categoryId: uuidSchema,
  categoryName: z.string(),
  priority: z.number().int(),
  /** Quantas vezes esta regra já sugeriu uma categoria. */
  hits: z.number().int(),
});
export type CategoryRule = z.infer<typeof categoryRuleSchema>;

export const upsertCategoryRuleSchema = z.object({
  pattern: z.string().trim().min(2, 'O padrão precisa de pelo menos dois caracteres').max(120),
  categoryId: uuidSchema,
  /** Menor vem primeiro: é assim que a regra específica ganha da genérica. */
  priority: z.number().int().min(0).max(1000).default(0),
});
export type UpsertCategoryRuleInput = z.infer<typeof upsertCategoryRuleSchema>;

export const categoryRuleListSchema = z.object({ rules: z.array(categoryRuleSchema) });
export type CategoryRuleListResponse = z.infer<typeof categoryRuleListSchema>;

/** UC-045. Rodar o padrão contra o histórico antes de salvar. */
export const testCategoryRuleSchema = z.object({
  pattern: z.string().trim().min(1).max(120),
});
export type TestCategoryRuleInput = z.infer<typeof testCategoryRuleSchema>;

export const testCategoryRuleResultSchema = z.object({
  matched: z.array(z.string()),
  /** Contra quantas descrições o padrão foi testado. */
  total: z.number().int(),
});
export type TestCategoryRuleResult = z.infer<typeof testCategoryRuleResultSchema>;

// -------------------------------------------------------------- progresso

/** O payload de `import.progress` como o SSE o entrega à barra (UC-108). */
export const importProgressSchema = z.object({
  importId: uuidSchema,
  status: ImportStatus,
  processed: z.number().int(),
  total: z.number().int(),
});
export type ImportProgress = z.infer<typeof importProgressSchema>;

export const importFilterSchema = z.object({
  status: ImportStatus.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ImportFilter = z.infer<typeof importFilterSchema>;
