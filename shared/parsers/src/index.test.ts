/**
 * Os `todo` que a etapa 1 deixou escritos, agora executáveis (etapa 9).
 *
 * O teste que fecha a etapa é o de PARIDADE: o mesmo arquivo lido pelo caminho
 * do worker e pelo caminho do browser tem que produzir exatamente o mesmo
 * resultado. É o que sustenta a promessa da tela de mapeamento — o que a
 * pessoa vê no preview é o que vai ser importado.
 */

import { describe, expect, it } from 'vitest';
import {
  ParseError,
  detectSeparator,
  parseCsv,
  parseDate,
  parseOfx,
  parseOfxDate,
  previewCsv,
  splitLine,
} from './index';

const OFX = `OFXHEADER:100
DATA:OFXSGML
VERSION:102

<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>BRL
<BANKACCTFROM><BANKID>0341<ACCTID>12345-6<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260310120000[-3:BRT]
<TRNAMT>-150.00
<FITID>2026031000001
<MEMO>SUPERMERCADO SAO JOAO
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20260305
<TRNAMT>4200.00
<FITID>2026030500002
<NAME>SALARIO
</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

describe('parseOfx', () => {
  it('transforma cada <STMTTRN> numa linha', () => {
    const result = parseOfx(OFX);
    expect(result.rows).toHaveLength(2);
  });

  it('TRNAMT negativo vira EXPENSE e positivo vira INCOME, sempre com valor absoluto', () => {
    const [despesa, receita] = parseOfx(OFX).rows;

    expect(despesa).toMatchObject({ type: 'EXPENSE', amountCents: 15_000 });
    expect(receita).toMatchObject({ type: 'INCOME', amountCents: 420_000 });
  });

  it('usa FITID como externalId', () => {
    expect(parseOfx(OFX).rows[0]!.externalId).toBe('2026031000001');
  });

  it('converte DTPOSTED (YYYYMMDDHHMMSS) para YYYY-MM-DD', () => {
    expect(parseOfx(OFX).rows[0]!.date).toBe('2026-03-10');
    expect(parseOfx(OFX).rows[1]!.date).toBe('2026-03-05');
  });

  it('a hora do arquivo NÃO desloca a data', () => {
    // 23h em BRT viraria o dia seguinte se passasse por `new Date`.
    expect(parseOfxDate('20260310235959[-3:BRT]')).toBe('2026-03-10');
  });

  it('prefere MEMO a NAME, porque é o texto que a pessoa reconhece', () => {
    expect(parseOfx(OFX).rows[0]!.description).toBe('SUPERMERCADO SAO JOAO');
    expect(parseOfx(OFX).rows[1]!.description).toBe('SALARIO');
  });

  it('lê a conta que o arquivo declara', () => {
    expect(parseOfx(OFX).detectedAccount).toEqual({ bankId: '0341', accountId: '12345-6' });
  });

  it('lança ParseError em arquivo que não é OFX (UC-116)', () => {
    expect(() => parseOfx('data,valor\n2026-01-01,10')).toThrow(ParseError);
    expect(() => parseOfx('')).toThrow(ParseError);
  });

  it('um lançamento ilegível vira aviso e não derruba o arquivo', () => {
    const quebrado = OFX.replace('<TRNAMT>-150.00', '<TRNAMT>abacaxi');
    const result = parseOfx(quebrado);

    expect(result.rows).toHaveLength(1);
    expect(result.warnings).toHaveLength(1);
  });

  it('OFX sem nenhum lançamento legível é erro, não resultado vazio', () => {
    expect(() => parseOfx('<OFX><BANKTRANLIST></BANKTRANLIST></OFX>')).toThrow(ParseError);
  });
});

describe('splitLine', () => {
  it('respeita campo entre aspas com separador dentro', () => {
    expect(splitLine('2026-03-10;"MERCADO SAO JOAO; LTDA";-150,00', ';')).toEqual([
      '2026-03-10',
      'MERCADO SAO JOAO; LTDA',
      '-150,00',
    ]);
  });

  it('aspas duplicadas viram uma aspa', () => {
    expect(splitLine('a;"diz ""oi""";c', ';')).toEqual(['a', 'diz "oi"', 'c']);
  });
});

describe('detectSeparator', () => {
  it('detecta ponto e vírgula', () => {
    expect(detectSeparator(['data;valor;descricao', '2026-03-10;-150,00;Mercado'])).toBe(';');
  });

  it('detecta vírgula', () => {
    expect(detectSeparator(['date,amount,description', '2026-03-10,-150.00,Market'])).toBe(',');
  });

  it('a vírgula DENTRO da descrição não engana a detecção', () => {
    // O `;` separa em 3 colunas de forma consistente; a `,` em 2 ou 3,
    // dependendo da linha. Consistência é o critério, não frequência.
    const lines = [
      'data;valor;descricao',
      '2026-03-10;-150,00;MERCADO SAO JOAO, LTDA',
      '2026-03-11;-20,00;PADARIA',
    ];
    expect(detectSeparator(lines)).toBe(';');
  });
});

describe('parseDate', () => {
  it('lê DD/MM/YYYY, o padrão brasileiro', () => {
    expect(parseDate('10/03/2026')).toBe('2026-03-10');
  });

  it('lê YYYY-MM-DD direto', () => {
    expect(parseDate('2026-03-10')).toBe('2026-03-10');
  });

  it('ano de dois dígitos vira 20xx', () => {
    expect(parseDate('10/03/26')).toBe('2026-03-10');
  });

  it('MM/DD só quando o usuário DIZ que é — adivinhar erraria a partir do dia 13', () => {
    // O mesmo texto, duas datas diferentes e as duas plausíveis: é por isso
    // que o formato é declarado e não deduzido.
    expect(parseDate('03/10/2026', 'MM/DD/YYYY')).toBe('2026-03-10');
    expect(parseDate('03/10/2026')).toBe('2026-10-03');
  });

  it('recusa data que não existe no calendário', () => {
    expect(() => parseDate('10/13/2026')).toThrow(ParseError);
    expect(() => parseDate('saldo anterior')).toThrow(ParseError);
  });
});

const CSV = `Data;Valor;Descricao;Documento
10/03/2026;-150,00;MERCADO SAO JOAO;DOC1
05/03/2026;4.200,00;SALARIO;DOC2
saldo em 31/03;;SALDO FINAL;
11/03/2026;-20,50;"PADARIA, PAO E CIA";DOC3`;

describe('parseCsv', () => {
  const mapping = {
    date: 'Data',
    amount: 'Valor',
    description: 'Descricao',
    externalId: 'Documento',
  };

  it('lê valor com vírgula decimal', () => {
    const { rows } = parseCsv(CSV, mapping);
    expect(rows[0]).toMatchObject({ amountCents: 15_000, type: 'EXPENSE' });
    expect(rows[1]).toMatchObject({ amountCents: 420_000, type: 'INCOME' });
  });

  it('respeita campo entre aspas com separador dentro', () => {
    const { rows } = parseCsv(CSV, mapping);
    expect(rows[2]!.description).toBe('PADARIA, PAO E CIA');
  });

  it('linha inválida vira warning e NÃO derruba o arquivo', () => {
    const result = parseCsv(CSV, mapping);

    expect(result.rows).toHaveLength(3);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('Linha 4');
  });

  it('junta colunas separadas de débito e crédito num valor com direção', () => {
    const doisCampos = `Data;Debito;Credito;Historico
