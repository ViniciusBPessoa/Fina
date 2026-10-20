/**
 * Os casos de borda do planejamento, escritos antes da implementação (etapa 4).
 *
 * A razão de existirem tantos aqui: `expandOccurrences` é a função com mais
 * combinações do projeto, e todas as respostas erradas dela são plausíveis. Um
 * item mensal dia 31 que pula fevereiro parece funcionar até fevereiro chegar;
 * uma ocorrência adiada que muda de identidade parece funcionar até alguém
 * confirmar a mesma coisa duas vezes.
 */

import { describe, expect, it } from 'vitest';
import {
  assertPlannedItemShape,
  estimateVariable,
  expandOccurrences,
  plannedDates,
  type PlannedItemSpec,
  type PlannedOverrideSpec,
} from './planned';

/** Um item mensal fixo, do qual os testes mudam só o que interessa. */
function item(patch: Partial<PlannedItemSpec> = {}): PlannedItemSpec {
  return {
    id: 'item-1',
    frequency: 'MONTHLY',
    interval: 1,
    dayOfMonth: 10,
    dayOfWeek: null,
    startDate: '2026-01-10',
    endDate: null,
    amountMode: 'FIXED',
    amountCents: 100_000,
    minCents: null,
    maxCents: null,
    estimateFromLastN: null,
    estimateMode: 'MEDIAN',
    certainty: 'CONFIRMED',
    ...patch,
  };
}

