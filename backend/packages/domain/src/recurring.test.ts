/**
 * A detecção de recorrência (etapa 11).
 *
 * O risco deste algoritmo não é deixar de achar uma assinatura — é ACHAR
 * assinatura onde não há. Uma sugestão falsa custa mais que uma ausente: a
 * ausente deixa a previsão como estava, e a falsa cria um previsto que reserva
 * dinheiro todo mês para uma despesa que não vem. Por isso a maior parte
 * destes testes é sobre o que o detector precisa RECUSAR.
 */

import { describe, expect, it } from 'vitest';
import {
  detectRecurring,
  findStalePlanned,
  recurrenceKey,
  type RecurringCandidateInput,
  type StalePlannedInput,
} from './recurring';

const tx = (
  date: string,
  amountCents: number,
  description: string,
  extra: Partial<RecurringCandidateInput> = {},
): RecurringCandidateInput => ({
  date,
  amountCents,
  type: 'EXPENSE',
  description,
  categoryId: 'cat-1',
  accountId: 'acc-1',
  ...extra,
});

/** Uma cobrança por mês, no mesmo dia, pelo mesmo valor. */
const mensal = (
  months: readonly string[],
  day: string,
  amountCents: number,
  description = 'NETFLIX.COM',
): RecurringCandidateInput[] => months.map((m) => tx(`${m}-${day}`, amountCents, description));

describe('recurrenceKey', () => {
  it('descarta o identificador que muda a cada cobrança', () => {
    expect(recurrenceKey('NETFLIX.COM 4471')).toBe(recurrenceKey('NETFLIX.COM 8830'));
  });

  it('normaliza acento e caixa', () => {
    expect(recurrenceKey('Farmácia São João')).toBe(recurrenceKey('FARMACIA SAO JOAO'));
  });

  it('guarda apenas as três primeiras palavras', () => {
    expect(recurrenceKey('mercado livre pagamento parcela extra')).toBe('mercado livre pagamento');
  });

  it('descrição só de números vira chave vazia', () => {
    expect(recurrenceKey('123456 7890')).toBe('');
  });
});

