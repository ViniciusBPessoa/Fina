import { describe, expect, it } from 'vitest';
import { detectBankFormat, guessMapping } from './bank-presets';
import { parseCsv, previewCsv } from './csv';

/**
 * Amostras no formato que cada banco exporta. Os valores são inventados; o
 * que importa é a forma — cabeçalho, separador, sinal e linhas extras.
 */
const NUBANK_CARTAO = `date,title,amount
2026-10-28,Ifood *Ifood,54.90
2026-10-29,Uber* Trip,23.10
2026-10-30,Pagamento recebido,-1520.33
2026-10-31,Estorno Loja X,-30.00
`;

const NUBANK_CONTA = `Data,Valor,Identificador,Descrição
01/10/2026,7800.00,6512a0b1-aaaa,Transferência recebida pelo Pix - ACME LTDA
02/10/2026,-2100.00,6512a0b1-bbbb,Pagamento de boleto efetuado - IMOBILIARIA
`;

const INTER = `Extrato Conta Corrente
Conta ;123456-7
Período ;01/10/2026 a 31/10/2026
Saldo ;1.234,56

Data Lançamento;Descrição;Valor;Saldo
01/10/2026;Pix recebido: "Cp :00000000-ACME";7.800,00;9.034,56
03/10/2026;Compra no debito: "Padaria Real";-18,50;9.016,06
`;

const ENTRADA_SAIDA = `Data;Histórico;Entrada (R$);Saída (R$);Saldo (R$)
05/10/2026;SALARIO;7.800,00;;9.000,00
06/10/2026;ALUGUEL;;2.100,00;6.900,00
`;

describe('detectBankFormat — modelos conhecidos', () => {
  it('Nubank cartão: inverte o sinal e deixa o pagamento da fatura de fora', () => {
    const { headers } = previewCsv(NUBANK_CARTAO);
    const { preset, mapping } = detectBankFormat(headers);
    expect(preset?.id).toBe('nubank-cartao');
    expect(preset?.accountKind).toBe('CARD');

    const result = parseCsv(NUBANK_CARTAO, mapping);
    expect(result.rows).toEqual([
      { date: '2026-10-28', amountCents: 5490, type: 'EXPENSE', description: 'Ifood *Ifood' },
      { date: '2026-10-29', amountCents: 2310, type: 'EXPENSE', description: 'Uber* Trip' },
      // O estorno vem negativo no arquivo: no cartão, é dinheiro voltando
      { date: '2026-10-31', amountCents: 3000, type: 'INCOME', description: 'Estorno Loja X' },
    ]);
    expect(result.warnings).toEqual([
      'Linha 4 ignorada: "Pagamento recebido" fica de fora deste extrato',
    ]);
  });

  it('Nubank conta: usa o Identificador como id do banco', () => {
    const { headers } = previewCsv(NUBANK_CONTA);
    const { preset, mapping } = detectBankFormat(headers);
    expect(preset?.id).toBe('nubank-conta');
    expect(mapping.externalId).toBe('Identificador');

    const rows = parseCsv(NUBANK_CONTA, mapping).rows;
    expect(rows[0]).toMatchObject({ date: '2026-10-01', amountCents: 780000, type: 'INCOME' });
    expect(rows[1]).toMatchObject({
      amountCents: 210000,
      type: 'EXPENSE',
      externalId: '6512a0b1-bbbb',
    });
  });

  it('Inter: pula as linhas de conta e período antes do cabeçalho', () => {
    const preview = previewCsv(INTER);
    expect(preview.separator).toBe(';');
    expect(preview.headerRow).toBe(4);
    expect(preview.headers).toEqual(['Data Lançamento', 'Descrição', 'Valor', 'Saldo']);

    const { preset, mapping } = detectBankFormat(preview.headers);
    expect(preset?.id).toBe('inter-conta');
    // a coluna de saldo nunca vira valor
    expect(mapping.amount).toBe('Valor');

    const rows = parseCsv(INTER, mapping).rows;
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ amountCents: 1850, type: 'EXPENSE', date: '2026-10-03' });
  });
});

describe('guessMapping — o palpite genérico', () => {
  it('entrada e saída em colunas separadas viram crédito e débito', () => {
    const { headers } = previewCsv(ENTRADA_SAIDA);
    const { preset, mapping } = detectBankFormat(headers);
    expect(preset).toBeNull();
    expect(mapping).toMatchObject({
      date: 'Data',
      description: 'Histórico',
      credit: 'Entrada (R$)',
      debit: 'Saída (R$)',
    });

    const rows = parseCsv(ENTRADA_SAIDA, mapping).rows;
    expect(rows.map((r) => [r.type, r.amountCents])).toEqual([
      ['INCOME', 780000],
      ['EXPENSE', 210000],
    ]);
  });

  it('nunca escolhe a coluna de saldo como valor', () => {
    expect(guessMapping(['Data', 'Saldo', 'Descrição', 'Valor (R$)']).amount).toBe('Valor (R$)');
  });

  it('cabeçalho sem nada reconhecível devolve campos vazios para a pessoa escolher', () => {
    expect(guessMapping(['col1', 'col2'])).toEqual({ date: '', description: '', amount: '' });
  });
});