describe('plannedDates — a grade de datas', () => {
  it('ONCE ignora interval, dayOfMonth e dayOfWeek: a ocorrência é a startDate', () => {
    const once = item({
      frequency: 'ONCE',
      startDate: '2026-03-07',
      interval: 5,
      dayOfMonth: 31,
      dayOfWeek: 3,
    });

    expect(plannedDates(once, '2026-01-01', '2026-12-31')).toEqual(['2026-03-07']);
  });

  it('ONCE fora da janela não aparece', () => {
    const once = item({ frequency: 'ONCE', startDate: '2026-03-07' });
    expect(plannedDates(once, '2026-04-01', '2026-12-31')).toEqual([]);
  });

  /**
   * UC-081, o critério de aceite da etapa. Duas coisas são provadas de uma vez:
   * fevereiro recebe o dia 28 em vez de ser pulado, e março volta para o 31 —
   * ou seja, o dia 31 é o ANCORADOURO, não o resultado do mês anterior.
   */
  it('mensal dia 31 cai no último dia do mês curto e não pula o mês', () => {
    const mensal = item({ dayOfMonth: 31, startDate: '2026-01-31' });

    expect(plannedDates(mensal, '2026-01-01', '2026-06-30')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
      '2026-06-30',
    ]);
  });

  it('mensal dia 31 em ano bissexto usa 29 de fevereiro', () => {
    const mensal = item({ dayOfMonth: 31, startDate: '2028-01-31' });
    expect(plannedDates(mensal, '2028-02-01', '2028-02-29')).toEqual(['2028-02-29']);
  });

  /**
   * O erro que este teste impede: somar um mês à data JÁ AJUSTADA. Quem faz
   * isso obtém 31/01 → 28/02 → 28/03 → 28/04 e nunca mais volta ao dia 31.
   */
  it('mensal dia 31 não arrasta o ajuste para os meses seguintes', () => {
    const mensal = item({ dayOfMonth: 31, startDate: '2026-01-31' });
    const datas = plannedDates(mensal, '2026-03-01', '2026-12-31');

    expect(datas).toEqual([
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
      '2026-06-30',
      '2026-07-31',
      '2026-08-31',
      '2026-09-30',
      '2026-10-31',
      '2026-11-30',
      '2026-12-31',
    ]);
  });

  it('mensal com interval 2 pula um mês, ancorado no mês de início', () => {
    const bimestral = item({ interval: 2, dayOfMonth: 15, startDate: '2026-01-15' });

    expect(plannedDates(bimestral, '2026-01-01', '2026-08-31')).toEqual([
      '2026-01-15',
      '2026-03-15',
      '2026-05-15',
      '2026-07-15',
    ]);
  });

  it('mensal sem dayOfMonth usa o dia da startDate', () => {
    const mensal = item({ dayOfMonth: null, startDate: '2026-01-07' });
    expect(plannedDates(mensal, '2026-01-01', '2026-03-31')).toEqual([
      '2026-01-07',
      '2026-02-07',
      '2026-03-07',
    ]);
  });

  it('semanal alinha para a frente até o dayOfWeek e depois anda de 7 em 7', () => {
    // 05/01/2026 é segunda; começando na terça 06, a primeira segunda é dia 12.
    const semanal = item({
      frequency: 'WEEKLY',
      dayOfWeek: 1,
      dayOfMonth: null,
      startDate: '2026-01-06',
    });

    expect(plannedDates(semanal, '2026-01-01', '2026-02-02')).toEqual([
      '2026-01-12',
      '2026-01-19',
      '2026-01-26',
      '2026-02-02',
    ]);
  });

  it('semanal que começa no próprio dia da semana não pula a primeira', () => {
    const semanal = item({
      frequency: 'WEEKLY',
      dayOfWeek: 1,
      dayOfMonth: null,
      startDate: '2026-01-05',
    });

    expect(plannedDates(semanal, '2026-01-01', '2026-01-19')).toEqual([
      '2026-01-05',
      '2026-01-12',
      '2026-01-19',
    ]);
  });

  it('semanal com interval 2 é quinzenal', () => {
    const quinzenal = item({
      frequency: 'WEEKLY',
      interval: 2,
      dayOfWeek: 1,
      dayOfMonth: null,
      startDate: '2026-01-05',
    });

    expect(plannedDates(quinzenal, '2026-01-01', '2026-02-16')).toEqual([
      '2026-01-05',
      '2026-01-19',
      '2026-02-02',
      '2026-02-16',
    ]);
  });

  it('semanal sem dayOfWeek usa o dia da semana da startDate', () => {
    const semanal = item({
      frequency: 'WEEKLY',
      dayOfWeek: null,
      dayOfMonth: null,
      startDate: '2026-01-06',
    });

    expect(plannedDates(semanal, '2026-01-01', '2026-01-20')).toEqual([
      '2026-01-06',
      '2026-01-13',
      '2026-01-20',
    ]);
  });

  it('anual repete mês e dia da startDate', () => {
    const anual = item({ frequency: 'YEARLY', startDate: '2026-07-04', dayOfMonth: null });
    expect(plannedDates(anual, '2026-01-01', '2029-12-31')).toEqual([
      '2026-07-04',
      '2027-07-04',
      '2028-07-04',
      '2029-07-04',
    ]);
  });

  it('anual que começa em 29 de fevereiro cai em 28 nos anos comuns', () => {
    const anual = item({ frequency: 'YEARLY', startDate: '2028-02-29', dayOfMonth: null });
    expect(plannedDates(anual, '2028-01-01', '2031-12-31')).toEqual([
      '2028-02-29',
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
    ]);
  });

  it('endDate encerra a série e é inclusiva', () => {
    const mensal = item({ startDate: '2026-01-10', endDate: '2026-03-10' });
    expect(plannedDates(mensal, '2026-01-01', '2026-12-31')).toEqual([
      '2026-01-10',
      '2026-02-10',
      '2026-03-10',
    ]);
  });

  it('nada antes da startDate, mesmo pedindo uma janela anterior', () => {
    const mensal = item({ startDate: '2026-06-10' });
    expect(plannedDates(mensal, '2026-01-01', '2026-05-31')).toEqual([]);
  });

  it('janela invertida devolve vazio em vez de girar sem parar', () => {
    expect(plannedDates(item(), '2026-06-30', '2026-01-01')).toEqual([]);
  });
});

