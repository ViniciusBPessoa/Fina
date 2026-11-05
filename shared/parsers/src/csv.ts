/**
 * CSV de extrato bancário (UC-107).
 *
 * Não é um CSV qualquer: é o arquivo que um banco brasileiro exporta, e isso
 * define as três decisões deste arquivo.
 *
 *   1. **O separador é detectado, não configurado.** O Brasil usa vírgula
 *      decimal, então metade dos bancos exporta com `;`. Pedir ao usuário que
 *      diga qual é seria pedir que ele abra o arquivo num editor de texto.
 *
 *   2. **Débito e crédito podem vir em colunas separadas.** Vários bancos
 *      fazem isso, e o usuário precisa poder dizer "esta coluna é saída,
 *      aquela é entrada" em vez de editar o arquivo.
 *
 *   3. **Uma linha ruim vira aviso, não exceção.** Extrato costuma trazer
 *      linha de saldo, rodapé e linha em branco no meio. Derrubar o arquivo
 *      inteiro por causa delas tornaria a importação inútil justamente nos
 *      bancos que mais precisam dela.
 */

import { parseAmountToCents, type ISODate } from '@fina/utils';
import { ParseError, type CsvColumnMapping, type ParsedRow, type ParseResult } from './types';

const SEPARATORS = [';', ',', '\t', '|'] as const;

/**
 * Quebra uma linha respeitando aspas, inclusive as aspas duplicadas (`""`)
 * que o padrão usa para escapar uma aspa dentro do campo.
 */
export function splitLine(line: string, separator: string): string[] {
  const fields: string[] = [];
  let current = '';
  let quoted = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!;

    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
      continue;
    }

    if (char === '"') quoted = true;
    else if (char === separator) {
      fields.push(current.trim());
      current = '';
    } else current += char;
  }

  fields.push(current.trim());
  return fields;
}

/**
 * Qual caractere separa as colunas.
 *
 * O critério é o candidato que produz o MESMO número de colunas no maior
 * número de linhas — e não o mais frequente. Numa descrição como
 * `"MERCADO SAO JOAO, LTDA"` a vírgula aparece muito e continua não sendo o
 * separador; a consistência entre linhas é o que a distingue.
 */
export function detectSeparator(lines: readonly string[]): string {
  const sample = lines.slice(0, 30);
  let best = SEPARATORS[0] as string;
  let bestScore = -1;

  for (const candidate of SEPARATORS) {
    const counts = sample.map((line) => splitLine(line, candidate).length);
    // A contagem que MAIS se repete, e não a da primeira linha: extratos com
    // linhas de conta e período antes do cabeçalho (Inter) faziam a primeira
    // linha decidir o separador sozinha, e decidia errado (etapa 12).
    const frequency = new Map<number, number>();
    for (const count of counts) frequency.set(count, (frequency.get(count) ?? 0) + 1);
    let columns = 1;
    let consistent = 0;
    for (const [count, times] of frequency) {
      if (count < 2) continue;
      if (times > consistent || (times === consistent && count > columns)) {
        columns = count;
        consistent = times;
      }
    }
    if (columns < 2) continue;

    // Desempate por número de colunas: com duas opções igualmente
    // consistentes, a que separa mais é a que de fato separa.
    const score = consistent * 100 + columns;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return best;
}

const HEADER_HINT = /^(data|date|dt)\b/;

function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ');
}

/**
 * A linha que tem os nomes das colunas: a primeira, entre as quinze do
 * começo, que tem o número de colunas do arquivo e uma coluna de data. Sem
 * nenhuma assim, a primeira linha — o comportamento de sempre.
 */
export function detectHeaderRow(lines: readonly string[], separator: string): number {
  const columns = splitLine(lines[Math.min(lines.length - 1, 15)] ?? '', separator).length;
  for (let i = 0; i < Math.min(lines.length - 1, 15); i += 1) {
    const fields = splitLine(lines[i]!, separator);
    if (fields.length < 2 || fields.length < columns) continue;
    if (fields.some((field) => HEADER_HINT.test(normalizeHeader(field)))) return i;
  }
  return 0;
}

function usefulLines(content: string): string[] {
  return content
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
}

/** UC-107: o cabeçalho e as primeiras linhas, para a tela de mapeamento. */
export function previewCsv(
  content: string,
  maxRows = 20,
): { headers: string[]; rows: string[][]; separator: string; headerRow: number } {
  const lines = usefulLines(content);
  if (lines.length === 0) throw new ParseError('O arquivo está vazio');

  const separator = detectSeparator(lines);
  const headerRow = detectHeaderRow(lines, separator);
  const headers = splitLine(lines[headerRow]!, separator);
  if (headers.length < 2) {
    throw new ParseError('Não foi possível separar as colunas deste arquivo');
  }

  return {
    headers,
    rows: lines
      .slice(headerRow + 1, headerRow + maxRows + 1)
      .map((line) => splitLine(line, separator)),
    separator,
    headerRow,
  };
}

