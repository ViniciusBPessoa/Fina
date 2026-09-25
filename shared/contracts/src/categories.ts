/**
 * Contratos de categoria e etiqueta (UC-038 a UC-043).
 *
 * A categoria responde "em que eu gastei"; a etiqueta responde os cortes que
 * não cabem na árvore ("viagem Bahia", "reforma"). Por isso categoria é uma só
 * por lançamento e etiqueta é N–N.
 */

import { z } from 'zod';
import { CategoryNature, CategoryType } from './enums';
import { uuidSchema } from './common';
import { colorSchema } from './accounts';

export const categoryNameSchema = z.string().trim().min(1, 'Dê um nome à categoria').max(60);

const categoryFields = z.object({
  name: categoryNameSchema,
  type: CategoryType,
  /** Árvore de dois níveis: a mãe precisa ser raiz e do mesmo tipo (UC-039). */
  parentId: uuidSchema.nullish(),
  /** Só despesa. Em receita o campo é ignorado e gravado como null (§8.4). */
  nature: CategoryNature.nullish(),
  essential: z.boolean().default(false),
  color: colorSchema.nullish(),
  icon: z.string().max(40).nullish(),
  sortOrder: z.number().int().min(0).default(0),
});

export const createCategorySchema = categoryFields;
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

/**
 * `type` fora do update de propósito: trocar o tipo inverteria o sinal de todo
 * o histórico da categoria de uma vez, e sem aviso. Quem errou o tipo cria a
 * categoria certa e usa `?moveTo=` para migrar (UC-042).
 */
export const updateCategorySchema = categoryFields.omit({ type: true }).partial();
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

export const categorySchema = z.object({
  id: uuidSchema,
  parentId: z.string().nullable(),
  name: z.string(),
  type: CategoryType,
  nature: CategoryNature.nullable(),
  essential: z.boolean(),
  color: z.string().nullable(),
  icon: z.string().nullable(),
  isSystem: z.boolean(),
  sortOrder: z.number().int(),
});
export type Category = z.infer<typeof categorySchema>;

export type CategoryTreeNode = Category & { children: Category[] };

export const categoryTreeSchema = z.object({
  income: z.array(categorySchema.and(z.object({ children: z.array(categorySchema) }))),
  expense: z.array(categorySchema.and(z.object({ children: z.array(categorySchema) }))),
});
export interface CategoryTree {
  income: CategoryTreeNode[];
  expense: CategoryTreeNode[];
}

/**
 * O 409 do UC-042, com números: quantos registros dependem da categoria. Sem
 * isso a tela só conseguiria dizer "está em uso", e quem lê não sabe se são
 * três lançamentos ou três anos deles.
 */
export const categoryUsageSchema = z.object({
  transactions: z.number().int(),
  budgets: z.number().int(),
  plannedItems: z.number().int(),
  rules: z.number().int(),
  total: z.number().int(),
});
export type CategoryUsage = z.infer<typeof categoryUsageSchema>;

// ----------------------------------------------------------------- etiquetas

export const tagNameSchema = z.string().trim().min(1, 'Dê um nome à etiqueta').max(40);

export const createTagSchema = z.object({
  name: tagNameSchema,
  color: colorSchema.nullish(),
});
export type CreateTagInput = z.infer<typeof createTagSchema>;

export const updateTagSchema = createTagSchema.partial();
export type UpdateTagInput = z.infer<typeof updateTagSchema>;

export const tagSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  color: z.string().nullable(),
  /** Quantos lançamentos usam — a tela avisa antes de apagar. */
  usageCount: z.number().int(),
});
export type Tag = z.infer<typeof tagSchema>;
