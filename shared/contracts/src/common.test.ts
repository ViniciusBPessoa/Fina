import { describe, expect, it } from 'vitest';
import { MAX_CENTS } from '@fina/utils';
import {
  centsSchema,
  isoDateSchema,
  monthSchema,
  paginationMeta,
  paginationQuerySchema,
  positiveCentsSchema,
} from './common';
import { WORKSPACE_ROLE_RANK, roleAtLeast } from './enums';

describe('centsSchema — dinheiro é inteiro (§8.1)', () => {
  it('aceita inteiro dentro do limite do Int do Postgres', () => {
    expect(centsSchema.parse(0)).toBe(0);
    expect(centsSchema.parse(123456)).toBe(123456);
    expect(centsSchema.parse(MAX_CENTS)).toBe(MAX_CENTS);
    expect(centsSchema.parse(-500)).toBe(-500);
  });

  it('recusa centavo fracionado', () => {
    expect(() => centsSchema.parse(10.5)).toThrow();
  });

  it('recusa valor que estouraria a coluna', () => {
    expect(() => centsSchema.parse(MAX_CENTS + 1)).toThrow();
  });
});

describe('positiveCentsSchema — a direção vem do tipo, não do sinal', () => {
  it('recusa zero e negativo', () => {
    expect(() => positiveCentsSchema.parse(0)).toThrow();
    expect(() => positiveCentsSchema.parse(-100)).toThrow();
    expect(positiveCentsSchema.parse(1)).toBe(1);
  });
});

describe('isoDateSchema — data de negócio sem hora e sem fuso', () => {
  it('aceita YYYY-MM-DD', () => {
    expect(isoDateSchema.parse('2026-07-15')).toBe('2026-07-15');
  });

  it('recusa formato brasileiro e data com hora', () => {
    expect(() => isoDateSchema.parse('15/07/2026')).toThrow();
    expect(() => isoDateSchema.parse('2026-07-15T10:00:00Z')).toThrow();
    expect(() => isoDateSchema.parse('2026-7-15')).toThrow();
  });
});

describe('monthSchema', () => {
  it('aceita YYYY-MM com mês válido', () => {
    expect(monthSchema.parse('2026-01')).toBe('2026-01');
    expect(monthSchema.parse('2026-12')).toBe('2026-12');
  });

  it('recusa mês fora de 01–12', () => {
    expect(() => monthSchema.parse('2026-13')).toThrow();
    expect(() => monthSchema.parse('2026-00')).toThrow();
  });
});

describe('paginação', () => {
  it('aplica os defaults quando a query vem vazia', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, pageSize: 50 });
  });

  it('converte texto da query string em número', () => {
    expect(paginationQuerySchema.parse({ page: '3', pageSize: '20' })).toMatchObject({
      page: 3,
      pageSize: 20,
    });
  });

  it('limita o tamanho da página', () => {
    expect(() => paginationQuerySchema.parse({ pageSize: '5000' })).toThrow();
  });

  it('calcula o total de páginas, sem devolver zero em lista vazia', () => {
    expect(paginationMeta(1, 50, 120)).toEqual({
      page: 1,
      pageSize: 50,
      total: 120,
      totalPages: 3,
    });
    expect(paginationMeta(1, 50, 0).totalPages).toBe(1);
  });
});

describe('roleAtLeast — hierarquia de papéis (§7.1)', () => {
  it('OWNER satisfaz qualquer exigência', () => {
    expect(roleAtLeast('OWNER', 'VIEWER')).toBe(true);
    expect(roleAtLeast('OWNER', 'EDITOR')).toBe(true);
    expect(roleAtLeast('OWNER', 'OWNER')).toBe(true);
  });

  it('EDITOR escreve, mas não administra o workspace', () => {
    expect(roleAtLeast('EDITOR', 'EDITOR')).toBe(true);
    expect(roleAtLeast('EDITOR', 'OWNER')).toBe(false);
  });

  it('VIEWER só lê', () => {
    expect(roleAtLeast('VIEWER', 'VIEWER')).toBe(true);
    expect(roleAtLeast('VIEWER', 'EDITOR')).toBe(false);
  });

  it('a ordem dos papéis é estrita', () => {
    expect(WORKSPACE_ROLE_RANK.OWNER).toBeGreaterThan(WORKSPACE_ROLE_RANK.EDITOR);
    expect(WORKSPACE_ROLE_RANK.EDITOR).toBeGreaterThan(WORKSPACE_ROLE_RANK.VIEWER);
  });
});
