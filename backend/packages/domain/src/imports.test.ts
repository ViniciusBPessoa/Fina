/**
 * Os casos de borda da importação (etapa 9).
 *
 * O teste que sustenta o UC-110 é o das DUAS COMPRAS IGUAIS: elas produzem o
 * mesmo hash de propósito. É isso que faz a segunda aparecer marcada como
 * possível duplicata — e é também por isso que o hash não pode ser unique, o
 * que este arquivo não consegue provar mas o teste de integração prova.
 */

import { describe, expect, it } from 'vitest';
import { amountTolerance, importHash, matchPlannedOccurrence, ruleFor, testRule } from './imports';

const base = {
  accountId: 'conta-1',
  date: '2026-03-10',
  amountCents: 1_200,
  description: 'Padaria do Zé',
};

describe('importHash', () => {
  it('duas linhas idênticas produzem o mesmo hash', () => {
    expect(importHash(base)).toBe(importHash({ ...base }));
  });

  it('a mesma compra escrita de formas diferentes produz o MESMO hash', () => {
    // É o caso real: o banco muda a caixa e a acentuação entre dois arquivos.
    expect(importHash({ ...base, description: 'PADARIA DO ZE' })).toBe(importHash(base));
    expect(importHash({ ...base, description: '  padaria  do  zé  ' })).toBe(importHash(base));
  });

  it('qualquer campo relevante diferente muda o hash', () => {
    expect(importHash({ ...base, amountCents: 1_201 })).not.toBe(importHash(base));
    expect(importHash({ ...base, date: '2026-03-11' })).not.toBe(importHash(base));
    expect(importHash({ ...base, accountId: 'conta-2' })).not.toBe(importHash(base));
    expect(importHash({ ...base, description: 'Padaria da Ana' })).not.toBe(importHash(base));
  });

  it('o externalId separa duas linhas que de resto seriam iguais', () => {
    const a = importHash({ ...base, externalId: 'FIT1' });
    const b = importHash({ ...base, externalId: 'FIT2' });

    expect(a).not.toBe(b);
    expect(a).not.toBe(importHash(base));
  });

  it('é estável entre execuções — o hash vai para o banco e é comparado depois', () => {
    expect(importHash(base)).toBe(importHash(base));
    expect(importHash(base)).toHaveLength(32);
  });
});

describe('matchPlannedOccurrence', () => {
  const luz = {
    plannedItemId: 'item-luz',
    occurrenceDate: '2026-03-10' as const,
    date: '2026-03-10' as const,
    amountCents: 18_000,
    type: 'EXPENSE' as const,
    accountId: 'conta-1',
  };

  it('casa a linha com a ocorrência prevista mesmo com valor diferente', () => {
    const match = matchPlannedOccurrence(
      { date: '2026-03-12', amountCents: 18_643, type: 'EXPENSE', accountId: 'conta-1' },
      [luz],
    );

    expect(match?.plannedItemId).toBe('item-luz');
  });

  it('valor fora da tolerância não casa', () => {
    const match = matchPlannedOccurrence(
      { date: '2026-03-10', amountCents: 25_000, type: 'EXPENSE', accountId: 'conta-1' },
      [luz],
    );

    expect(match).toBeNull();
  });

  it('data fora da janela não casa', () => {
    const match = matchPlannedOccurrence(
      { date: '2026-03-20', amountCents: 18_000, type: 'EXPENSE', accountId: 'conta-1' },
      [luz],
    );

    expect(match).toBeNull();
  });

  it('conta diferente nunca casa, por mais parecido que seja', () => {
    const match = matchPlannedOccurrence(
      { date: '2026-03-10', amountCents: 18_000, type: 'EXPENSE', accountId: 'outra' },
      [luz],
    );

    expect(match).toBeNull();
  });

  it('tipo diferente nunca casa: R$ 180 que ENTROU não é a conta de luz', () => {
    const match = matchPlannedOccurrence(
      { date: '2026-03-10', amountCents: 18_000, type: 'INCOME', accountId: 'conta-1' },
      [luz],
    );

    expect(match).toBeNull();
  });

  it('entre duas candidatas, ganha a do valor mais próximo', () => {
    const agua = { ...luz, plannedItemId: 'item-agua', amountCents: 18_500 };

    const match = matchPlannedOccurrence(
      { date: '2026-03-10', amountCents: 18_400, type: 'EXPENSE', accountId: 'conta-1' },
      [luz, agua],
    );

    expect(match?.plannedItemId).toBe('item-agua');
  });

  it('valores empatados: ganha a data mais próxima', () => {
    const longe = { ...luz, plannedItemId: 'item-longe', date: '2026-03-14' as const };

    const match = matchPlannedOccurrence(
      { date: '2026-03-11', amountCents: 18_000, type: 'EXPENSE', accountId: 'conta-1' },
      [longe, luz],
    );

    expect(match?.plannedItemId).toBe('item-luz');
  });

  it('a ocorrência ADIADA casa pela data em que aparece, não pela original', () => {
    const adiada = { ...luz, occurrenceDate: '2026-03-10' as const, date: '2026-03-25' as const };

    const match = matchPlannedOccurrence(
      { date: '2026-03-26', amountCents: 18_000, type: 'EXPENSE', accountId: 'conta-1' },
      [adiada],
    );

    // Mas a identidade devolvida continua sendo a data ORIGINAL (UC-084).
    expect(match?.occurrenceDate).toBe('2026-03-10');
  });

  it('sem candidatas devolve null', () => {
    expect(
      matchPlannedOccurrence(
        { date: '2026-03-10', amountCents: 18_000, type: 'EXPENSE', accountId: 'conta-1' },
        [],
      ),
    ).toBeNull();
  });
});

