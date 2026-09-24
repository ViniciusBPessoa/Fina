import { describe, expect, it } from 'vitest';
import { ParseError, parseCsv, parseOfx, previewCsv } from './index';

// ETAPA 1: o pacote existe e o contrato está fechado. A implementação é da
// ETAPA 9 — os `todo` abaixo são a especificação executável que ela precisa
// satisfazer, e aparecem como pendentes no relatório do Vitest.

describe('parsers — contrato (etapa 1)', () => {
  it('as funções existem e falham alto enquanto não forem implementadas', () => {
    expect(() => parseOfx('')).toThrow(ParseError);
    expect(() => parseCsv('', { date: 'a', amount: 'b', description: 'c' })).toThrow(ParseError);
    expect(() => previewCsv('')).toThrow(ParseError);
  });
});

describe('parseOfx — etapa 9', () => {
  it.todo('transforma cada <STMTTRN> numa linha');
  it.todo('TRNAMT negativo vira EXPENSE e positivo vira INCOME, sempre com valor absoluto');
  it.todo('usa FITID como externalId');
  it.todo('converte DTPOSTED (YYYYMMDDHHMMSS) para YYYY-MM-DD');
  it.todo('lança ParseError em arquivo que não é OFX (UC-116)');
});

describe('parseCsv — etapa 9', () => {
  it.todo('detecta separador , ou ;');
  it.todo('respeita campo entre aspas com separador dentro');
  it.todo('lê valor com vírgula decimal via parseAmountToCents');
  it.todo('junta colunas separadas de débito e crédito num valor com direção');
  it.todo('linha inválida vira warning e não derruba o arquivo');
});

describe('paridade worker × browser — etapa 9', () => {
  it.todo('o mesmo arquivo produz o mesmo resultado nos dois caminhos');
});
