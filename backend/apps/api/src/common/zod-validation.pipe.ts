/**
 * Validação por schema Zod vindo de `@fina/contracts` (§10.1).
 *
 * O MESMO schema valida o formulário no browser e o corpo do request aqui. Não
 * existe DTO duplicado que possa divergir do que o front manda.
 */

import { Injectable, type ArgumentMetadata, type PipeTransform } from '@nestjs/common';
import type { ZodSchema } from 'zod';

@Injectable()
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown, _metadata: ArgumentMetadata): T {
    // O ZodError é convertido em 422 com a lista de campos pelo filtro global
    return this.schema.parse(value);
  }
}

/** Açúcar para usar direto no parâmetro: `@Body(zodBody(schema))`. */
export function zodBody<T>(schema: ZodSchema<T>): ZodValidationPipe<T> {
  return new ZodValidationPipe(schema);
}
