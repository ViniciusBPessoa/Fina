/**
 * Formatação para a tela. O front FORMATA, não calcula (§4.7).
 *
 * Todo número de dinheiro que aparece aqui veio pronto da API em centavos; a
 * única coisa que acontece neste arquivo é transformar inteiro em texto e data
 * de negócio em data legível.
 */

import { formatCents, partsOf, today, type ISODate } from '@fina/utils';
import type { AccountType, TransactionType } from '@fina/contracts';

export { formatCents };

/** `2026-02-10` → `10/02/2026`, sem passar por `Date` (e sem erro de fuso). */
export function formatDate(date: ISODate): string {
  const { year, month, day } = partsOf(date);
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

/** `2026-02-10` → `10 fev`. Para a tabela, onde o ano repetido só ocupa espaço. */
export function formatDayMonth(date: ISODate): string {
  const { month, day } = partsOf(date);
  const MESES = [
    'jan',
    'fev',
    'mar',
    'abr',
    'mai',
    'jun',
    'jul',
    'ago',
    'set',
    'out',
    'nov',
    'dez',
  ];
  return `${String(day).padStart(2, '0')} ${MESES[month - 1]}`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

/** O valor com o sinal que o usuário espera ver, pelo tipo do lançamento. */
export function formatSignedAmount(
  type: TransactionType,
  amountCents: number,
  currency = 'BRL',
): string {
  if (type === 'INCOME') return `+ ${formatCents(amountCents, currency)}`;
  if (type === 'EXPENSE') return `− ${formatCents(amountCents, currency)}`;
  return formatCents(amountCents, currency);
}

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  CHECKING: 'Conta corrente',
  SAVINGS: 'Poupança',
  CASH: 'Dinheiro',
  INVESTMENT: 'Investimento',
  CREDIT_CARD: 'Cartão de crédito',
};

export const TRANSACTION_TYPE_LABEL: Record<TransactionType, string> = {
  INCOME: 'Receita',
  EXPENSE: 'Despesa',
  TRANSFER: 'Transferência',
};

export const NATURE_LABEL = {
  FIXED: 'Fixa',
  VARIABLE: 'Variável',
  OCCASIONAL: 'Eventual',
} as const;

/** Primeiro e último dia do mês corrente — o recorte padrão da tela. */
export function currentMonthRange(): { from: ISODate; to: ISODate } {
  const { year, month } = partsOf(today());
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${last}` };
}
