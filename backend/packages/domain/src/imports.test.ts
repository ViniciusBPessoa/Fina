/**
 * Os casos de borda da importação (etapa 9).
 *
 * O teste que sustenta o UC-110 é o das DUAS COMPRAS IGUAIS: elas produzem o
 * mesmo hash de propósito. É isso que faz a segunda aparecer marcada como
 * possível duplicata — e é também por isso que o hash não pode ser unique, o
 * que este arquivo não consegue provar mas o teste de integração prova.
 */

import { describe, expect, it } from 'vitest';
import {
  amountTolerance,
  importHash,
  likelyTransactions,
  matchLaunched,
  matchPlannedOccurrence,
  ruleFor,
  suggestRules,
  testRule,
} from './imports';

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

describe('likelyTransactions', () => {
  const condominio = {
    plannedItemId: 'item-condominio',
    occurrenceDate: '2026-03-10' as const,
    date: '2026-03-10' as const,
    amountCents: 48_000,
    type: 'EXPENSE' as const,
    accountId: 'conta-1',
  };
  const pago = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    date: '2026-03-10',
    amountCents: 48_000,
    type: 'EXPENSE' as const,
    accountId: 'conta-1',
    ...over,
  });
  const ids = (transactions: ReturnType<typeof pago>[]) =>
    likelyTransactions(condominio, transactions).map((t) => t.id);

  it('devolve todos os parecidos, valor mais próximo primeiro e data no empate', () => {
    expect(
      ids([
        pago('perto-no-valor', { amountCents: 48_500 }),
        pago('igual-longe', { date: '2026-03-14' }),
        pago('igual-perto', { date: '2026-03-11' }),
      ]),
    ).toEqual(['igual-perto', 'igual-longe', 'perto-no-valor']);
  });

  it('empate total sai em ordem estável, não na ordem em que chegou', () => {
    expect(ids([pago('b'), pago('a')])).toEqual(['a', 'b']);
  });

  it('a janela e a tolerância são as da importação, com as bordas incluídas', () => {
    expect(
      ids([
        pago('5-dias-antes', { date: '2026-03-05' }),
        pago('5-dias-depois', { date: '2026-03-15' }),
        pago('6-dias', { date: '2026-03-16' }),
        pago('5-por-cento', { amountCents: 50_400 }),
        pago('mais-que-5', { amountCents: 50_401 }),
      ]),
    ).toEqual(['5-dias-antes', '5-dias-depois', '5-por-cento']);
  });

  it('outra conta e outro tipo nunca são sugeridos', () => {
    expect(
      ids([pago('outra', { accountId: 'conta-2' }), pago('entrou', { type: 'INCOME' })]),
    ).toEqual([]);
  });

  it('adiada procura em volta da data NOVA', () => {
    const adiada = { ...condominio, date: '2026-03-25' as const };
    expect(
      likelyTransactions(adiada, [
        pago('na-original'),
        pago('na-nova', { date: '2026-03-26' }),
      ]).map((t) => t.id),
    ).toEqual(['na-nova']);
  });

  it('sem estimativa não sugere nada, nem o de centavos', () => {
    expect(
      likelyTransactions({ ...condominio, amountCents: 0 }, [pago('bala', { amountCents: 50 })]),
    ).toEqual([]);
  });

  it('concorda com a importação sobre o que casa', () => {
    for (const amountCents of [45_599, 45_600, 48_000, 50_400, 50_401]) {
      const linha = pago('linha', { amountCents });
      expect(likelyTransactions(condominio, [linha]).length === 1).toBe(
        matchPlannedOccurrence(linha, [condominio]) !== null,
      );
    }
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

// ---------------------------------------------- regras aprendidas (etapa 11)

describe('suggestRules', () => {
  const linha = (description: string, categoryId: string) => ({ description, categoryId });

  it('quatro linhas com a mesma palavra na mesma categoria viram sugestão', () => {
    const [s, ...resto] = suggestRules(
      [
        linha('UBER TRIP 4471', 'transporte'),
        linha('UBER TRIP 8830', 'transporte'),
        linha('UBER TRIP 1209', 'transporte'),
        linha('UBER EATS 7781', 'transporte'),
      ],
      [],
    );

    expect(resto).toEqual([]);
    expect(s!.pattern).toBe('uber');
    expect(s!.categoryId).toBe('transporte');
    expect(s!.hits).toBe(4);
    expect(s!.dominance).toBe(100);
  });

  it('palavra ambígua NÃO vira regra', () => {
    // "mercado" aparece em duas categorias quase meio a meio: virar regra
    // faria metade das linhas ser sugerida errada todo mês.
    const found = suggestRules(
      [
        linha('MERCADO BOM PRECO', 'alimentacao'),
        linha('MERCADO BOM PRECO', 'alimentacao'),
        linha('MERCADO LIVRE', 'casa'),
        linha('MERCADO LIVRE', 'casa'),
      ],
      [],
    );

    expect(found.map((s) => s.pattern)).not.toContain('mercado');
  });

  it('mas o par de palavras desambigua e é sugerido', () => {
    const found = suggestRules(
      [
        linha('MERCADO BOM PRECO', 'alimentacao'),
        linha('MERCADO BOM PRECO', 'alimentacao'),
        linha('MERCADO BOM PRECO', 'alimentacao'),
        linha('MERCADO LIVRE', 'casa'),
        linha('MERCADO LIVRE', 'casa'),
        linha('MERCADO LIVRE', 'casa'),
      ],
      [],
    );

    const patterns = found.map((s) => s.pattern);
    expect(patterns).toContain('mercado bom');
    expect(patterns).toContain('mercado livre');
    expect(patterns).not.toContain('mercado');
  });

  it('duas linhas não bastam', () => {
    expect(suggestRules([linha('SPOTIFY BR', 'lazer'), linha('SPOTIFY BR', 'lazer')], [])).toEqual(
      [],
    );
  });

  it('não propõe o que uma regra existente já cobre', () => {
    const found = suggestRules(
      [
        linha('UBER TRIP 1', 'transporte'),
        linha('UBER TRIP 2', 'transporte'),
        linha('UBER TRIP 3', 'transporte'),
      ],
      [{ id: 'r1', pattern: 'UBER', categoryId: 'transporte', priority: 0 }],
    );

    expect(found).toEqual([]);
  });

  it('nem o padrão mais amplo que uma regra que a pessoa escreveu estreita', () => {
    const found = suggestRules(
      [
        linha('UBER TRIP 1', 'transporte'),
        linha('UBER TRIP 2', 'transporte'),
        linha('UBER TRIP 3', 'transporte'),
      ],
      [{ id: 'r1', pattern: 'UBER TRIP', categoryId: 'transporte', priority: 0 }],
    );

    expect(found.map((s) => s.pattern)).not.toContain('uber');
  });

  it('descarta o redundante: mantém "uber", não "uber trip", na mesma categoria', () => {
    const found = suggestRules(
      [
        linha('UBER TRIP 1', 'transporte'),
        linha('UBER TRIP 2', 'transporte'),
        linha('UBER TRIP 3', 'transporte'),
        linha('UBER 4', 'transporte'),
      ],
      [],
    );

    expect(found.map((s) => s.pattern)).toEqual(['uber']);
  });

  it('ignora palavra curta, que casaria qualquer coisa', () => {
    const found = suggestRules(
      [
        linha('PG DE CONTA LUZ', 'casa'),
        linha('PG DE CONTA AGUA', 'casa'),
        linha('PG DE CONTA GAS', 'casa'),
      ],
      [],
    );

    expect(found.map((s) => s.pattern)).not.toContain('pg');
    expect(found.map((s) => s.pattern)).not.toContain('de');
  });

  it('sugestão recusada não volta', () => {
    const linhas = [
      linha('UBER TRIP 1', 'transporte'),
      linha('UBER TRIP 2', 'transporte'),
      linha('UBER TRIP 3', 'transporte'),
    ];

    expect(
      suggestRules(linhas, [], { exclude: new Set(['uber']) }).map((s) => s.pattern),
    ).not.toContain('uber');
  });

  it('o que a sugestão promete é o que uma regra com aquele padrão casaria', () => {
    const linhas = [
      linha('NETFLIX.COM 4471', 'lazer'),
      linha('NETFLIX.COM 8830', 'lazer'),
      linha('NETFLIX.COM 1209', 'lazer'),
    ];

    const [s] = suggestRules(linhas, []);
    const prova = testRule(
      s!.pattern,
      linhas.map((l) => l.description),
    );

    expect(prova.matched).toHaveLength(s!.hits);
  });
});

describe('matchLaunched — o que já foi lançado à mão (UC-110)', () => {
  const linha = (over: Partial<Parameters<typeof matchLaunched>[0][number]> = {}) => ({
    date: '2026-11-04',
    amountCents: 5_490,
    type: 'EXPENSE' as const,
    description: 'IFOOD *IFOOD',
    ...over,
  });
  const lancado = (id: string, over: Partial<ReturnType<typeof linha>> = {}) => ({
    id,
    ...linha({ date: '2026-11-03', description: 'Ifood', ...over }),
  });

  it('reconhece a compra que o banco escreve de outro jeito, um dia depois', () => {
    expect([...matchLaunched([linha()], [lancado('a')])]).toEqual([[0, 'a']]);
  });

  it('a descrição não é exigida', () => {
    const almoco = lancado('a', { description: 'Almoço com a Júlia' });
    expect(matchLaunched([linha()], [almoco]).get(0)).toBe('a');
  });

  it('valor diferente, direção diferente ou mais de três dias não casam', () => {
    expect(matchLaunched([linha()], [lancado('a', { amountCents: 5_491 })]).size).toBe(0);
    expect(matchLaunched([linha()], [lancado('a', { type: 'INCOME' })]).size).toBe(0);
    expect(matchLaunched([linha()], [lancado('a', { date: '2026-10-31' })]).size).toBe(0);
    expect(matchLaunched([linha()], [lancado('a', { date: '2026-11-01' })]).size).toBe(1);
  });

  it('um lançamento responde por uma linha só', () => {
    const casadas = matchLaunched([linha(), linha()], [lancado('a')]);
    expect([...casadas]).toEqual([[0, 'a']]);
  });

  it('a linha parecida ganha da que veio antes no arquivo', () => {
    const casadas = matchLaunched(
      [linha({ description: 'PADARIA DO ZE' }), linha()],
      [lancado('a')],
    );
    expect([...casadas]).toEqual([[1, 'a']]);
  });

  it('com nomes que não ajudam, vale a data mais perto', () => {
    const casadas = matchLaunched(
      [linha()],
      [
        lancado('longe', { description: 'Almoço', date: '2026-11-02' }),
        lancado('perto', { description: 'Jantar', date: '2026-11-04' }),
      ],
    );
    expect(casadas.get(0)).toBe('perto');
  });

  it('número em comum não faz dois nomes parecidos', () => {
    const casadas = matchLaunched(
      [linha({ description: 'PIX 123456' })],
      [
        lancado('numero', { description: 'Boleto 123456', date: '2026-11-02' }),
        lancado('perto', { description: 'Aluguel', date: '2026-11-04' }),
      ],
    );
    expect(casadas.get(0)).toBe('perto');
  });
});
