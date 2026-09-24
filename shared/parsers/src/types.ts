/**
 * Leitura de extrato bancário: OFX e CSV.
 *
 * Mora em shared/ porque os dois lados usam o MESMO código (§19.1): o worker
 * na importação de verdade e o browser no preview da tela de mapeamento de
 * colunas. Se fossem implementações diferentes, o usuário veria uma coisa e
 * importaria outra.
 *
 * ETAPA 1: apenas os contratos. A implementação entra na ETAPA 9 — e um teste
 * de lá compara os dois caminhos (worker e browser) sobre o mesmo arquivo.
 */

import type { ISODate } from '@fina/utils';

/** Uma linha de extrato, já normalizada e independente do formato de origem. */
export interface ParsedRow {
  /** Data do lançamento, como o banco informou. */
  date: ISODate;
  /** Valor absoluto em centavos; a direção vai em `type`. */
  amountCents: number;
  type: 'INCOME' | 'EXPENSE';
  description: string;
  /** Identificador do próprio banco (FITID no OFX). Único quando existe (§8.4). */
  externalId?: string;
}

export interface ParseResult {
  rows: ParsedRow[];
  /** Problemas que não impedem a importação, mostrados na revisão. */
  warnings: string[];
  /** Conta informada pelo arquivo, quando o formato traz (OFX traz). */
  detectedAccount?: { bankId?: string; accountId?: string };
}

/** Diz qual coluna do CSV é o quê. Montado pelo usuário no preview (UC-107). */
export interface CsvColumnMapping {
  date: string;
  amount: string;
  description: string;
  externalId?: string;
  /** Quando débito e crédito vêm em colunas separadas. */
  debit?: string;
  credit?: string;
  /** Formato da data no arquivo, ex.: `DD/MM/YYYY`. */
  dateFormat?: string;
  /** `true` quando o arquivo usa vírgula como separador decimal. */
  decimalComma?: boolean;
}

export class ParseError extends Error {
  constructor(
    message: string,
    readonly line?: number,
  ) {
    super(message);
    this.name = 'ParseError';
  }
}