describe('expandOccurrences — ocorrências com valor e situação', () => {
  it('sem override nem realização, tudo fica PENDING com o valor do item', () => {
    const ocorrencias = expandOccurrences(item(), [], '2026-01-01', '2026-02-28');

    expect(ocorrencias).toHaveLength(2);
    expect(ocorrencias[0]).toMatchObject({
      plannedItemId: 'item-1',
      occurrenceDate: '2026-01-10',
      date: '2026-01-10',
      amountCents: 100_000,
      status: 'PENDING',
      postponed: false,
      adjusted: false,
      estimated: false,
      certainty: 'CONFIRMED',
    });
  });

  /** UC-083: o valor de um mês só muda, e o item original não é tocado. */
  it('override ADJUSTED troca o valor daquela ocorrência e marca adjusted', () => {
    const overrides: PlannedOverrideSpec[] = [
      { occurrenceDate: '2026-02-10', status: 'ADJUSTED', amountCents: 13_750, newDate: null },
    ];

    const [janeiro, fevereiro] = expandOccurrences(item(), overrides, '2026-01-01', '2026-02-28');

    expect(janeiro).toMatchObject({ amountCents: 100_000, adjusted: false });
    expect(fevereiro).toMatchObject({ amountCents: 13_750, adjusted: true, status: 'PENDING' });
  });

  /**
   * UC-084, e o defeito que a revisão da arquitetura pegou: a ocorrência
   * aparece na data nova, mas a IDENTIDADE continua sendo a data original. É
   * `occurrenceDate` que vai para `Transaction.plannedDate` — com a data nova,
   * a unique parcial deixaria confirmar a mesma ocorrência duas vezes.
   */
  it('override POSTPONED mostra a data nova e preserva a data original como identidade', () => {
    const overrides: PlannedOverrideSpec[] = [
      {
        occurrenceDate: '2026-01-10',
        status: 'POSTPONED',
        amountCents: null,
        newDate: '2026-01-25',
      },
    ];

    const [adiada] = expandOccurrences(item(), overrides, '2026-01-01', '2026-01-31');

    expect(adiada).toMatchObject({
      occurrenceDate: '2026-01-10',
      date: '2026-01-25',
      postponed: true,
      status: 'PENDING',
    });
  });

  it('adiamento pode mudar o valor junto', () => {
    const overrides: PlannedOverrideSpec[] = [
      {
        occurrenceDate: '2026-01-10',
        status: 'POSTPONED',
        amountCents: 90_000,
        newDate: '2026-01-25',
      },
    ];

    const [adiada] = expandOccurrences(item(), overrides, '2026-01-01', '2026-01-31');
    expect(adiada).toMatchObject({ amountCents: 90_000, adjusted: true, postponed: true });
  });

  /**
   * A janela é filtrada pela data em que a ocorrência APARECE, não pela
   * original. Sem isso, adiar de 31/01 para 02/02 faria a ocorrência sumir de
   * fevereiro e continuar em janeiro — exatamente o contrário do que o usuário
   * pediu.
   */
  it('ocorrência adiada para dentro da janela aparece, mesmo com a original fora', () => {
    const mensal = item({ dayOfMonth: 31, startDate: '2026-01-31' });
    const overrides: PlannedOverrideSpec[] = [
      {
        occurrenceDate: '2026-01-31',
        status: 'POSTPONED',
        amountCents: null,
        newDate: '2026-02-03',
      },
    ];

    const fevereiro = expandOccurrences(mensal, overrides, '2026-02-01', '2026-02-28');

    expect(fevereiro.map((o) => [o.occurrenceDate, o.date])).toEqual([
      ['2026-01-31', '2026-02-03'],
      ['2026-02-28', '2026-02-28'],
    ]);
  });

  it('ocorrência adiada para fora da janela sai dela', () => {
    const mensal = item({ dayOfMonth: 31, startDate: '2026-01-31' });
    const overrides: PlannedOverrideSpec[] = [
      {
        occurrenceDate: '2026-01-31',
        status: 'POSTPONED',
        amountCents: null,
        newDate: '2026-02-03',
      },
    ];

    expect(expandOccurrences(mensal, overrides, '2026-01-01', '2026-01-31')).toEqual([]);
  });

  /**
   * UC-085: `SKIPPED` continua sendo devolvido, com a situação. Quem quer a
   * previsão descarta; quem monta o previsto × realizado precisa dele para
   * dizer "não ocorreu" (UC-088). Some da previsão, não da verdade.
   */
  it('override SKIPPED devolve a ocorrência marcada, não a esconde', () => {
    const overrides: PlannedOverrideSpec[] = [
      { occurrenceDate: '2026-01-10', status: 'SKIPPED', amountCents: null, newDate: null },
    ];

    const [pulada] = expandOccurrences(item(), overrides, '2026-01-01', '2026-01-31');
    expect(pulada).toMatchObject({ occurrenceDate: '2026-01-10', status: 'SKIPPED' });
  });

  it('ocorrência já realizada vem como REALIZED', () => {
    const ocorrencias = expandOccurrences(item(), [], '2026-01-01', '2026-02-28', {
      realized: ['2026-01-10'],
    });

    expect(ocorrencias.map((o) => [o.occurrenceDate, o.status])).toEqual([
      ['2026-01-10', 'REALIZED'],
      ['2026-02-10', 'PENDING'],
    ]);
  });

  /** Se existe transação, existe: o override de "não vai acontecer" perdeu. */
  it('realizada vence SKIPPED', () => {
    const overrides: PlannedOverrideSpec[] = [
      { occurrenceDate: '2026-01-10', status: 'SKIPPED', amountCents: null, newDate: null },
    ];

    const [ocorrencia] = expandOccurrences(item(), overrides, '2026-01-01', '2026-01-31', {
      realized: ['2026-01-10'],
    });

    expect(ocorrencia?.status).toBe('REALIZED');
  });

  it('a realização é casada pela data original, não pela data adiada', () => {
    const overrides: PlannedOverrideSpec[] = [
      {
        occurrenceDate: '2026-01-10',
        status: 'POSTPONED',
        amountCents: null,
        newDate: '2026-01-25',
      },
    ];

    const [ocorrencia] = expandOccurrences(item(), overrides, '2026-01-01', '2026-01-31', {
      realized: ['2026-01-10'],
    });

    expect(ocorrencia).toMatchObject({ status: 'REALIZED', date: '2026-01-25' });
  });

  it('override de uma data que não é ocorrência é ignorado', () => {
    const overrides: PlannedOverrideSpec[] = [
      { occurrenceDate: '2026-01-11', status: 'SKIPPED', amountCents: null, newDate: null },
    ];

    const [janeiro] = expandOccurrences(item(), overrides, '2026-01-01', '2026-01-31');
    expect(janeiro).toMatchObject({ occurrenceDate: '2026-01-10', status: 'PENDING' });
  });

  it('a certeza do item acompanha cada ocorrência, para os cenários da etapa 5', () => {
    const incerto = item({ certainty: 'UNCERTAIN' });
    const [ocorrencia] = expandOccurrences(incerto, [], '2026-01-01', '2026-01-31');
    expect(ocorrencia?.certainty).toBe('UNCERTAIN');
  });

  describe('o valor de cada modo', () => {
    it('RANGE usa o esperado e carrega mínimo e máximo', () => {
      const faixa = item({
        amountMode: 'RANGE',
        amountCents: 150_000,
        minCents: 80_000,
        maxCents: 300_000,
      });

      const [ocorrencia] = expandOccurrences(faixa, [], '2026-01-01', '2026-01-31');
      expect(ocorrencia).toMatchObject({
        amountCents: 150_000,
        minCents: 80_000,
        maxCents: 300_000,
      });
    });

    it('RANGE sem esperado usa o meio da faixa', () => {
      const faixa = item({
        amountMode: 'RANGE',
        amountCents: null,
        minCents: 80_000,
        maxCents: 300_001,
      });

      const [ocorrencia] = expandOccurrences(faixa, [], '2026-01-01', '2026-01-31');
      expect(ocorrencia?.amountCents).toBe(190_001); // arredonda o centavo ímpar
    });

    it('VARIABLE usa a estimativa e se declara estimado', () => {
      const variavel = item({ amountMode: 'VARIABLE', amountCents: 20_000 });

      const [ocorrencia] = expandOccurrences(variavel, [], '2026-01-01', '2026-01-31', {
        estimatedCents: 27_350,
      });

      expect(ocorrencia).toMatchObject({ amountCents: 27_350, estimated: true });
    });

    it('VARIABLE sem estimativa cai no valor padrão', () => {
      const variavel = item({ amountMode: 'VARIABLE', amountCents: 20_000 });
      const [ocorrencia] = expandOccurrences(variavel, [], '2026-01-01', '2026-01-31');
      expect(ocorrencia).toMatchObject({ amountCents: 20_000, estimated: true });
    });

    /** O valor digitado na grade (UC-078) vence a estimativa daquele mês. */
    it('VARIABLE com override no mês usa o valor digitado, não a estimativa', () => {
      const variavel = item({ amountMode: 'VARIABLE', amountCents: 20_000 });
      const overrides: PlannedOverrideSpec[] = [
        { occurrenceDate: '2026-01-10', status: 'ADJUSTED', amountCents: 31_990, newDate: null },
      ];

      const [ocorrencia] = expandOccurrences(variavel, overrides, '2026-01-01', '2026-01-31', {
        estimatedCents: 27_350,
      });

      expect(ocorrencia).toMatchObject({
        amountCents: 31_990,
        adjusted: true,
        estimated: false,
      });
    });

    it('item sem valor nenhum vale zero em vez de quebrar', () => {
      const semValor = item({ amountMode: 'VARIABLE', amountCents: null });
      const [ocorrencia] = expandOccurrences(semValor, [], '2026-01-01', '2026-01-31');
      expect(ocorrencia?.amountCents).toBe(0);
    });
  });
});

