import { describe, expect, it } from 'vitest';
import type { ISODate } from '@fina/utils';
import { parseSentence } from './sentence';

const HOJE = '2026-12-21' as ISODate;
const CONTAS = [
  { id: 'corrente', name: 'Nubank conta', type: 'CHECKING' },
  { id: 'carteira', name: 'Carteira', type: 'CASH' },
  { id: 'cartao', name: 'Nubank cartão', type: 'CREDIT_CARD' },
  { id: 'poupanca', name: 'Poupança', type: 'SAVINGS' },
];
const ler = (texto: string, hoje = HOJE) => parseSentence(texto, hoje, CONTAS);

describe('parseSentence — o jeito que se escreve', () => {
  it('valor, lugar e cartão', () => {
    expect(ler('86,40 no Hortifruti, no cartão')).toEqual({
      amountCents: 8640,
      type: 'EXPENSE',
      description: 'Hortifruti',
      date: HOJE,
      accountId: 'cartao',
      installments: 1,
    });
  });

  it.each([
    ['120 mercado', 12_000, 'Mercado', null],
    ['mercado 120', 12_000, 'Mercado', null],
    ['Paguei 50 de uber no pix', 5_000, 'Uber', 'corrente'],
    ['almoço com a Ana 45 reais em dinheiro', 4_500, 'Almoço com a Ana', 'carteira'],
    ['R$ 1.234,56 na Casas Bahia no crédito', 123_456, 'Casas Bahia', 'cartao'],
    ['gastei 32,5 na padaria no cartão de débito', 3_250, 'Padaria', 'corrente'],
    ['Farmácia 27,90 no débito', 2_790, 'Farmácia', 'corrente'],
  ])('%s', (texto, amountCents, description, accountId) => {
    expect(ler(texto)).toMatchObject({ amountCents, description, accountId, type: 'EXPENSE' });
  });

  it('a conta citada pelo nome vence a forma de pagamento', () => {
    expect(ler('80 de luz da Carteira')).toMatchObject({
      accountId: 'carteira',
      description: 'Luz',
      amountCents: 8_000,
    });
    expect(ler('40 no cinema no nubank cartão')).toMatchObject({
      accountId: 'cartao',
      description: 'Cinema',
    });
  });
});

describe('parseSentence — entrada', () => {
  it.each([
    ['recebi 200 da Maria no pix', 20_000, 'Maria'],
    ['caiu 7800 de salário na conta', 780_000, 'Salário'],
    ['estorno 35,00 da Amazon', 3_500, 'Estorno, Amazon'],
  ])('%s', (texto, amountCents, description) => {
    expect(ler(texto)).toMatchObject({ type: 'INCOME', amountCents, description });
  });
});

describe('parseSentence — data', () => {
  it.each([
    ['30 café ontem', '2026-12-20'],
    ['30 café anteontem', '2026-12-19'],
    ['30 café dia 12', '2026-12-12'],
    ['30 café 05/12', '2026-12-05'],
    ['30 café 28/11/25', '2025-11-28'],
  ])('%s', (texto, date) => {
    expect(ler(texto)).toMatchObject({ amountCents: 3_000, description: 'Café', date });
  });

  it('dia que ainda não chegou é do mês passado; sem o ano, é a vez mais recente', () => {
    expect(ler('30 café dia 28').date).toBe('2026-11-28');
    expect(ler('30 café 28/12', '2027-01-03' as ISODate).date).toBe('2026-12-28');
    expect(ler('30 café dia 31', '2027-03-05' as ISODate).date).toBe('2027-01-31');
  });

  it('data que não existe não vira valor nem quebra', () => {
    expect(ler('30 café 45/13')).toMatchObject({ amountCents: 3_000, date: HOJE });
  });
});

describe('parseSentence — parcelas', () => {
  it('o número de vezes não é confundido com o valor', () => {
    expect(ler('900 geladeira em 3x no cartão')).toMatchObject({
      amountCents: 90_000,
      installments: 3,
      description: 'Geladeira',
      accountId: 'cartao',
    });
    expect(ler('em 12 vezes, notebook 3600')).toMatchObject({
      amountCents: 360_000,
      installments: 12,
      description: 'Notebook',
    });
  });
});

describe('parseSentence — dinheiro mudando de conta', () => {
  it.each([
    ['guardei 300', 30_000, 'corrente', 'poupanca', ''],
    ['guardei 300 na poupanca pra viagem', 30_000, 'corrente', 'poupanca', 'Viagem'],
    ['transferi 1.200,50 da Nubank conta para a Poupança', 120_050, 'corrente', 'poupanca', ''],
    ['passei 50 pra carteira', 5_000, 'corrente', 'carteira', ''],
    ['saquei 100', 10_000, 'corrente', 'carteira', ''],
    ['tirei 250 da poupança', 25_000, 'poupanca', 'corrente', ''],
    ['transferi 80 da carteira pra conta corrente', 8_000, 'carteira', 'corrente', ''],
  ])('%s', (texto, amountCents, accountId, toAccountId, description) => {
    expect(ler(texto)).toEqual({
      type: 'TRANSFER',
      amountCents,
      accountId,
      toAccountId,
      description,
      date: HOJE,
      installments: 1,
    });
  });

  it('a data também vale', () => {
    expect(ler('guardei 300 ontem')).toMatchObject({ amountCents: 30_000, date: '2026-12-20' });
    expect(ler('dia 12 guardei 300')).toMatchObject({ amountCents: 30_000, date: '2026-12-12' });
  });

  it.each([
    'transferi 200 pra Maria',
    'transferi 200 pra conta da Maria',
    'mandei 50 pro João no pix',
    'passei 80 no mercado em dinheiro',
    'passei 80 no cartão',
    'investi 300 num curso',
    'tirei 40 de xerox',
  ])('o verbo sozinho não basta: "%s" é gasto', (texto) => {
    expect(ler(texto)).toMatchObject({ type: 'EXPENSE' });
    expect(ler(texto)).not.toHaveProperty('toAccountId');
  });

  it('o verbo do gasto não sobra na descrição', () => {
    expect(ler('transferi 200 pra Maria').description).toBe('Maria');
    expect(ler('passei 80 no mercado no débito')).toMatchObject({
      description: 'Mercado',
      accountId: 'corrente',
    });
  });

  it('sem a conta de destino cadastrada, não inventa uma', () => {
    const so = [CONTAS[0]!];
    expect(parseSentence('guardei 300', HOJE, so)).toMatchObject({
      type: 'TRANSFER',
      accountId: 'corrente',
      toAccountId: null,
    });
    // Sem carteira, o dinheiro sacado sai do que o app acompanha.
    expect(parseSentence('saquei 100', HOJE, so).type).toBe('EXPENSE');
  });
});

describe('parseSentence — frase incompleta', () => {
  it('sem valor, devolve o que entendeu e deixa o valor vazio', () => {
    expect(ler('Hortifruti')).toMatchObject({ amountCents: null, description: 'Hortifruti' });
    expect(ler('')).toMatchObject({ amountCents: null, description: '', accountId: null });
    expect(ler('0 mercado').amountCents).toBeNull();
  });

  it('só o valor: a descrição fica para a pessoa', () => {
    expect(ler('86,40')).toMatchObject({ amountCents: 8_640, description: '' });
  });

  it('sem contas cadastradas não inventa uma', () => {
    expect(parseSentence('10 pão no cartão', HOJE)).toMatchObject({
      accountId: null,
      description: 'Pão',
    });
  });
});
