import { describe, expect, it } from 'vitest';
import type { ISODate } from '@fina/utils';
import { parseNotification } from './notification';

const HOJE = '2026-11-05' as ISODate;
const ler = (texto: string) => parseNotification(texto, HOJE);

describe('parseNotification — compras no cartão', () => {
  it('Nubank: "Compra de R$ X APROVADA em LOJA para o cartão com final 1234"', () => {
    expect(
      ler('Compra de R$ 54,90 APROVADA em IFOOD *IFOOD para o cartão com final 1234.'),
    ).toEqual({
      amountCents: 5490,
      type: 'EXPENSE',
      description: 'Ifood',
      date: HOJE,
      cardLast4: '1234',
      channel: 'CARD',
    });
  });

  it('Nubank (novo): título e valor em linhas separadas', () => {
    const draft = ler('Compra no crédito aprovada\nR$ 23,10 em UBER* TRIP');
    expect(draft).toMatchObject({ amountCents: 2310, type: 'EXPENSE', description: 'Uber Trip' });
    expect(draft?.channel).toBe('CARD');
  });

  it('Itaú: "final 1234 - LOJA valor R$ X em 03/11, às 12h30"', () => {
    expect(
      ler(
        'Compra aprovada no seu PERSONNALITE VISA final 1234 - PADARIA REAL valor R$ 18,50 em 03/11, às 12h30.',
      ),
    ).toMatchObject({
      amountCents: 1850,
      type: 'EXPENSE',
      description: 'Padaria Real',
      date: '2026-11-03',
      cardLast4: '1234',
    });
  });

  it('Bradesco: tudo em maiúsculas e "$" sem o R', () => {
    expect(
      ler(
        'BRADESCO CARTOES: COMPRA APROVADA NO CARTAO FINAL 4321 EM 04/11/2026 19:02. VALOR DE $ 1.234,56 MAGAZINE LUIZA.',
      ),
    ).toMatchObject({
      amountCents: 123456,
      type: 'EXPENSE',
      description: 'Magazine Luiza',
      date: '2026-11-04',
      cardLast4: '4321',
    });
  });

  it('Inter / C6: "Compra aprovada de R$ X em LOJA no seu cartão final 1234"', () => {
    expect(ler('Compra aprovada de R$ 99,90 em SMART FIT no seu cartão final 9876.')).toMatchObject(
      { amountCents: 9990, description: 'Smart Fit', cardLast4: '9876' },
    );
  });

  it('Santander: o valor vem antes, o estabelecimento depois do cartão', () => {
    expect(
      ler(
        'Santander: Compra no valor de R$ 210,00 aprovada no cartao final 1111 em POSTO SHELL 05/11 08:10',
      ),
    ).toMatchObject({ amountCents: 21000, type: 'EXPENSE', description: 'Posto Shell' });
  });
});

describe('parseNotification — Pix e transferências', () => {
  it('Pix recebido vira RECEITA, com quem mandou', () => {
    expect(ler('Você recebeu uma transferência de R$ 150,00 de MARIA SILVA.')).toMatchObject({
      amountCents: 15000,
      type: 'INCOME',
      description: 'Maria Silva',
      channel: 'ACCOUNT',
    });
  });

  it('salário: "Você recebeu R$ 7.800,00 de EMPRESA LTDA via Pix"', () => {
    expect(ler('Você recebeu R$ 7.800,00 de ACME TECNOLOGIA LTDA via Pix')).toMatchObject({
      amountCents: 780000,
      type: 'INCOME',
      description: 'Acme Tecnologia Ltda',
    });
  });

  it('Pix enviado é DESPESA, com para quem foi', () => {
    expect(ler('Transferência enviada: R$ 80,00 para João Souza')).toMatchObject({
      amountCents: 8000,
      type: 'EXPENSE',
      description: 'João Souza',
      channel: 'ACCOUNT',
    });
  });

  it('estorno no cartão é entrada', () => {
    expect(ler('Estorno de R$ 54,90 em IFOOD no seu cartão final 1234')).toMatchObject({
      type: 'INCOME',
      channel: 'CARD',
    });
  });
});

describe('parseNotification — bordas', () => {
  it('sem valor nenhum, não propõe nada', () => {
    expect(ler('Sua fatura fechou. Confira no app.')).toBeNull();
    expect(ler('   ')).toBeNull();
  });

  it('valor zero não é lançamento', () => {
    expect(ler('Compra de R$ 0,00 aprovada em TESTE')).toBeNull();
  });

  it('sem estabelecimento reconhecível, usa um nome genérico', () => {
    expect(ler('R$ 12,00')).toMatchObject({ description: 'Compra', type: 'EXPENSE' });
  });

  it('data de dezembro colada em janeiro é do ano anterior', () => {
    expect(
      parseNotification('Compra de R$ 10,00 em LOJA em 28/12', '2027-01-03' as ISODate)?.date,
    ).toBe('2026-12-28');
  });

  it('data no futuro (vencimento, agendamento) cai para hoje', () => {
    expect(ler('Compra de R$ 10,00 em LOJA em 20/11')?.date).toBe(HOJE);
  });

  it('nome em caixa mista é preservado', () => {
    expect(ler('Compra aprovada: R$ 32,00 em Padaria da Esquina.')?.description).toBe(
      'Padaria da Esquina',
    );
  });
});