describe('estimateVariable — UC-075', () => {
  const variavel = item({ amountMode: 'VARIABLE', amountCents: 20_000, estimateFromLastN: 3 });

  it('resume as últimas N realizações', () => {
    expect(estimateVariable(variavel, [30_000, 20_000, 10_000])).toBe(20_000);
  });

  it('usa só as N últimas, descartando as mais antigas', () => {
    // A lista chega da mais recente para a mais antiga; 900_00 não entra.
    expect(estimateVariable(variavel, [30_000, 20_000, 10_000, 900_000])).toBe(20_000);
  });

  it('arredonda o centavo em vez de truncar', () => {
    const media = item({ ...variavel, estimateMode: 'MEAN' });
    expect(estimateVariable(media, [10_000, 10_001])).toBe(10_001);
  });

  it('sem histórico usa o valor padrão do item (UC-075)', () => {
    expect(estimateVariable(variavel, [])).toBe(20_000);
  });

  it('sem histórico e sem valor padrão é zero', () => {
    expect(estimateVariable(item({ amountMode: 'VARIABLE', amountCents: null }), [])).toBe(0);
  });

  it('sem estimateFromLastN não estima: fica no valor padrão', () => {
    const semN = item({ amountMode: 'VARIABLE', amountCents: 20_000, estimateFromLastN: null });
    expect(estimateVariable(semN, [90_000, 90_000])).toBe(20_000);
  });

  it('só faz sentido em VARIABLE: FIXED devolve o próprio valor', () => {
    const fixo = item({ amountMode: 'FIXED', amountCents: 100_000, estimateFromLastN: 3 });
    expect(estimateVariable(fixo, [1, 2, 3])).toBe(100_000);
  });
});

