/**
 * Saldo (§8.6). Puro: recebe conta e movimentos, devolve número.
 *
 * As três regras que este arquivo guarda, e que não podem estar espalhadas:
 *
 *   1. O SINAL. Receita soma; despesa subtrai; transferência subtrai da origem
 *      e soma no destino. Uma transferência é UM registro que mexe em duas
 *      contas, e é aqui que isso vira aritmética.
 *
 *   2. O CORTE DA `initialBalanceDate`. Lançamento anterior a essa data é
 *      histórico importado: entra nos relatórios do período, mas NÃO no saldo,
 *      porque o saldo inicial já o contém. Somar os dois conta o mesmo dinheiro
 *      duas vezes.
 *
 *   3. O STATUS. Só `CLEARED` entra no saldo real. `PENDING` é dinheiro
 *      combinado, não dinheiro que caiu — ele aparece no saldo projetado.
 *
 * O `core` agrega no Postgres por desempenho, mas a soma final passa por
 * `balanceFromBuckets` justamente para que exista um lugar só onde o sinal é
 * decidido.
 */

import { addDays, compareDates, isBefore, type ISODate } from '@fina/utils';

export type MovementType = 'INCOME' | 'EXPENSE' | 'TRANSFER';
export type MovementStatus = 'PENDING' | 'CLEARED';

export interface BalanceAccount {
  id: string;
  initialBalanceCents: number;
  initialBalanceDate: ISODate;
}

export interface BalanceMovement {
  type: MovementType;
  status: MovementStatus;
  date: ISODate;
  /** Sempre positivo: a direção vem do `type` (§8.1). */
  amountCents: number;
  accountId: string;
  toAccountId?: string | null;
}

/** Os quatro totais que o §8.6 soma, já separados por papel da conta. */
export interface BalanceBuckets {
  incomeCents: number;
  expenseCents: number;
  transferOutCents: number;
  transferInCents: number;
}

export const EMPTY_BUCKETS: BalanceBuckets = {
  incomeCents: 0,
  expenseCents: 0,
  transferOutCents: 0,
  transferInCents: 0,
};

/** A fórmula do §8.6, e o único lugar onde o sinal do saldo é decidido. */
export function balanceFromBuckets(initialBalanceCents: number, buckets: BalanceBuckets): number {
  return (
    initialBalanceCents +
    buckets.incomeCents -
    buckets.expenseCents -
    buckets.transferOutCents +
    buckets.transferInCents
  );
}

/**
 * Quanto ESTE movimento mexe no saldo DESTA conta: +valor, -valor ou 0.
 *
 * Zero acontece quando o movimento não é da conta — o caso normal ao varrer
 * uma lista de lançamentos do workspace inteiro.
 */
export function movementDelta(movement: BalanceMovement, accountId: string): number {
  if (movement.type === 'TRANSFER') {
    if (movement.accountId === accountId) return -movement.amountCents;
    if (movement.toAccountId === accountId) return movement.amountCents;
    return 0;
  }

  if (movement.accountId !== accountId) return 0;
  return movement.type === 'INCOME' ? movement.amountCents : -movement.amountCents;
}

export interface BalanceOptions {
  /** `true` soma também o que está `PENDING`: é o saldo projetado (UC-050). */
  includePending?: boolean;
  /** Saldo NAQUELE dia: ignora o que vem depois. Usado na reconciliação. */
  until?: ISODate;
}

/**
 * `true` quando o movimento conta para o saldo da conta na data pedida.
 *
 * Reúne os três filtros do §8.6 — corte da data inicial, status e janela — num
 * predicado só, para que `computeBalance` e o histórico apliquem exatamente as
 * mesmas regras.
 */
export function countsForBalance(
  movement: BalanceMovement,
  account: BalanceAccount,
  options: BalanceOptions = {},
): boolean {
  if (movementDelta(movement, account.id) === 0) return false;
  if (!options.includePending && movement.status !== 'CLEARED') return false;
  if (isBefore(movement.date, account.initialBalanceDate)) return false;
  if (options.until && compareDates(movement.date, options.until) > 0) return false;
  return true;
}

export function computeBalance(
  account: BalanceAccount,
  movements: readonly BalanceMovement[],
  options: BalanceOptions = {},
): number {
  const buckets = { ...EMPTY_BUCKETS };

  for (const movement of movements) {
    if (!countsForBalance(movement, account, options)) continue;

    if (movement.type === 'TRANSFER') {
      if (movement.accountId === account.id) buckets.transferOutCents += movement.amountCents;
      else buckets.transferInCents += movement.amountCents;
    } else if (movement.type === 'INCOME') {
      buckets.incomeCents += movement.amountCents;
    } else {
      buckets.expenseCents += movement.amountCents;
    }
  }

  return balanceFromBuckets(account.initialBalanceCents, buckets);
}

export interface BalancePoint {
  date: ISODate;
  balanceCents: number;
}

/**
 * UC-036. A série para o gráfico.
 *
 * Um ponto por dia em que algo mudou, mais as duas bordas do intervalo — e não
 * um ponto por dia do calendário. Doze meses de histórico viram algumas dezenas
 * de pontos em vez de 365, e o gráfico é o mesmo: entre dois lançamentos o
 * saldo não muda, então a linha é um degrau, não uma rampa.
 */
export function buildBalanceHistory(
  account: BalanceAccount,
  movements: readonly BalanceMovement[],
  range: { from: ISODate; to: ISODate },
  options: BalanceOptions = {},
): BalancePoint[] {
  const relevant = movements
    .filter((m) => countsForBalance(m, account, { ...options, until: range.to }))
    .sort((a, b) => compareDates(a.date, b.date));

  // Saldo com que o intervalo começa: tudo que aconteceu antes de `from`
  let running = account.initialBalanceCents;
  let index = 0;
  while (index < relevant.length && isBefore(relevant[index]!.date, range.from)) {
    running += movementDelta(relevant[index]!, account.id);
    index += 1;
  }

  const points: BalancePoint[] = [{ date: range.from, balanceCents: running }];

  while (index < relevant.length) {
    const day = relevant[index]!.date;
    while (index < relevant.length && relevant[index]!.date === day) {
      running += movementDelta(relevant[index]!, account.id);
      index += 1;
    }

    // Um ponto por dia, com o saldo do fim do dia
    if (day === points[points.length - 1]!.date) {
      points[points.length - 1]!.balanceCents = running;
    } else {
      points.push({ date: day, balanceCents: running });
    }
  }

  const last = points[points.length - 1]!;
  if (last.date !== range.to) points.push({ date: range.to, balanceCents: running });

  return points;
}

/**
 * Patrimônio consolidado (UC-035): a soma das contas marcadas.
 *
 * Cartão não recebe tratamento especial e é isso que faz a conta fechar: as
 * compras são despesas na conta do cartão, então o saldo dele já nasce
 * negativo, e somar direto subtrai a dívida do patrimônio.
 */
export function netWorth(
  balances: readonly { balanceCents: number; includeInTotal: boolean }[],
): number {
  return balances.reduce((total, a) => (a.includeInTotal ? total + a.balanceCents : total), 0);
}

/** Intervalo padrão do gráfico quando a tela não manda um: os últimos 90 dias. */
export function defaultHistoryRange(today: ISODate): { from: ISODate; to: ISODate } {
  return { from: addDays(today, -90), to: today };
}