describe('amountTolerance', () => {
  it('é percentual nos valores grandes', () => {
    expect(amountTolerance(100_000)).toBe(5_000);
  });

  it('tem piso de R$ 1,00 nos pequenos, senão nada casaria', () => {
    expect(amountTolerance(500)).toBe(100);
  });
});

describe('ruleFor', () => {
  const regras = [
    { id: 'r1', pattern: 'mercado', categoryId: 'cat-mercado', priority: 10 },
    { id: 'r2', pattern: 'mercado sao joao', categoryId: 'cat-especifico', priority: 1 },
    { id: 'r3', pattern: 'uber', categoryId: 'cat-transporte', priority: 5 },
  ];

  it('a regra de menor prioridade ganha — a específica vence a genérica', () => {
    expect(ruleFor('MERCADO SAO JOAO LTDA', regras)?.categoryId).toBe('cat-especifico');
  });

  it('a genérica ainda pega o que a específica não pega', () => {
    expect(ruleFor('MERCADO DA ESQUINA', regras)?.categoryId).toBe('cat-mercado');
  });

  it('ignora acento, caixa e pontuação nos dois lados', () => {
    const acentuada = [{ id: 'r', pattern: 'farmácia', categoryId: 'cat', priority: 0 }];
    expect(ruleFor('FARMACIA POPULAR', acentuada)?.categoryId).toBe('cat');
  });

  it('descrição que não casa com nada devolve null', () => {
    expect(ruleFor('POSTO IPIRANGA', regras)).toBeNull();
  });

  it('padrão vazio nunca casa — senão casaria com tudo', () => {
    expect(
      ruleFor('QUALQUER COISA', [{ id: 'r', pattern: '  ', categoryId: 'c', priority: 0 }]),
    ).toBeNull();
  });

  it('caractere especial no padrão é texto, não regex', () => {
    // `.*` como regex casaria com tudo. Como substring, casa com nada.
    expect(
      ruleFor('MERCADO', [{ id: 'r', pattern: '.*', categoryId: 'c', priority: 0 }]),
    ).toBeNull();
  });
});

describe('testRule', () => {
  it('mostra o que a regra casaria antes de salvar (UC-045)', () => {
    const result = testRule('uber', ['UBER TRIP', 'Uber Eats', 'PADARIA']);

    expect(result.matched).toEqual(['UBER TRIP', 'Uber Eats']);
    expect(result.total).toBe(3);
  });

  it('padrão vazio não casa com nada', () => {
    expect(testRule('', ['UBER']).matched).toEqual([]);
  });
});