/**
 * ETAPA 11 — o motivo de a mediana ter virado o padrão.
 *
 * Os testes acima não distinguiam os dois modos por acaso: a média e a
 * mediana de [30k, 20k, 10k] são o mesmo número. O caso que separa os dois é
 * justamente o que motivou a mudança — o mês atpípico — e ele não estava
 * coberto.
 */
describe('estimateVariable — média × mediana', () => {
  const comModo = (estimateMode: 'MEAN' | 'MEDIAN', estimateFromLastN = 7) =>
    item({ amountMode: 'VARIABLE', amountCents: 0, estimateFromLastN, estimateMode });

  /** Seis meses de mercado a R$ 800 e um mês de R$ 3.000. */
  const mercado = [80_000, 80_000, 80_000, 300_000, 80_000, 80_000, 80_000];

  it('a MÉDIA é contaminada pelo mês atípico', () => {
    expect(estimateVariable(comModo('MEAN'), mercado)).toBe(111_429);
  });

  it('a MEDIANA ignora o mês atípico', () => {
    expect(estimateVariable(comModo('MEDIAN'), mercado)).toBe(80_000);
  });

  it('o padrão do item é o que decide, e nada mais', () => {
    expect(estimateVariable(comModo('MEDIAN'), mercado)).not.toBe(
      estimateVariable(comModo('MEAN'), mercado),
    );
  });

  it('amostra par: a mediana é a média dos dois centrais, arredondada', () => {
    expect(estimateVariable(comModo('MEDIAN', 4), [10_000, 20_000, 30_000, 41_000])).toBe(25_000);
  });

  it('com valores estáveis os dois modos concordam', () => {
    const estavel = [50_000, 50_000, 50_000];
    expect(estimateVariable(comModo('MEAN', 3), estavel)).toBe(
      estimateVariable(comModo('MEDIAN', 3), estavel),
    );
  });
});

