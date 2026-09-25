/**
 * Validação por schema Zod vindo de `@fina/contracts` (§10.1).
 *
 * O MESMO schema valida o formulário no browser e o corpo do request aqui. Não
 * existe DTO duplicado que possa divergir do que o front manda.
 */

import { Injectable, type ArgumentMetadata, type PipeTransform } from '@nestjs/common';
import type { ZodType, ZodTypeDef } from 'zod';

/**
 * Os dois parâmetros de tipo não são cerimônia: um schema com `.default()`,
 * `.transform()` ou `z.coerce` tem entrada DIFERENTE da saída — a query
 * `?page=2` chega como texto e sai como número. Amarrar os dois no mesmo tipo
 * faria justamente os schemas mais úteis pararem de compilar.
 */
@Injectable()
export class ZodValidationPipe<TOut, TIn = unknown> implements PipeTransform<unknown, TOut> {
  constructor(private readonly schema: ZodType<TOut, ZodTypeDef, TIn>) {}

  transform(value: unknown, _metadata: ArgumentMetadata): TOut {
    // O ZodError é convertido em 422 com a lista de campos pelo filtro global
    return this.schema.parse(value);
  }
}

/** Açúcar para usar direto no parâmetro: `@Body(zodBody(schema))`. */
export function zodBody<TOut, TIn>(
  schema: ZodType<TOut, ZodTypeDef, TIn>,
): ZodValidationPipe<TOut, TIn> {
  return new ZodValidationPipe(schema);
}