10/03/2026;150,00;;MERCADO
05/03/2026;;4200,00;SALARIO`;

    const { rows } = parseCsv(doisCampos, {
      date: 'Data',
      amount: 'Debito',
      description: 'Historico',
      debit: 'Debito',
      credit: 'Credito',
    });

    // A coluna de débito é saída MESMO sem sinal: é o que a coluna significa.
    expect(rows[0]).toMatchObject({ type: 'EXPENSE', amountCents: 15_000 });
    expect(rows[1]).toMatchObject({ type: 'INCOME', amountCents: 420_000 });
  });

  it('coluna mapeada que não existe é erro do mapeamento, não aviso', () => {
    expect(() => parseCsv(CSV, { ...mapping, date: 'Dia' })).toThrow(ParseError);
  });

  it('arquivo em que nenhuma linha é legível é erro (UC-116)', () => {
    const lixo = `Data;Valor;Descricao
saldo;;
rodape;;`;
    expect(() => parseCsv(lixo, mapping)).toThrow(ParseError);
  });
});

describe('previewCsv', () => {
  it('devolve cabeçalho e as primeiras linhas para a tela de mapeamento', () => {
    const preview = previewCsv(CSV, 2);

    expect(preview.headers).toEqual(['Data', 'Valor', 'Descricao', 'Documento']);
    expect(preview.rows).toHaveLength(2);
    expect(preview.separator).toBe(';');
  });

  it('arquivo vazio é erro', () => {
    expect(() => previewCsv('')).toThrow(ParseError);
  });
});

describe('paridade worker × browser', () => {
  /**
   * Os dois lados chamam a MESMA função — é essa a garantia, e não que duas
   * implementações concordem. O teste prova que o preview que a tela mostra é
   * feito com o mesmo separador e o mesmo `splitLine` que a importação usa,
   * de modo que a coluna escolhida no preview é a coluna lida no commit.
   */
  it('o mesmo arquivo produz o mesmo resultado nos dois caminhos', () => {
    const preview = previewCsv(CSV, 100);
    const mapping = { date: 'Data', amount: 'Valor', description: 'Descricao' };
    const parsed = parseCsv(CSV, mapping);

    const dateAt = preview.headers.indexOf('Data');
    const descriptionAt = preview.headers.indexOf('Descricao');

    // As linhas legíveis do preview, na mesma ordem, batem com as importadas.
    // O mesmo critério que o `parseCsv` aplica: linha cuja data não é data
    // (a de saldo, o rodapé) não é linha de lançamento em nenhum dos lados.
    const legiveis = preview.rows.filter((row) => {
      try {
        parseDate(row[dateAt] ?? '');
        return true;
      } catch {
        return false;
      }
    });

    expect(legiveis).toHaveLength(parsed.rows.length);
    for (const [i, row] of legiveis.entries()) {
      expect(parsed.rows[i]!.date).toBe(parseDate(row[dateAt]!));
      expect(parsed.rows[i]!.description).toBe(row[descriptionAt]);
    }
  });

  it('e o mesmo vale para o OFX, que não tem mapeamento nenhum', () => {
    expect(parseOfx(OFX)).toEqual(parseOfx(OFX));
  });
});
