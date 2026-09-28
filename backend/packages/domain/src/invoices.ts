/**
 * Cartão de crédito (§8.4, §9.6, UC-060 a UC-073). Puro: recebe números,
 * devolve números.
 *
 * A decisão que organiza este arquivo: **"paga" não é um status gravado**.
 * `Invoice.status` guarda só o ciclo de datas (`OPEN` → `CLOSED`); pago,
 * parcial e saldo remanescente são calculados na leitura, sempre. O motivo
 * está no §15: a versão anterior do modelo gravava "paga", e um pagamento
 * parcial marcava a fatura como quitada enquanto o que sobrou não entrava em
 * fatura nenhuma. Dinheiro desaparecia.
 *
 * Com o derivado, remover um pagamento (UC-070) não precisa de NENHUMA escrita
 * de correção: a situação e o saldo carregado voltam sozinhos na próxima
 * leitura, porque nunca foram gravados.
 *
 * As fórmulas são as do §8.4:
 *
 *   compras(f)       = EXPENSE(f) − INCOME(f)            estorno abate
 *   saldoAnterior(f) = max(0, totalDevido(f−1) − pagamentos(f−1))
 *   totalDevido(f)   = compras(f) + saldoAnterior(f)
 *   pagamentos(f)    = TRANSFER com paysInvoiceId=f e status CLEARED
 */

import {
  addMonths,
  clampDayToMonth,
  compareDates,
  monthKey,
  partsOf,
  toISODate,
  type ISODate,
} from '@fina/utils';
import type { InvoiceSituation } from '@fina/contracts';
import { RuleViolation } from './errors';

export type { InvoiceSituation };

/** Teto de parcelas. Acima disso é financiamento, não parcelamento. */
export const MAX_INSTALLMENTS = 72;

// ------------------------------------------------------------ resolução

export interface CardCycle {
  closingDay: number;
  dueDay: number;
}

export interface InvoiceRef {
  /** `YYYY-MM`. O `referenceMonth` da fatura é sempre o dia 1 desse mês. */
  referenceMonth: string;
  closingDate: ISODate;
  dueDate: ISODate;
}

function assertDay(day: number, field: string): void {
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    throw new RuleViolation(`${field} precisa ser um dia entre 1 e 31`, 'CARD_DAY_INVALID');
  }
}

/**
 * Em qual fatura esta compra cai (UC-060).
 *
 * Até o dia do fechamento **inclusive** entra na fatura do próprio mês; a
 * partir do dia seguinte, na do mês seguinte. O `<=` é o critério de aceite
 * inteiro: com `<`, a compra feita no dia do fechamento pularia um mês e a
 * fatura fecharia sem ela.
 *
 * Dia maior que o mês vira o último dia (§9.6): `closingDay = 31` em fevereiro
 * fecha dia 28. É o mesmo `clampDayToMonth` da recorrência mensal, de
 * propósito — as duas regras são a mesma regra.
 *
 * As datas voltam para serem CONGELADAS na fatura (UC-032). Mudar o
 * `closingDay` do cartão depois não pode mexer em fatura que já existe: quem
 * tem uma fatura fechada dia 10 não pode vê-la reescrita como se tivesse
 * fechado dia 20.
 */
export function resolveInvoiceRef(cycle: CardCycle, date: ISODate): InvoiceRef {
  assertDay(cycle.closingDay, 'O dia de fechamento');
  assertDay(cycle.dueDay, 'O dia de vencimento');

  const { year, month, day } = partsOf(date);
  const closesOn = clampDayToMonth(year, month, cycle.closingDay);

  const firstOfRef =
    day <= closesOn ? toISODate(year, month, 1) : addMonths(toISODate(year, month, 1), 1);

  const ref = partsOf(firstOfRef);
  const closingDate = toISODate(
    ref.year,
    ref.month,
    clampDayToMonth(ref.year, ref.month, cycle.closingDay),
  );

  // O vencimento é a PRIMEIRA data com esse dia depois do fechamento, não o
  // dia do mês de referência. Cartão que fecha dia 28 e vence dia 5 vence no
  // mês seguinte; e o `<=` cobre o caso em que o mês curto encolheu o
  // vencimento até encostar no fechamento (fecha 28, vence 30, fevereiro).
  let dueDate = toISODate(ref.year, ref.month, clampDayToMonth(ref.year, ref.month, cycle.dueDay));
  if (compareDates(dueDate, closingDate) <= 0) {
    const next = partsOf(addMonths(firstOfRef, 1));
    dueDate = toISODate(
      next.year,
      next.month,
      clampDayToMonth(next.year, next.month, cycle.dueDay),
    );
  }

  return { referenceMonth: monthKey(firstOfRef), closingDate, dueDate };
}