/**
 * Converte a data do arquivo em `YYYY-MM-DD`.
 *
 * `DD/MM/YYYY` é o padrão brasileiro e é o que os bancos daqui exportam;
 * `YYYY-MM-DD` já vem pronto. O ano de dois dígitos é resolvido para 2000+,
 * que é a única leitura razoável num extrato bancário.
 */
export function parseDate(raw: string, format?: string): ISODate {
  const value = raw.trim();

  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const parts = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(value);
  if (parts) {
    // `MM/DD/YYYY` só quando o usuário diz explicitamente: adivinhar pelo
    // valor do primeiro número acertaria até o dia 12 e erraria depois — o
    // pior tipo de erro, o que só aparece em metade dos meses.
    const monthFirst = format?.toUpperCase().startsWith('MM') ?? false;
    const day = Number(monthFirst ? parts[2] : parts[1]);
    const month = Number(monthFirst ? parts[1] : parts[2]);
    let year = Number(parts[3]);
    if (year < 100) year += 2000;

    if (month < 1 || month > 12 || day < 1 || day > 31) {
      throw new ParseError(`Data fora do calendário: "${raw}"`);
    }
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  throw new ParseError(`Não entendi a data "${raw}"`);
}

export function parseCsv(content: string, mapping: CsvColumnMapping): ParseResult {
  const lines = usefulLines(content);
  if (lines.length < 2) throw new ParseError('O arquivo não tem linhas para importar');

  const separator = detectSeparator(lines);
  const headerRow = mapping.headerRow ?? detectHeaderRow(lines, separator);
  const headers = splitLine(lines[headerRow] ?? '', separator);
  const skip = mapping.skipPattern ? new RegExp(mapping.skipPattern, 'i') : null;
  const indexOf = (name: string | undefined): number =>
    name === undefined ? -1 : headers.findIndex((h) => h === name);

  const dateAt = indexOf(mapping.date);
  const descriptionAt = indexOf(mapping.description);
  const amountAt = indexOf(mapping.amount);
  const debitAt = indexOf(mapping.debit);
  const creditAt = indexOf(mapping.credit);
  const externalAt = indexOf(mapping.externalId);

  if (dateAt === -1) throw new ParseError(`A coluna de data ("${mapping.date}") não existe`);
  if (descriptionAt === -1) {
    throw new ParseError(`A coluna de descrição ("${mapping.description}") não existe`);
  }
  if (amountAt === -1 && debitAt === -1 && creditAt === -1) {
    throw new ParseError(`A coluna de valor ("${mapping.amount}") não existe`);
  }

  const rows: ParsedRow[] = [];
  const warnings: string[] = [];

  for (let i = headerRow + 1; i < lines.length; i += 1) {
    const fields = splitLine(lines[i]!, separator);

    try {
      const date = parseDate(fields[dateAt] ?? '', mapping.dateFormat);
      const description = (fields[descriptionAt] ?? '').trim();
      if (skip?.test(description)) {
        warnings.push(`Linha ${i + 1} ignorada: "${description}" fica de fora deste extrato`);
        continue;
      }
      const raw = amountFrom(fields, { amountAt, debitAt, creditAt });
      const signed = mapping.invertSign ? -raw : raw;

      if (signed === 0) {
        warnings.push(`Linha ${i + 1} ignorada: valor zero`);
        continue;
      }

      const externalId = externalAt === -1 ? undefined : (fields[externalAt] ?? '').trim();

      rows.push({
        date,
        amountCents: Math.abs(signed),
        type: signed < 0 ? 'EXPENSE' : 'INCOME',
        description: description || 'Sem descrição',
        ...(externalId ? { externalId } : {}),
      });
    } catch (error) {
      // Linha de saldo, rodapé, cabeçalho repetido no meio do arquivo.
      warnings.push(
        `Linha ${i + 1} ignorada: ${error instanceof Error ? error.message : 'não foi possível ler'}`,
      );
    }
  }

  if (rows.length === 0) {
    throw new ParseError('Nenhuma linha do arquivo pôde ser lida com este mapeamento de colunas');
  }

  return { rows, warnings };
}

/**
 * O valor com a direção, venha ele de uma coluna ou de duas.
 *
 * Com colunas separadas, o débito é negativo mesmo quando o banco escreve o
 * número sem sinal — é o que a coluna significa. Bancos que escrevem `-150,00`
 * na coluna de débito também funcionam, porque o valor absoluto é tomado antes.
 */
function amountFrom(
  fields: readonly string[],
  at: { amountAt: number; debitAt: number; creditAt: number },
): number {
  if (at.debitAt !== -1 || at.creditAt !== -1) {
    const debit = readCents(fields[at.debitAt]);
    const credit = readCents(fields[at.creditAt]);
    if (debit !== 0) return -Math.abs(debit);
    return Math.abs(credit);
  }

  const raw = fields[at.amountAt];
  if (raw === undefined || raw.trim() === '') throw new ParseError('Valor vazio');
  return parseAmountToCents(raw);
}

function readCents(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return 0;
  try {
    return parseAmountToCents(raw);
  } catch {
    return 0;
  }
}
