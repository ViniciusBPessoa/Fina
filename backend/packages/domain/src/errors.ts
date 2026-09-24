/**
 * Erros do domínio. Não carregam status HTTP: o domínio não sabe que existe
 * HTTP (§4.3). Quem traduz para status é o filtro de exceção da API.
 */

export class DomainError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

/** Uma regra de negócio foi violada: transferência para a mesma conta, etc. */
export class RuleViolation extends DomainError {
  constructor(message: string, code: string) {
    super(message, code);
    this.name = 'RuleViolation';
  }
}
