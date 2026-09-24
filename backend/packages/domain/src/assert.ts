import { DomainError } from './errors';

/**
 * Prova, em tempo de compilação, que um `switch` cobriu todos os casos de uma
 * união. Quando um valor novo entra num enum (uma frequência, um status de
 * fatura), todo `switch` que esqueceu dele passa a falhar no build em vez de
 * silenciosamente cair no default.
 */
export function assertNever(value: never, context = 'valor'): never {
  throw new DomainError(`${context} não tratado: ${JSON.stringify(value)}`, 'UNHANDLED_CASE');
}

/** Guarda de invariante interna. A mensagem é para quem mantém o código. */
export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new DomainError(message, 'INVARIANT');
}