// ------------------------------------------------------------ parcelamento

/**
 * Divide o total em N parcelas inteiras em centavos (UC-061).
 *
 * O resto vai TODO para a primeira parcela: `100,00 / 3` = 33,34 + 33,33 +
 * 33,33. A alternativa — espalhar o resto — daria valores diferentes no meio
 * do carnê sem motivo visível. O que não é negociável é a soma: as parcelas
 * somam exatamente o total, em todos os totais, ou um centavo evapora a cada
 * compra parcelada.
 */
export function splitInstallments(totalCents: number, count: number): number[] {
  if (!Number.isInteger(count) || count < 1 || count > MAX_INSTALLMENTS) {
    throw new RuleViolation(
      `O número de parcelas vai de 1 a ${MAX_INSTALLMENTS}`,
      'INSTALLMENT_COUNT_INVALID',
    );
  }
  if (!Number.isInteger(totalCents) || totalCents < count) {
    throw new RuleViolation(
      'O valor não dá nem um centavo por parcela',
      'INSTALLMENT_AMOUNT_TOO_SMALL',
    );
  }

  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;

  return Array.from({ length: count }, (_, i) => (i === 0 ? base + remainder : base));
}

/**
 * As datas das parcelas: uma por mês a partir da compra.
 *
 * Herda o clamp de `addMonths`, e é sempre a partir da data ORIGINAL — nunca
 * da parcela anterior. Somar mês a mês sobre o valor já encolhido faria uma
 * compra do dia 31 de janeiro virar dia 28 para sempre.
 */
export function installmentDates(firstDate: ISODate, count: number): ISODate[] {
  return Array.from({ length: count }, (_, i) => addMonths(firstDate, i));
}

// ------------------------------------------------------------ derivados

// A situação derivada vem de `@fina/contracts` (`enums.ts`): só `OPEN` e
// `CLOSED` existem no banco; `PARTIAL` e `PAID` são calculados aqui.

export interface InvoiceAmounts {
  closed: boolean;
  /** Soma das despesas com `invoiceId` desta fatura. NÃO filtra status. */
  purchaseCents: number;
  /** Soma das receitas com `invoiceId` desta fatura: os estornos. */
  refundCents?: number;
  /** Só pagamentos `CLEARED` (§8.4). */
  paymentsCents: number;
  previousTotalCents?: number;
  previousPaymentsCents?: number;
}

export interface InvoiceComputed {
  purchasesCents: number;
  previousBalanceCents: number;
  totalDueCents: number;
  paymentsCents: number;
  /** Quanto falta pagar. Nunca negativo. */
  remainingCents: number;
  /** O que a fatura seguinte carrega como saldo anterior. */
  carryOverCents: number;
  situation: InvoiceSituation;
}

/**
 * A situação derivada, isolada para que a fatura e o resumo do cartão usem
 * exatamente a mesma regra.
 *
 * Um desvio deliberado da leitura literal do §8.4: lá, `PAID` é "CLOSED e
 * pagamentos ≥ totalDevido", e `0 ≥ 0` é verdadeiro — uma fatura fechada VAZIA
 * apareceria como paga. Isso não é só estranho na tela: o UC-071 tranca a
 * edição de tudo que está em fatura `PAID`, então uma fatura zerada por
 * estorno ficaria impossível de corrigir justamente por estar zerada. Aqui,
 * `PAID` exige que tenha havido o que pagar ou o que foi pago.
 */
export function invoiceSituation(
  closed: boolean,
  totalDueCents: number,
  paymentsCents: number,
): InvoiceSituation {
  // Fatura aberta continua recebendo compras: pagar adiantado não fecha o
  // ciclo de datas, e chamá-la de paga esconderia o que ainda vai entrar.
  if (!closed) return 'OPEN';

  if (paymentsCents >= totalDueCents && (totalDueCents > 0 || paymentsCents > 0)) return 'PAID';
  if (paymentsCents > 0) return 'PARTIAL';
  return 'CLOSED';
}

