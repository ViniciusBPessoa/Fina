import { ParseError, type CsvColumnMapping, type ParseResult } from './types';

export * from './types';

/**
 * Lê um arquivo OFX. ETAPA 9.
 *
 * Comportamento contratado (ver os `todo` em index.test.ts):
 *  - `<STMTTRN>` vira uma `ParsedRow`; `TRNAMT` negativo é EXPENSE, positivo INCOME
 *  - `FITID` vira `externalId` — é a unicidade forte da importação (§8.4)
 *  - `DTPOSTED` no formato `YYYYMMDD[HHMMSS[.XXX]][TZ]` vira `YYYY-MM-DD`
 *  - arquivo sem `<OFX>` lança ParseError, e o batch vai para FAILED (UC-116)
 */
export function parseOfx(_content: string): ParseResult {
  throw new ParseError('parseOfx chega na etapa 9 do PLANO-DE-IMPLEMENTACAO.md');
}

/**
 * Lê um CSV com o mapeamento de colunas definido pelo usuário. ETAPA 9.
 *
 * Comportamento contratado:
 *  - respeita aspas, separador `,` ou `;` detectado automaticamente
 *  - valor com vírgula decimal ("1.234,56") passa por `parseAmountToCents`
 *  - débito/crédito em colunas separadas viram um único valor com direção
 *  - linha inválida vira `warning`, não derruba o arquivo inteiro
 */
export function parseCsv(_content: string, _mapping: CsvColumnMapping): ParseResult {
  throw new ParseError('parseCsv chega na etapa 9 do PLANO-DE-IMPLEMENTACAO.md');
}

/**
 * Lê só o cabeçalho e as primeiras linhas, para a tela de mapeamento. ETAPA 9.
 */
export function previewCsv(
  _content: string,
  _maxRows = 20,
): { headers: string[]; rows: string[][] } {
  throw new ParseError('previewCsv chega na etapa 9 do PLANO-DE-IMPLEMENTACAO.md');
}
