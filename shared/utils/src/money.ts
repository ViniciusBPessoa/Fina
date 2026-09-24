/**
 * Dinheiro na Fina é SEMPRE inteiro em centavos. Nunca `float`.
 * Este arquivo é a única porta de entrada e saída entre "centavos" e "texto".
 *
 * §8.1 do ARQUITETURA.md: o limite por valor é o `int4` do Postgres.
 */

/** Maior valor que cabe num `Int` do Postgres: R$ 21.474.836,47. */
export const MAX_CENTS = 2_147_483_647;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

/**
 * Converte texto digitado pelo usuário em centavos, sem passar por `float`.
 *
 * Aceita as formas que aparecem na vida real:
 *   "1.234,56"  "1234,56"  "1234.56"  "R$ 1.234,56"  "1234"  "-45,90"
 *
 * A regra do separador decimal: o ÚLTIMO `.` ou `,` do texto é o decimal,
 * desde que sobrem no máximo 2 dígitos depois dele. Qualquer outro `.` ou `,`
 * é separador de milhar e some. Assim "1.234" vira 123400 (mil duzentos e
 * trinta e quatro reais) e "1.23" vira 123 (um real e vinte e três).
 */
export function parseAmountToCents(input: string | number): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new MoneyError(`Valor inválido: ${input}`);
    return Math.round(input * 100);
  }

  const cleaned = input.trim().replace(/[^\d,.-]/g, '');
  if (cleaned === '' || cleaned === '-') throw new MoneyError(`Valor inválido: "${input}"`);

  const negative = cleaned.startsWith('-');
  const unsigned = cleaned.replace(/-/g, '');

  const lastComma = unsigned.lastIndexOf(',');
  const lastDot = unsigned.lastIndexOf('.');
  const sepIndex = Math.max(lastComma, lastDot);

  let intPart: string;
  let fracPart: string;

  const decimalsAfterSep = sepIndex === -1 ? 0 : unsigned.length - sepIndex - 1;
  if (sepIndex === -1 || decimalsAfterSep > 2) {
    // sem separador decimal: tudo é parte inteira
    intPart = unsigned.replace(/[.,]/g, '');
    fracPart = '';
  } else {
    intPart = unsigned.slice(0, sepIndex).replace(/[.,]/g, '');
    fracPart = unsigned.slice(sepIndex + 1);
  }

  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(fracPart)) {
    throw new MoneyError(`Valor inválido: "${input}"`);
  }

  const cents =
    Number(intPart || '0') * 100 + Number(fracPart.padEnd(2, '0').slice(0, 2) || '0');

  return negative ? -cents : cents;
}

/** Formata centavos para exibição em pt-BR. Só para tela — nunca para cálculo. */
export function formatCents(cents: number, currency = 'BRL', locale = 'pt-BR'): string {
  assertSafeCents(cents);
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
}

/** Formata sem o símbolo da moeda: "1.234,56". */
export function formatCentsPlain(cents: number, locale = 'pt-BR'): string {
  assertSafeCents(cents);
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

/** Garante que o valor é inteiro e cabe no banco. */
export function assertSafeCents(cents: number): void {
  if (!Number.isInteger(cents)) {
    throw new MoneyError(`Dinheiro precisa ser inteiro em centavos, recebi ${cents}`);
  }
  if (Math.abs(cents) > MAX_CENTS) {
    throw new MoneyError(`Valor acima do limite suportado (${formatCents(MAX_CENTS)})`);
  }
}

/** Valor de transação: positivo e diferente de zero (§8.1 — o sinal vem do `type`). */
export function assertPositiveAmount(cents: number): void {
  assertSafeCents(cents);
  if (cents <= 0) {
    throw new MoneyError('O valor precisa ser maior que zero; a direção vem do tipo do lançamento');
  }
}

/** Soma que estoura cedo, em vez de silenciosamente virar um número errado. */
export function sumCents(values: readonly number[]): number {
  const total = values.reduce((acc, v) => acc + v, 0);
  assertSafeCents(total);
  return total;
}

/** Percentual de `part` sobre `total`, arredondado, com 0 quando não há total. */
export function percentOf(part: number, total: number): number {
  if (total === 0) return 0;
  return Math.round((part / total) * 100);
}