describe('detectRecurring — o que ele deve achar', () => {
  it('seis cobranças mensais iguais: mensal, valor fixo', () => {
    const [s, ...resto] = detectRecurring(
      mensal(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'], '12', 3990),
    );

    expect(resto).toEqual([]);
    expect(s!.cadence).toBe('MONTHLY');
    expect(s!.dayOfMonth).toBe(12);
    expect(s!.amountCents).toBe(3990);
    expect(s!.variable).toBe(false);
    expect(s!.occurrences).toBe(6);
    expect(s!.nextExpectedDate).toBe('2026-07-12');
  });

  it('valor que oscila muito vira VARIABLE, com a mediana no valor', () => {
    const luz = [
      tx('2026-01-20', 18_000, 'ENEL DISTRIBUICAO'),
      tx('2026-02-20', 25_000, 'ENEL DISTRIBUICAO'),
      tx('2026-03-20', 21_000, 'ENEL DISTRIBUICAO'),
      tx('2026-04-20', 30_000, 'ENEL DISTRIBUICAO'),
    ];

    const [s] = detectRecurring(luz);

    expect(s!.variable).toBe(true);
    expect(s!.amountCents).toBe(23_000); // mediana de 18k, 21k, 25k, 30k
    expect(s!.minCents).toBe(18_000);
    expect(s!.maxCents).toBe(30_000);
  });

  it('semanal é reconhecido pelo dia da semana', () => {
    const feira = ['2026-01-03', '2026-01-10', '2026-01-17', '2026-01-24'].map((d) =>
      tx(d, 8000, 'FEIRA DO BAIRRO'),
    );

    const [s] = detectRecurring(feira);

    expect(s!.cadence).toBe('WEEKLY');
    expect(s!.dayOfWeek).toBe(6); // sábado
    expect(s!.dayOfMonth).toBeNull();
    expect(s!.nextExpectedDate).toBe('2026-01-31');
  });

  it('anual: IPVA de três anos seguidos', () => {
    const ipva = ['2024-03-10', '2025-03-12', '2026-03-11'].map((d) => tx(d, 120_000, 'IPVA 2026'));

    const [s] = detectRecurring(ipva);

    expect(s!.cadence).toBe('YEARLY');
    expect(s!.occurrences).toBe(3);
  });

  it('o rótulo é a descrição MAIS RECENTE, que é a que a pessoa acabou de ver', () => {
    const [s] = detectRecurring([
      tx('2026-01-05', 2990, 'SPOTIFY BR 4471'),
      tx('2026-02-05', 2990, 'SPOTIFY BR 8830'),
      tx('2026-03-05', 2990, 'SPOTIFY BR 1209'),
    ]);

    expect(s!.label).toBe('SPOTIFY BR 1209');
  });

  /**
   * LIMITAÇÃO CONHECIDA, e deliberada.
   *
   * A chave são as primeiras palavras, então inserir uma palavra no nome
   * ("SPOTIFY BR" → "SPOTIFY DUO BR") começa um grupo novo, e as cobranças
   * antigas não contam para a sugestão nova. O preço de afrouxar a chave para
   * cobrir este caso seria juntar "mercado livre" com "mercado pão de
   * açúcar" — uma sugestão falsa cria previsto que reserva dinheiro para
   * despesa que não vem, e é um erro pior que atrasar uma sugestão.
   *
   * Na prática o grupo novo vira sugestão sozinho na terceira cobrança.
   */
  it('nome que ganha uma palavra começa outro grupo, e a sugestão espera a terceira', () => {
    const renomeado = [
      tx('2026-01-05', 2990, 'SPOTIFY BR'),
      tx('2026-02-05', 2990, 'SPOTIFY BR'),
      tx('2026-03-05', 2990, 'SPOTIFY DUO BR'),
    ];

    expect(detectRecurring(renomeado)).toEqual([]);

    const found = detectRecurring([
      ...renomeado,
      tx('2026-04-05', 2990, 'SPOTIFY DUO BR'),
      tx('2026-05-05', 2990, 'SPOTIFY DUO BR'),
    ]);

    expect(found).toHaveLength(1);
    expect(found[0]!.label).toBe('SPOTIFY DUO BR');
    expect(found[0]!.occurrences).toBe(3);
  });

  it('a cobrança que escorrega alguns dias continua sendo mensal', () => {
    const [s] = detectRecurring([
      tx('2026-01-10', 5000, 'ACADEMIA'),
      tx('2026-02-13', 5000, 'ACADEMIA'),
      tx('2026-03-09', 5000, 'ACADEMIA'),
      tx('2026-04-11', 5000, 'ACADEMIA'),
    ]);

    expect(s!.cadence).toBe('MONTHLY');
  });

  it('usa a conta e a categoria predominantes, não a da última', () => {
    const [s] = detectRecurring([
      tx('2026-01-05', 2990, 'SPOTIFY', { accountId: 'acc-1', categoryId: 'lazer' }),
      tx('2026-02-05', 2990, 'SPOTIFY', { accountId: 'acc-1', categoryId: 'lazer' }),
      tx('2026-03-05', 2990, 'SPOTIFY', { accountId: 'acc-2', categoryId: null }),
    ]);

    expect(s!.accountId).toBe('acc-1');
    expect(s!.categoryId).toBe('lazer');
  });
});

describe('detectRecurring — o que ele deve RECUSAR', () => {
  it('duas ocorrências não são padrão: dois pontos sempre definem um intervalo', () => {
    expect(detectRecurring(mensal(['2026-01', '2026-02'], '12', 3990))).toEqual([]);
  });

  it('compras avulsas em datas desencontradas não viram recorrência', () => {
    const avulsas = [
      tx('2026-01-03', 4500, 'RESTAURANTE SABOR'),
      tx('2026-01-27', 8200, 'RESTAURANTE SABOR'),
      tx('2026-03-14', 3100, 'RESTAURANTE SABOR'),
      tx('2026-03-19', 9900, 'RESTAURANTE SABOR'),
    ];

    expect(detectRecurring(avulsas)).toEqual([]);
  });

  it('receita e despesa com o mesmo nome são grupos separados', () => {
    const pix = [
      ...mensal(['2026-01', '2026-02', '2026-03'], '05', 10_000, 'PIX JOAO'),
      ...['2026-01-20', '2026-02-20', '2026-03-20'].map((d) =>
        tx(d, 10_000, 'PIX JOAO', { type: 'INCOME' as const }),
      ),
    ];

    const found = detectRecurring(pix);

    expect(found).toHaveLength(2);
    expect(found.map((s) => s.type).sort()).toEqual(['EXPENSE', 'INCOME']);
  });

  it('descrição sem palavra nenhuma é descartada: ninguém reconheceria a sugestão', () => {
    expect(
      detectRecurring(mensal(['2026-01', '2026-02', '2026-03'], '12', 3990, '0012 998')),
    ).toEqual([]);
  });

  it('chave excluída não é sugerida', () => {
    const transactions = mensal(['2026-01', '2026-02', '2026-03'], '12', 3990);
    const exclude = new Set([recurrenceKey('NETFLIX.COM')]);

    expect(detectRecurring(transactions, { exclude })).toEqual([]);
  });
});

describe('detectRecurring — mudança de preço', () => {
  it('acha o aumento que ficou', () => {
    const [s] = detectRecurring([
      tx('2026-01-12', 2990, 'NETFLIX.COM'),
      tx('2026-02-12', 2990, 'NETFLIX.COM'),
      tx('2026-03-12', 2990, 'NETFLIX.COM'),
      tx('2026-04-12', 3990, 'NETFLIX.COM'),
      tx('2026-05-12', 3990, 'NETFLIX.COM'),
    ]);

    expect(s!.priceChange).toEqual({ fromCents: 2990, toCents: 3990, sinceDate: '2026-04-12' });
  });

  it('um mês diferente NÃO é aumento: o valor novo precisa se repetir', () => {
    const [s] = detectRecurring([
      tx('2026-01-12', 2990, 'NETFLIX.COM'),
      tx('2026-02-12', 2990, 'NETFLIX.COM'),
      tx('2026-03-12', 2990, 'NETFLIX.COM'),
      tx('2026-04-12', 2990, 'NETFLIX.COM'),
      tx('2026-05-12', 5990, 'NETFLIX.COM'),
    ]);

    expect(s!.priceChange).toBeNull();
  });

  it('com menos de quatro cobranças não se afirma nada sobre preço', () => {
    const [s] = detectRecurring([
      tx('2026-01-12', 2990, 'NETFLIX.COM'),
      tx('2026-02-12', 3990, 'NETFLIX.COM'),
      tx('2026-03-12', 3990, 'NETFLIX.COM'),
    ]);

    expect(s!.priceChange).toBeNull();
  });
});

describe('detectRecurring — ordenação e limite', () => {
  it('a sugestão mais repetida vem primeiro', () => {
    const found = detectRecurring([
      ...mensal(['2026-01', '2026-02', '2026-03'], '05', 50_000, 'ALUGUEL'),
      ...mensal(
        ['2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'],
        '12',
        3990,
      ),
    ]);

    expect(found[0]!.label).toBe('NETFLIX.COM');
    expect(found[0]!.score).toBeGreaterThan(found[1]!.score);
  });

  it('o limite corta depois de ordenar', () => {
    const found = detectRecurring(
      [
        ...mensal(['2026-01', '2026-02', '2026-03'], '05', 50_000, 'ALUGUEL'),
        ...mensal(['2025-10', '2025-11', '2025-12', '2026-01'], '12', 3990),
      ],
      { limit: 1 },
    );

    expect(found).toHaveLength(1);
    expect(found[0]!.label).toBe('NETFLIX.COM');
  });
});

// ---------------------------------------------------------------------------

const item = (
  itemId: string,
  expected: ReadonlyArray<[string, boolean, boolean]>,
): StalePlannedInput => ({
  itemId,
  name: itemId,
  expected: expected.map(([date, realized, skipped]) => ({ date, realized, skipped })),
});

describe('findStalePlanned', () => {
  it('três ocorrências vencidas em silêncio: o previsto é questionado', () => {
    const [s, ...resto] = findStalePlanned(
      [
        item('academia', [
          ['2026-01-10', true, false],
          ['2026-02-10', false, false],
          ['2026-03-10', false, false],
          ['2026-04-10', false, false],
        ]),
      ],
      '2026-05-01',
    );

    expect(resto).toEqual([]);
    expect(s!.missed).toBe(3);
    expect(s!.lastMissedDate).toBe('2026-04-10');
    expect(s!.lastRealizedDate).toBe('2026-01-10');
  });

  it('previsto que NUNCA se realizou não "parou de acontecer"', () => {
    expect(
      findStalePlanned(
        [
          item('recem-cadastrado', [
            ['2026-01-10', false, false],
            ['2026-02-10', false, false],
            ['2026-03-10', false, false],
          ]),
        ],
        '2026-04-01',
      ),
    ).toEqual([]);
  });

  it('duas falhas ainda não bastam', () => {
    expect(
      findStalePlanned(
        [
          item('academia', [
            ['2026-02-10', false, false],
            ['2026-03-10', false, false],
          ]),
        ],
        '2026-04-01',
      ),
    ).toEqual([]);
  });

  it('SKIPPED é resposta, não silêncio: não acusa quem já respondeu', () => {
    expect(
      findStalePlanned(
        [
          item('viagem', [
            ['2026-01-10', false, true],
            ['2026-02-10', false, true],
            ['2026-03-10', false, true],
          ]),
        ],
        '2026-04-01',
      ),
    ).toEqual([]);
  });

  it('ocorrência que ainda não venceu não é falha', () => {
    expect(
      findStalePlanned(
        [
          item('aluguel', [
            ['2026-04-10', false, false],
            ['2026-05-10', false, false],
            ['2026-06-10', false, false],
          ]),
        ],
        '2026-04-01',
      ),
    ).toEqual([]);
  });

  it('conta só a sequência recente: quem falhou no ano passado e voltou está vivo', () => {
    expect(
      findStalePlanned(
        [
          item('aluguel', [
            ['2025-01-10', false, false],
            ['2025-02-10', false, false],
            ['2025-03-10', false, false],
            ['2025-04-10', true, false],
            ['2025-05-10', true, false],
          ]),
        ],
        '2026-01-01',
      ),
    ).toEqual([]);
  });
});
