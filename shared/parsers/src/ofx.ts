/**
 * OFX — o formato que quase todo banco brasileiro exporta.
 *
 * OFX 1.x é **SGML, não XML**: as tags não fecham. Um arquivo real tem
 * `<TRNAMT>-150.00` e a linha seguinte já abre outra tag. Um parser de XML
 * recusa o arquivo inteiro, e é por isso que este arquivo lê à mão em vez de
 * usar uma biblioteca de XML. OFX 2.x é XML de verdade e fecha as tags — o
 * leitor abaixo aceita os dois, porque o fechamento é opcional para ele.
 *
 * O que importa no resultado:
 *
 *   - `FITID` vira `externalId`. É a unicidade FORTE da importação (§8.4): o
 *     banco garante que aquele identificador é único naquela conta, e o índice
 *     parcial do Postgres impede a reimportação da mesma linha.
 *   - `TRNAMT` negativo é despesa, positivo é receita, e o valor guardado é
 *     sempre absoluto — a direção mora no `type` (§8.1).
 */

import { parseAmountToCents } from '@fina/utils';
import { ParseError, type ParsedRow, type ParseResult } from './types';

/** Valor de uma tag SGML: tudo até o `<` seguinte. */
function tagValue(block: string, tag: string): string | undefined {
  const match = new RegExp(`<${tag}>([^<\r\n]*)`, 'i').exec(block);
  return match?.[1]?.trim() || undefined;
}

/**
 * `DTPOSTED` vem como `YYYYMMDD`, `YYYYMMDDHHMMSS` ou
 * `YYYYMMDDHHMMSS.XXX[-3:BRT]`. Só os oito primeiros dígitos interessam: a
 * hora do banco é a hora do fuso DELE, e usá-la deslocaria a data de negócio.
 */
export function parseOfxDate(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8) throw new ParseError(`Data OFX inválida: "${raw}"`);

  const year = digits.slice(0, 4);
  const month = digits.slice(4, 6);
  const day = digits.slice(6, 8);

  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31) {
    throw new ParseError(`Data OFX fora do calendário: "${raw}"`);
  }
  return `${year}-${month}-${day}`;
}

export function parseOfx(content: string): ParseResult {
  if (!/<OFX>/i.test(content)) {
    throw new ParseError('Este arquivo não parece um extrato OFX');
  }

  const blocks = content.split(/<STMTTRN>/i).slice(1);
  if (blocks.length === 0) {
    throw new ParseError('O arquivo OFX não tem nenhum lançamento (<STMTTRN>)');
  }

  const rows: ParsedRow[] = [];
  const warnings: string[] = [];

  for (const [index, block] of blocks.entries()) {
    try {
      const amountRaw = tagValue(block, 'TRNAMT');
      const dateRaw = tagValue(block, 'DTPOSTED');
      if (!amountRaw || !dateRaw) throw new ParseError('lançamento sem valor ou sem data');

      const signed = parseAmountToCents(amountRaw);
      if (signed === 0) {
        warnings.push(`Lançamento ${index + 1} ignorado: valor zero`);
        continue;
      }

      // `MEMO` costuma trazer o texto que a pessoa reconhece; `NAME` é o
      // estabelecimento. Quando os dois existem, o MEMO é o mais específico.
      const description = tagValue(block, 'MEMO') ?? tagValue(block, 'NAME') ?? 'Sem descrição';
      const externalId = tagValue(block, 'FITID');

      rows.push({
        date: parseOfxDate(dateRaw),
        amountCents: Math.abs(signed),
        type: signed < 0 ? 'EXPENSE' : 'INCOME',
        description,
        ...(externalId ? { externalId } : {}),
      });
    } catch (error) {
      warnings.push(
        `Lançamento ${index + 1} ignorado: ${error instanceof Error ? error.message : 'ilegível'}`,
      );
    }
  }

  if (rows.length === 0) {
    throw new ParseError('Nenhum lançamento do arquivo OFX pôde ser lido');
  }

  const bankId = tagValue(content, 'BANKID');
  const accountId = tagValue(content, 'ACCTID');

  return {
    rows,
    warnings,
    ...(bankId || accountId ? { detectedAccount: { bankId, accountId } } : {}),
  };
}