export function computeInvoice(amounts: InvoiceAmounts): InvoiceComputed {
  const purchasesCents = amounts.purchaseCents - (amounts.refundCents ?? 0);

  // `max(0, …)`: pagar a mais não vira crédito na fatura seguinte. Quem pagou
  // demais tem um crédito com o BANCO, que aparecerá como estorno quando o
  // banco devolver — inventar o abatimento aqui mostraria um desconto que a
  // fatura de verdade não vai trazer.
  const previousBalanceCents = Math.max(
    0,
    (amounts.previousTotalCents ?? 0) - (amounts.previousPaymentsCents ?? 0),
  );

  const totalDueCents = purchasesCents + previousBalanceCents;
  const remainingCents = Math.max(0, totalDueCents - amounts.paymentsCents);

  return {
    purchasesCents,
    previousBalanceCents,
    totalDueCents,
    paymentsCents: amounts.paymentsCents,
    remainingCents,
    carryOverCents: remainingCents,
    situation: invoiceSituation(amounts.closed, totalDueCents, amounts.paymentsCents),
  };
}

export interface InvoiceChainItem extends Omit<
  InvoiceAmounts,
  'previousTotalCents' | 'previousPaymentsCents'
> {
  id: string;
}

export interface InvoiceChainResult extends InvoiceComputed {
  id: string;
}

/**
 * Várias faturas do mesmo cartão, da mais antiga para a mais nova.
 *
 * O saldo anterior é RECURSIVO — `saldoAnterior(f)` depende de
 * `totalDevido(f−1)`, que por sua vez já contém o saldo anterior DELE. Três
 * meses pagando metade não deixam metade pendurada: deixam uma dívida que
 * cresce. Calcular uma fatura isolada, olhando só a anterior, perderia isso, e
 * por isso a corrente existe.
 *
 * **Só fatura FECHADA carrega as próprias compras.** A fórmula do §8.4 não faz
 * essa distinção, e sem ela uma compra de hoje apareceria imediatamente como
 * "saldo anterior" da fatura do mês que vem — que é onde as parcelas futuras
 * já criaram faturas. A pessoa veria a mesma compra somada em todos os meses
 * seguintes, e a fatura de dezembro de uma compra de março mostraria uma
 * dívida que ninguém contraiu. Enquanto a fatura não fecha não há o que
 * carregar: não existe prazo vencido.
 *
 * O que uma fatura aberta CONTINUA carregando é o que ela própria herdou e não
 * foi pago — essa dívida é real, já venceu, e some do controle se parar aqui.
 */
export function computeInvoiceChain(items: readonly InvoiceChainItem[]): InvoiceChainResult[] {
  let carryCents = 0;

  return items.map((item) => {
    const computed = computeInvoice({
      ...item,
      previousTotalCents: carryCents,
      previousPaymentsCents: 0,
    });

    carryCents = item.closed
      ? computed.remainingCents
      : Math.max(0, computed.previousBalanceCents - computed.paymentsCents);

    return { id: item.id, ...computed };
  });
}

// ------------------------------------------------------------------ limite

export interface LimitUsage {
  usedCents: number;
  availableCents: number;
  /** `null` quando o cartão não tem limite cadastrado: 0 não é "0%". */
  percentUsed: number | null;
}

/**
 * UC-072. Limite menos as faturas em aberto e as compras ainda não faturadas.
 *
 * As duas parcelas são necessárias: quem olhou a fatura hoje já gastou também
 * o que comprou depois do fechamento, e esse dinheiro ainda não está em
 * nenhuma fatura fechada.
 */
export function availableLimit(
  limitCents: number,
  usage: { openInvoicesCents: number; unbilledCents: number },
): LimitUsage {
  const usedCents = usage.openInvoicesCents + usage.unbilledCents;

  return {
    usedCents,
    availableCents: Math.max(0, limitCents - usedCents),
    percentUsed: limitCents > 0 ? Math.round((usedCents * 100) / limitCents) : null,
  };
}
