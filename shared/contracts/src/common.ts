/**
 * Formatos que toda rota da API usa: erro, paginação e os tipos primitivos do
 * domínio (dinheiro, data de negócio, id). §10 do ARQUITETURA.md.
 */

import { z } from 'zod';
import { MAX_CENTS } from '@fina/utils';

export const uuidSchema = z.string().uuid();

/** Data de negócio `YYYY-MM-DD`, sem hora e sem fuso (§8.1). */
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data precisa estar no formato YYYY-MM-DD')
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Data inexistente');

/** Mês de referência `YYYY-MM`, usado em orçamento, fatura e previsão. */
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês precisa ser YYYY-MM');

/** Dinheiro: inteiro em centavos, sempre. Nunca `float` (§8.1). */
export const centsSchema = z
  .number()
  .int('Dinheiro precisa ser inteiro em centavos')
  .min(-MAX_CENTS)
  .max(MAX_CENTS);

/** Valor de lançamento: positivo. A direção vem do `type` (§8.1). */
export const positiveCentsSchema = centsSchema.positive('O valor precisa ser maior que zero');

/**
 * Dinheiro vindo de QUERY STRING.
 *
 * Na URL tudo é texto: `?minCents=100000` chega como `"100000"` e o
 * `centsSchema` recusa com "expected number, received string". É o mesmo
 * motivo de `page` e `pageSize` usarem `z.coerce` logo abaixo — e a razão de
 * este schema existir em vez de espalhar `z.coerce.number()` por cada filtro.
 */
export const centsQuerySchema = z.coerce
  .number()
  .int('Dinheiro precisa ser inteiro em centavos')
  .min(-MAX_CENTS)
  .max(MAX_CENTS);

// --------------------------------------------------------------------- erro

export const errorResponseSchema = z.object({
  statusCode: z.number().int(),
  error: z.string(),
  message: z.string(),
  details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  requestId: z.string(),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

// ---------------------------------------------------------------- listagens

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  sort: z.string().optional(),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const paginationMetaSchema = z.object({
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
  totalPages: z.number().int(),
});
export type PaginationMeta = z.infer<typeof paginationMetaSchema>;

/** `{ data, meta }` — o envelope de toda listagem (§10). */
export function paginatedSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({ data: z.array(item), meta: paginationMetaSchema });
}

export interface Paginated<T> {
  data: T[];
  meta: PaginationMeta;
}

export function paginationMeta(page: number, pageSize: number, total: number): PaginationMeta {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

// ----------------------------------------------------------------- health

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string(),
  version: z.string(),
  uptimeSeconds: z.number(),
  checks: z.record(z.string(), z.enum(['ok', 'fail', 'skipped'])),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
