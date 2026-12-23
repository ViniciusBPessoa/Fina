/**
 * Formatação para a tela. O front FORMATA, não calcula (§4.7).
 *
 * Todo número de dinheiro que aparece aqui veio pronto da API em centavos; a
 * única coisa que acontece neste arquivo é transformar inteiro em texto e data
 * de negócio em data legível.
 */

import { formatCents, partsOf, today, type ISODate } from '@fina/utils';

export { today };
import type {
  AccountType,
  PlannedAmountMode,
  PlannedCertainty,
  PlannedFrequency,
  TransactionType,
} from '@fina/contracts';

export { formatCents };

/** `2026-02-10` → `10/02/2026`, sem passar por `Date` (e sem erro de fuso). */
export function formatDate(date: ISODate): string {
  const { year, month, day } = partsOf(date);
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

/** `+3%`, `−22%`: com o sinal de menos de verdade, como nos valores. */
export function signedPercent(percent: number): string {
  return `${percent > 0 ? '+' : ''}${percent}%`.replace('-', '−');
}

/** A primeira letra maiúscula, para um mês que abre a frase. */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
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
  return `${day} ${MESES[month - 1]}`;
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

// ------------------------------------------------------------- planejamento

export const FREQUENCY_LABEL: Record<PlannedFrequency, string> = {
  ONCE: 'Uma vez',
  WEEKLY: 'Semanal',
  MONTHLY: 'Mensal',
  YEARLY: 'Anual',
};

export const AMOUNT_MODE_LABEL: Record<PlannedAmountMode, string> = {
  FIXED: 'Valor fixo',
  VARIABLE: 'Valor que varia',
  RANGE: 'Entre um mínimo e um máximo',
};

/**
 * A certeza em palavras do usuário, não do banco. `CONFIRMED` não é "confirmado"
 * no sentido de "já aconteceu" — é "tenho certeza que vai acontecer", e chamar
 * de "confirmado" na tela faria confundir com a ocorrência confirmada (UC-082).
 */
export const CERTAINTY_LABEL: Record<PlannedCertainty, string> = {
  CONFIRMED: 'Tenho certeza',
  PROBABLE: 'Provável',
  UNCERTAIN: 'Incerto',
};

export const WEEKDAY_LABEL = [
  'Domingo',
  'Segunda',
  'Terça',
  'Quarta',
  'Quinta',
  'Sexta',
  'Sábado',
] as const;

const MONTH_SHORT = [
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
] as const;

/**
 * `1 confirmada` · `2 confirmadas`.
 *
 * Existe porque a tela é em português e "1 confirmadas" salta aos olhos de
 * quem lê. Interpolar o `s` direto no texto não resolveria: as palavras aqui
 * são adjetivos que concordam em gênero, e cada chamada escolhe as duas formas.
 */
export function plural(count: number, singular: string, many: string): string {
  return `${count} ${count === 1 ? singular : many}`;
}

/** `2026-02` → `fev 26`. Cabeçalho de coluna da grade. */
export function formatMonthShort(month: string): string {
  const year = month.slice(2, 4);
  const index = Number(month.slice(5, 7)) - 1;
  return `${MONTH_SHORT[index] ?? '?'} ${year}`;
}

/** `2026-02` → `fevereiro de 2026`. */
export function formatMonthLong(month: string): string {
  const MESES = [
    'janeiro',
    'fevereiro',
    'março',
    'abril',
    'maio',
    'junho',
    'julho',
    'agosto',
    'setembro',
    'outubro',
    'novembro',
    'dezembro',
  ];
  const index = Number(month.slice(5, 7)) - 1;
  return `${MESES[index] ?? '?'} de ${month.slice(0, 4)}`;
}

/** O mês de hoje, `YYYY-MM`. */
export function currentMonth(): string {
  return today().slice(0, 7);
}

/** `2026-01` + 2 → `2026-03`. Navegação da grade, sem passar por `Date`. */
export function addMonthsToKey(month: string, delta: number): string {
  const total = Number(month.slice(0, 4)) * 12 + (Number(month.slice(5, 7)) - 1) + delta;
  const year = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return `${year}-${String(m).padStart(2, '0')}`;
}

/** Os N meses a partir de `start`, inclusive — as colunas da grade. */
export function monthSequence(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addMonthsToKey(start, i));
}

/** Primeiro e último dia de um mês `YYYY-MM`, para pedir à API. */
export function monthBounds(month: string): { from: ISODate; to: ISODate } {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** Primeiro e último dia do mês corrente — o recorte padrão da tela. */
export function currentMonthRange(): { from: ISODate; to: ISODate } {
  const { year, month } = partsOf(today());
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${last}` };
}

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MONTHS_SHORT = [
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

/**
 * O rótulo de um dia no extrato: "Hoje", "Ontem", "sexta, 31 out" — e o ano
 * quando não é o ano corrente ("14 mai 2027"), porque uma parcela de 2027
 * escrita só "14 mai" parece desta primavera.
 */
export function formatDayHeading(date: ISODate): string {
  const now = today();
  if (date === now) return 'Hoje';
  const { year, month, day } = partsOf(date);
  const current = partsOf(now);
  const asDate = new Date(Date.UTC(year, month - 1, day));
  const yesterday = new Date(Date.UTC(current.year, current.month - 1, current.day - 1));
  if (asDate.getTime() === yesterday.getTime()) return 'Ontem';
  const base = `${WEEKDAYS[asDate.getUTCDay()]}, ${day} ${MONTHS_SHORT[month - 1]}`;
  return year === current.year ? base : `${base} ${year}`;
}

/** `10 fev` no ano corrente, `10 fev 2027` fora dele. */
export function formatShortDate(date: ISODate): string {
  const { year, month, day } = partsOf(date);
  const base = `${day} ${MONTHS_SHORT[month - 1]}`;
  return year === partsOf(today()).year ? base : `${base} ${year}`;
}

/** `21 de dezembro`, para o meio de uma frase. O ano só quando é outro. */
export function formatLongDay(date: ISODate): string {
  const { year, day } = partsOf(date);
  const name = formatMonthLong(date.slice(0, 7)).split(' ')[0];
  const base = `${day} de ${name}`;
  return year === partsOf(today()).year ? base : `${base} de ${year}`;
}

/**
 * `10 de janeiro` ou `10 jan`, sem o ano, para o que está a poucos meses: em
 * dezembro, "10 de janeiro" é o mês que vem para qualquer pessoa.
 */
export function formatNearDay(date: ISODate, style: 'long' | 'short' = 'long'): string {
  const { month, day } = partsOf(date);
  const long = `${day} de ${formatMonthLong(date.slice(0, 7)).split(' ')[0]}`;
  return style === 'long' ? long : `${day} ${MONTHS_SHORT[month - 1]}`;
}

/**
 * `qua, 23 dez`: a data na margem de uma linha. O ano só aparece longe daqui: em
 * dezembro, "10 jan" é o mês que vem para qualquer pessoa.
 */
export function formatMarginDate(date: ISODate): string {
  if (date === today()) return 'hoje';
  const { year, month, day } = partsOf(date);
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]!.slice(0, 3);
  const base = `${day} ${MONTHS_SHORT[month - 1]}`;
  const now = partsOf(today());
  const monthsAway = Math.abs((year - now.year) * 12 + month - now.month);
  return monthsAway <= 6 ? `${weekday}, ${base}` : `${base} ${year}`;
}
