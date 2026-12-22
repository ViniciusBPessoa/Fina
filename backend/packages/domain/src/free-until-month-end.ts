/**
 * "Livre até o fim do mês" (UC-141). Puro: recebe o que já foi lido do banco,
 * devolve o número e cada parcela dele.
 *
 *   livre = saldo em conta corrente e carteira
 *         − saídas pendentes e previstas até o fim do mês
 *         − dívida do cartão que já existe
 *         − o que falta guardar neste mês
 *
 * A decisão que organiza este arquivo é a ASSIMETRIA: saída que ainda não
 * aconteceu desconta, entrada que ainda não aconteceu não soma. Quem gasta
 * contando com um freela que não veio fica no vermelho; quem não contava com
 * ele só tem uma boa surpresa. O total esperado volta à parte.
 *
 * A outra é que nada conta duas vezes. Cada real comprometido entra por UMA
 * porta: ou já saiu do saldo, ou é pendente, ou é previsto, ou é dívida do
 * cartão. Quem monta a entrada (o `core`) escolhe a porta; aqui só se soma.
 */

import { isAfter, isBefore, type ISODate } from '@fina/utils';

type Direction = 'IN' | 'OUT';

/** Um lançamento `PENDING` da conta corrente ou da carteira. */
export interface PendingEntry {
  date: ISODate;
  direction: Direction;
  amountCents: number;
}

/** Uma ocorrência prevista que ainda não virou lançamento. */
export interface PlannedEntry extends PendingEntry {
  /** O valor é uma estimativa. Estimado em zero = não há estimativa nenhuma. */
  estimated: boolean;
  /** Está ligada a uma meta: esta saída É dinheiro sendo guardado. */
  savesForGoal: boolean;
}

export interface MonthSavings {
  /** Quanto o plano manda guardar no mês. Zero sem plano. */
  targetCents: number;
  /** O que saiu para poupança ou meta no mês, efetivado ou pendente. */
  movedCents: number;
  /** O que voltou da poupança no mês. */
  returnedCents: number;
}

export interface FreeUntilMonthEndInput {
  today: ISODate;
  period: { from: ISODate; to: ISODate };
  balanceCents: number;
  pending: readonly PendingEntry[];
  planned: readonly PlannedEntry[];
  cardDebtCents: number;
  savings: MonthSavings;
}

export interface FreeUntilMonthEndResult {
  /** Pode ser negativo: é o aviso de que o mês já não fecha. */
  freeCents: number;
  components: {
    balanceCents: number;
    pendingOutflowCents: number;
    plannedOutflowCents: number;
    cardDebtCents: number;
    savingsRemainingCents: number;
  };
  /** Quanto das saídas acima já passou da data. Já está dentro delas. */
  overdueOutflowCents: number;
  expectedIncomeCents: number;
  unestimatedOutflowCount: number;
  unestimatedIncomeCount: number;
}

/**
 * Quanto se deve ao cartão, da fatura mais antiga para a mais nova.
 *
 * A dívida é arrastada em sequência porque um pagamento quita também o saldo
 * anterior: quem deve 100 de novembro e 50 de dezembro e paga 150 na fatura de
 * dezembro não deve nada. Somar cada fatura isolada cobraria os 100 de novo.
 *
 * O `max(0)` a cada passo é o de `computeInvoice`: pagar a mais não vira
 * crédito na fatura seguinte.
 *
 * `looseTransfersCents` são as transferências para o cartão feitas pelo
 * formulário comum, sem apontar fatura. O dinheiro já saiu da conta, então não
 * abatê-las descontaria o mesmo pagamento duas vezes.
 */
export function cardDebt(
  invoices: readonly { purchasesCents: number; paymentsCents: number }[],
  looseTransfersCents = 0,
): number {
  const owed = invoices.reduce(
    (debt, invoice) => Math.max(0, debt + invoice.purchasesCents - invoice.paymentsCents),
    0,
  );
  return Math.max(0, owed - looseTransfersCents);
}

export function computeFreeUntilMonthEnd(input: FreeUntilMonthEndInput): FreeUntilMonthEndResult {
  const { today, period, balanceCents, cardDebtCents, savings } = input;

  let pendingOutflowCents = 0;
  let plannedOutflowCents = 0;
  let overdueOutflowCents = 0;
  let expectedIncomeCents = 0;
  let unestimatedOutflowCount = 0;
  let unestimatedIncomeCount = 0;
  let plannedSavingsCents = 0;

  for (const entry of input.pending) {
    if (isAfter(entry.date, period.to)) continue;
    if (entry.direction === 'IN') {
      expectedIncomeCents += entry.amountCents;
      continue;
    }
    pendingOutflowCents += entry.amountCents;
    if (isBefore(entry.date, today)) overdueOutflowCents += entry.amountCents;
  }

  for (const entry of input.planned) {
    if (isAfter(entry.date, period.to)) continue;

    // Um variável sem histórico nem valor padrão chega como zero. Zero aqui
    // seria afirmar que a conta de luz é de graça: ela fica fora e é contada.
    if (entry.estimated && entry.amountCents === 0) {
      if (entry.direction === 'IN') unestimatedIncomeCount += 1;
      else unestimatedOutflowCount += 1;
      continue;
    }

    if (entry.direction === 'IN') {
      expectedIncomeCents += entry.amountCents;
      continue;
    }
    plannedOutflowCents += entry.amountCents;
    if (isBefore(entry.date, today)) overdueOutflowCents += entry.amountCents;
    // Só o que é DESTE mês abate o plano deste mês: o aporte atrasado de
    // novembro não cumpre dezembro.
    if (entry.savesForGoal && !isBefore(entry.date, period.from)) {
      plannedSavingsCents += entry.amountCents;
    }
  }

  // `max(0)`: resgatar da poupança mais do que se guardou no mês devolve a
  // meta inteira do plano, nunca mais que ela.
  const alreadySaved = Math.max(0, savings.movedCents - savings.returnedCents);
  const savingsRemainingCents = Math.max(
    0,
    savings.targetCents - alreadySaved - plannedSavingsCents,
  );

  return {
    freeCents:
      balanceCents -
      pendingOutflowCents -
      plannedOutflowCents -
      cardDebtCents -
      savingsRemainingCents,
    components: {
      balanceCents,
      pendingOutflowCents,
      plannedOutflowCents,
      cardDebtCents,
      savingsRemainingCents,
    },
    overdueOutflowCents,
    expectedIncomeCents,
    unestimatedOutflowCount,
    unestimatedIncomeCount,
  };
}
