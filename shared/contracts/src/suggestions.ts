/**
 * Contratos das sugestões (etapa 11).
 *
 * Três sugestões, um contrato: "isto parece uma assinatura", "você já
 * categorizou isto quatro vezes" e "este previsto não acontece há três
 * meses". São perguntas diferentes, mas têm a mesma forma — o sistema propõe,
 * a pessoa aprova ou recusa, e o "não" precisa ser lembrado.
 *
 * A DECISÃO QUE ATRAVESSA O ARQUIVO: nenhuma sugestão vira coisa sozinha.
 * Aprovar uma recorrência chama o endpoint de criar previsto que já existe;
 * aprovar uma regra chama o de criar regra. O servidor não tem um
 * `POST /suggestions/:id/accept` que cria o objeto por dentro, e isso é
 * deliberado: um atalho desses teria a sua própria validação, a sua própria
 * auditoria e o seu próprio jeito de falhar, paralelos aos do caminho normal
 * — dois caminhos para criar a mesma coisa, e o de baixo uso sempre é o que
 * fica para trás. A sugestão PREENCHE o formulário; quem salva é o mesmo
 * código de sempre.
 *
 * Os números que cada sugestão carrega são os FATOS medidos (quantas vezes,
 * de quanto em quanto tempo, quanto variou), nunca um palpite de confiança.
 * O `score` existe só para ordenar a lista — ver `detectRecurring`.
 */

import { z } from 'zod';
import { SuggestionKind } from './enums';
import { centsSchema, isoDateSchema, uuidSchema } from './common';

// ------------------------------------------------------------- recorrência

export const recurringCadenceSchema = z.enum(['WEEKLY', 'MONTHLY', 'YEARLY']);
export type RecurringCadence = z.infer<typeof recurringCadenceSchema>;

export const recurringPriceChangeSchema = z.object({
  fromCents: centsSchema,
  toCents: centsSchema,
  sinceDate: isoDateSchema,
});
export type RecurringPriceChangeDto = z.infer<typeof recurringPriceChangeSchema>;

export const recurringSuggestionSchema = z.object({
  /** A chave do grupo. É o que se grava ao recusar. */
  key: z.string(),
  /** A descrição mais recente, para a pessoa reconhecer a cobrança. */
  label: z.string(),
  type: z.enum(['INCOME', 'EXPENSE']),
  cadence: recurringCadenceSchema,
  dayOfMonth: z.number().int().nullable(),
  dayOfWeek: z.number().int().nullable(),
  amountCents: centsSchema,
  minCents: centsSchema,
  maxCents: centsSchema,
  /** O valor oscila: o previsto deve nascer `VARIABLE`. */
  variable: z.boolean(),
  occurrences: z.number().int(),
  firstDate: isoDateSchema,
  lastDate: isoDateSchema,
  nextExpectedDate: isoDateSchema,
  /** Para preencher o formulário do previsto. */
  accountId: uuidSchema,
  accountName: z.string(),
  categoryId: uuidSchema.nullable(),
  categoryName: z.string().nullable(),
  priceChange: recurringPriceChangeSchema.nullable(),
  score: z.number().int(),
});
export type RecurringSuggestionDto = z.infer<typeof recurringSuggestionSchema>;

// ------------------------------------------------------------------ regras

export const ruleSuggestionSchema = z.object({
  pattern: z.string(),
  categoryId: uuidSchema,
  categoryName: z.string(),
  /** Quantas descrições do histórico este padrão casa. */
  hits: z.number().int(),
  /** Dessas, quantas a pessoa já categorizou nesta categoria. */
  agreeing: z.number().int(),
  dominance: z.number().int(),
  /** Alguns exemplos reais, para a pessoa conferir antes de aprovar. */
  examples: z.array(z.string()),
});
export type RuleSuggestionDto = z.infer<typeof ruleSuggestionSchema>;

// -------------------------------------------------------- previsto parado

export const stalePlannedSchema = z.object({
  plannedItemId: uuidSchema,
  name: z.string(),
  /** Ocorrências vencidas em silêncio — nem realizadas nem dispensadas. */
  missed: z.number().int(),
  lastMissedDate: isoDateSchema,
  /**
   * Nunca nulo: só entra aqui o previsto que JÁ aconteceu alguma vez e
   * parou. Um que nunca se realizou não parou — ver `findStalePlanned`.
   */
  lastRealizedDate: isoDateSchema,
  /** Quanto este previsto reserva por mês na previsão, sem acontecer. */
  amountCents: centsSchema,
});
export type StalePlannedDto = z.infer<typeof stalePlannedSchema>;

// ----------------------------------------------------------------- resposta

export const suggestionsResponseSchema = z.object({
  recurring: z.array(recurringSuggestionSchema),
  rules: z.array(ruleSuggestionSchema),
  stalePlanned: z.array(stalePlannedSchema),
  /** A janela de histórico que foi olhada, para a tela poder dizer. */
  lookbackMonths: z.number().int(),
  /** Quantas transações entraram na conta. Zero explica uma lista vazia. */
  analyzedCount: z.number().int(),
});
export type SuggestionsResponse = z.infer<typeof suggestionsResponseSchema>;

export const suggestionsQuerySchema = z.object({
  /**
   * Quantos meses de histórico olhar. Treze no padrão, e não doze: é o mínimo
   * para que uma cobrança ANUAL apareça duas vezes e possa ser reconhecida
   * como anual em vez de como um gasto único.
   */
  months: z.coerce.number().int().min(3).max(36).default(13),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export type SuggestionsQuery = z.infer<typeof suggestionsQuerySchema>;

export const dismissSuggestionSchema = z.object({
  kind: SuggestionKind,
  /**
   * O assunto recusado: a chave da recorrência, o padrão da regra ou o id do
   * previsto. Ver `SuggestionDismissal` no schema para o porquê de ser o
   * assunto e não um id de sugestão.
   */
  subject: z.string().min(1).max(200),
});
export type DismissSuggestionInput = z.infer<typeof dismissSuggestionSchema>;