describe('assertPlannedItemShape', () => {
  it('aceita um item bem formado', () => {
    expect(() => assertPlannedItemShape(item())).not.toThrow();
  });

  it('recusa interval menor que 1', () => {
    expect(() => assertPlannedItemShape(item({ interval: 0 }))).toThrow(/1 ou mais/);
  });

  it('recusa fim antes do início', () => {
    expect(() =>
      assertPlannedItemShape(item({ startDate: '2026-05-01', endDate: '2026-04-01' })),
    ).toThrow(/antes do início/);
  });

  it('semanal sem dia da semana não passa', () => {
    expect(() => assertPlannedItemShape(item({ frequency: 'WEEKLY', dayOfWeek: null }))).toThrow(
      /dia da semana/,
    );
  });

  /** `ONCE` ignora os campos de repetição: não são erro, são campos sem uso. */
  it('ONCE com interval e dayOfWeek sobrando continua válido', () => {
    expect(() =>
      assertPlannedItemShape(item({ frequency: 'ONCE', interval: 7, dayOfWeek: 3 })),
    ).not.toThrow();
  });

  it('FIXED sem valor não passa', () => {
    expect(() => assertPlannedItemShape(item({ amountCents: null }))).toThrow(/precisa do valor/);
  });

  it('RANGE incompleta não passa', () => {
    expect(() =>
      assertPlannedItemShape(item({ amountMode: 'RANGE', minCents: 100, maxCents: null })),
    ).toThrow(/mínimo e máximo/);
  });

  it('RANGE invertida não passa', () => {
    expect(() =>
      assertPlannedItemShape(item({ amountMode: 'RANGE', minCents: 500, maxCents: 100 })),
    ).toThrow(/menor que o mínimo/);
  });

  /** O item cujo valor se digita mês a mês nasce sem valor, e isso é legítimo. */
  it('VARIABLE sem valor passa', () => {
    expect(() =>
      assertPlannedItemShape(item({ amountMode: 'VARIABLE', amountCents: null })),
    ).not.toThrow();
  });

  it('dia do mês fora de 1..31 não passa', () => {
    expect(() => assertPlannedItemShape(item({ dayOfMonth: 32 }))).toThrow(/entre 1 e 31/);
  });
});
