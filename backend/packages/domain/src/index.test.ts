import { describe, expect, it } from 'vitest';
import { formatCents, clampDayToMonth } from '@fina/utils';
import { DomainError, RuleViolation, assertNever, invariant } from './index';

describe('domain — fundação (etapa 1)', () => {
  it('enxerga os utilitários compartilhados', () => {
    // shared/ é folha: o domínio pode usá-lo, o contrário é proibido (§4.3)
    expect(clampDayToMonth(2026, 2, 31)).toBe(28);
    expect(formatCents(123456).replace(/\u00a0/g, ' ')).toBe('R$ 1.234,56');
  });

  it('erros do domínio não carregam status HTTP', () => {
    const error = new RuleViolation('transferência para a mesma conta', 'SAME_ACCOUNT');
    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('SAME_ACCOUNT');
    expect('status' in error).toBe(false);
  });

  it('assertNever falha quando um caso novo aparece', () => {
    expect(() => assertNever('INESPERADO' as never, 'frequência')).toThrow(DomainError);
  });

  it('invariant só reclama quando a condição é falsa', () => {
    expect(() => invariant(true, 'ok')).not.toThrow();
    expect(() => invariant(false, 'deveria ter parcela')).toThrow('deveria ter parcela');
  });
});
