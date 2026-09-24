import { describe, expect, it } from 'vitest';
import { isUuid, uuidv7 } from './uuid';

describe('uuidv7', () => {
  it('gera um uuid válido na versão 7', () => {
    const id = uuidv7();
    expect(isUuid(id)).toBe(true);
    expect(id[14]).toBe('7'); // versão
    expect(['8', '9', 'a', 'b']).toContain(id[19]); // variante RFC 4122
  });

  it('não repete', () => {
    const ids = new Set(Array.from({ length: 5000 }, () => uuidv7()));
    expect(ids.size).toBe(5000);
  });

  it('sai ordenado por tempo de criação — é o motivo de usar v7', () => {
    const antes = uuidv7(1_700_000_000_000);
    const depois = uuidv7(1_700_000_001_000);
    expect(antes < depois).toBe(true);
  });

  it('isUuid recusa o que não é uuid', () => {
    expect(isUuid('nao-e-uuid')).toBe(false);
    expect(isUuid('')).toBe(false);
  });
});
