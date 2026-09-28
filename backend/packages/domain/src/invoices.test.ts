/**
 * Os casos de borda do cartão (etapa 8). Escritos ANTES da implementação.
 *
 * Três deles são a etapa inteira:
 *
 *   - a compra no dia do fechamento (UC-060), que é um `<=` e não um `<`;
 *   - `100,00 / 3` (UC-061), onde a soma das parcelas tem que bater com o
 *     total em TODOS os totais, não só no do exemplo;
 *   - o pagamento parcial (UC-069), onde o que sobrou precisa aparecer na
 *     fatura seguinte sem que nada tenha sido gravado.
 */

import { describe, expect, it } from 'vitest';
import {
  computeInvoice,
  computeInvoiceChain,
  installmentDates,
  invoiceSituation,
  resolveInvoiceRef,
  splitInstallments,
  availableLimit,
} from './invoices';
import { RuleViolation } from './errors';

describe('resolveInvoiceRef', () => {
  it('compra NO dia do fechamento entra na fatura do mês (UC-060)', () => {
    const ref = resolveInvoiceRef({ closingDay: 10, dueDay: 17 }, '2026-03-10');

    expect(ref.referenceMonth).toBe('2026-03');
    expect(ref.closingDate).toBe('2026-03-10');
  });

  it('compra no dia SEGUINTE entra na fatura do mês que vem (UC-060)', () => {
    const ref = resolveInvoiceRef({ closingDay: 10, dueDay: 17 }, '2026-03-11');

    expect(ref.referenceMonth).toBe('2026-04');
    expect(ref.closingDate).toBe('2026-04-10');
  });

  it('closingDay=31 em fevereiro cai no último dia do mês (UC-031)', () => {
    const ref = resolveInvoiceRef({ closingDay: 31, dueDay: 10 }, '2026-02-28');

    expect(ref.referenceMonth).toBe('2026-02');
    expect(ref.closingDate).toBe('2026-02-28');
  });

  it('closingDay=31 em fevereiro: não existe "dia seguinte" dentro do mês', () => {
    // 28/02 É o fechamento, então 01/03 já é a fatura de março — e março tem
    // 31 dias, então o fechamento dela é mesmo dia 31.
    const ref = resolveInvoiceRef({ closingDay: 31, dueDay: 10 }, '2026-03-01');

    expect(ref.referenceMonth).toBe('2026-03');
    expect(ref.closingDate).toBe('2026-03-31');
  });

  it('vencimento depois do fechamento fica no mesmo mês', () => {
    const ref = resolveInvoiceRef({ closingDay: 10, dueDay: 17 }, '2026-03-05');

    expect(ref.dueDate).toBe('2026-03-17');
  });

  it('vencimento ANTES do fechamento vai para o mês seguinte', () => {
    // Fecha dia 28, vence dia 5: o dia 5 que interessa é o do mês que vem.
    const ref = resolveInvoiceRef({ closingDay: 28, dueDay: 5 }, '2026-03-02');

    expect(ref.closingDate).toBe('2026-03-28');
    expect(ref.dueDate).toBe('2026-04-05');
  });

  it('vencimento no MESMO dia do fechamento vai para o mês seguinte', () => {
    const ref = resolveInvoiceRef({ closingDay: 10, dueDay: 10 }, '2026-03-02');

    expect(ref.dueDate).toBe('2026-04-10');
  });

  it('vencimento nunca cai antes do fechamento, nem por causa de mês curto', () => {
    // Fecha 28, vence 30: em fevereiro o dia 30 viraria 28 — o mesmo dia do
    // fechamento. Empurrar para março é o que mantém "vence DEPOIS de fechar".
    const ref = resolveInvoiceRef({ closingDay: 28, dueDay: 30 }, '2026-02-10');

    expect(ref.closingDate).toBe('2026-02-28');
    expect(ref.dueDate).toBe('2026-03-30');
  });

  it('vira o ano', () => {
    const ref = resolveInvoiceRef({ closingDay: 20, dueDay: 28 }, '2026-12-25');

    expect(ref.referenceMonth).toBe('2027-01');
    expect(ref.closingDate).toBe('2027-01-20');
    expect(ref.dueDate).toBe('2027-01-28');
  });

  it('recusa dia de fechamento fora do calendário', () => {
    expect(() => resolveInvoiceRef({ closingDay: 0, dueDay: 10 }, '2026-03-01')).toThrow(
      RuleViolation,
    );
    expect(() => resolveInvoiceRef({ closingDay: 32, dueDay: 10 }, '2026-03-01')).toThrow(
      RuleViolation,
    );
  });
});

describe('splitInstallments', () => {
  it('R$ 100,00 em 3× = 33,34 + 33,33 + 33,33 (UC-061)', () => {
    expect(splitInstallments(10_000, 3)).toEqual([3334, 3333, 3333]);
  });

  it('divisão exata não sobra nada', () => {
    expect(splitInstallments(9_000, 3)).toEqual([3000, 3000, 3000]);
  });

  it('1× é a compra inteira', () => {
    expect(splitInstallments(10_000, 1)).toEqual([10_000]);
  });

  it('a soma das parcelas SEMPRE bate com o total', () => {
    // O critério de aceite não é sobre um valor: é sobre todos eles.
    for (let total = 1; total <= 400; total += 1) {
      for (let n = 1; n <= 12; n += 1) {
        if (total < n) continue;
        const parts = splitInstallments(total, n);
        expect(parts).toHaveLength(n);
        expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
        expect(parts.every((p) => p > 0)).toBe(true);
      }
    }
  });

  it('o resto vai todo para a PRIMEIRA parcela', () => {
    // 100 em 6× = 16,66...; resto 4 centavos → a primeira paga 20, não 17.
    expect(splitInstallments(100, 6)).toEqual([20, 16, 16, 16, 16, 16]);
  });

  it('recusa parcelar em menos de um centavo por parcela', () => {
    expect(() => splitInstallments(2, 3)).toThrow(RuleViolation);
  });

  it('recusa número de parcelas inválido', () => {
    expect(() => splitInstallments(10_000, 0)).toThrow(RuleViolation);
    expect(() => splitInstallments(10_000, 2.5)).toThrow(RuleViolation);
    expect(() => splitInstallments(10_000, 200)).toThrow(RuleViolation);
  });
});

describe('installmentDates', () => {
  it('uma por mês a partir da compra', () => {
    expect(installmentDates('2026-03-08', 3)).toEqual(['2026-03-08', '2026-04-08', '2026-05-08']);
  });

  it('dia 31 encolhe nos meses curtos e NÃO pula mês', () => {
    expect(installmentDates('2026-01-31', 4)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
  });
});

describe('computeInvoice', () => {
  const base = { closed: true, previousTotalCents: 0, previousPaymentsCents: 0 };

  it('compras somam e estorno ABATE, sem virar receita (UC-064)', () => {
    const inv = computeInvoice({
      ...base,
      purchaseCents: 50_000,
      refundCents: 12_000,
      paymentsCents: 0,
    });

    expect(inv.purchasesCents).toBe(38_000);
    expect(inv.totalDueCents).toBe(38_000);
  });

  it('compra PENDING já pertence à fatura — quem filtra status é o chamador', () => {
    // A regra do §8.4 vive na consulta do `core`; aqui só se prova que o
    // domínio soma o que recebe, sem um segundo filtro escondido.
    const inv = computeInvoice({ ...base, purchaseCents: 10_000, paymentsCents: 0 });

    expect(inv.totalDueCents).toBe(10_000);
  });

  it('pagamento parcial deixa PARTIAL e carrega o resto (UC-069)', () => {
    const outubro = computeInvoice({
      ...base,
      purchaseCents: 200_000,
      paymentsCents: 120_000,
    });

    expect(outubro.situation).toBe('PARTIAL');
    expect(outubro.carryOverCents).toBe(80_000);

    const novembro = computeInvoice({
      ...base,
      purchaseCents: 0,
      paymentsCents: 0,
      previousTotalCents: outubro.totalDueCents,
      previousPaymentsCents: 120_000,
    });

    expect(novembro.previousBalanceCents).toBe(80_000);
    expect(novembro.totalDueCents).toBe(80_000);
  });

  it('quitar a fatura antiga zera o saldo anterior da seguinte SOZINHO', () => {
    // O passo 5 do §7.17: nada é recalculado e gravado.
    const novembro = computeInvoice({
      ...base,
      purchaseCents: 0,
      paymentsCents: 0,
      previousTotalCents: 200_000,
      previousPaymentsCents: 200_000,
    });

    expect(novembro.previousBalanceCents).toBe(0);
  });

  it('pagar a mais NÃO vira crédito na fatura seguinte', () => {
    const inv = computeInvoice({
      ...base,
      purchaseCents: 0,
      paymentsCents: 0,
      previousTotalCents: 100_000,
      previousPaymentsCents: 150_000,
    });

    expect(inv.previousBalanceCents).toBe(0);
  });

  it('pagamento PENDING não quita: quem soma só CLEARED é o chamador', () => {
    const inv = computeInvoice({ ...base, purchaseCents: 100_000, paymentsCents: 0 });

    expect(inv.situation).toBe('CLOSED');
    expect(inv.remainingCents).toBe(100_000);
  });

  it('fatura aberta nunca é PAID, mesmo já paga', () => {
    // Pagar adiantado não fecha o ciclo de datas: continuam entrando compras.
    const inv = computeInvoice({
      ...base,
      closed: false,
      purchaseCents: 100_000,
      paymentsCents: 100_000,
    });

    expect(inv.situation).toBe('OPEN');
  });

  it('pagamento exato vira PAID (UC-068)', () => {
    const inv = computeInvoice({ ...base, purchaseCents: 100_000, paymentsCents: 100_000 });

    expect(inv.situation).toBe('PAID');
    expect(inv.remainingCents).toBe(0);
  });

  it('fatura fechada VAZIA não é "paga" — é só uma fatura sem nada', () => {
    // Importa porque o UC-071 tranca o que está PAID: uma fatura zerada por
    // estorno ficaria impossível de corrigir justamente por estar zerada.
    const vazia = computeInvoice({ ...base, purchaseCents: 0, paymentsCents: 0 });
    expect(vazia.situation).toBe('CLOSED');

    const estornada = computeInvoice({
      ...base,
      purchaseCents: 30_000,
      refundCents: 30_000,
      paymentsCents: 0,
    });
    expect(estornada.situation).toBe('CLOSED');
  });

  it('o que sobra nunca é negativo', () => {
    const inv = computeInvoice({ ...base, purchaseCents: 10_000, paymentsCents: 30_000 });

    expect(inv.remainingCents).toBe(0);
  });
});

describe('computeInvoiceChain', () => {
  it('o remanescente atravessa VÁRIAS faturas seguidas', () => {
    // Três meses pagando metade: a dívida tem que crescer, não sumir.
    const chain = computeInvoiceChain([
      { id: 'a', closed: true, purchaseCents: 100_000, paymentsCents: 50_000 },
      { id: 'b', closed: true, purchaseCents: 100_000, paymentsCents: 50_000 },
      { id: 'c', closed: false, purchaseCents: 100_000, paymentsCents: 0 },
    ]);

    expect(chain[0]!.previousBalanceCents).toBe(0);
    expect(chain[0]!.totalDueCents).toBe(100_000);

    expect(chain[1]!.previousBalanceCents).toBe(50_000);
    expect(chain[1]!.totalDueCents).toBe(150_000);

    expect(chain[2]!.previousBalanceCents).toBe(100_000);
    expect(chain[2]!.totalDueCents).toBe(200_000);
  });

  it('quitar no meio corta a corrente dali para a frente', () => {
    const chain = computeInvoiceChain([
      { id: 'a', closed: true, purchaseCents: 100_000, paymentsCents: 100_000 },
      { id: 'b', closed: true, purchaseCents: 40_000, paymentsCents: 0 },
    ]);

    expect(chain[0]!.situation).toBe('PAID');
    expect(chain[1]!.previousBalanceCents).toBe(0);
    expect(chain[1]!.totalDueCents).toBe(40_000);
  });

  it('fatura AINDA ABERTA não empurra as próprias compras para a seguinte', () => {
    // O caso real: uma compra parcelada cria a fatura de abril hoje, em março.
    // Se março (aberta) carregasse, abril mostraria a compra de março como
    // dívida vencida — e a de maio mostraria as duas.
    const chain = computeInvoiceChain([
      { id: 'mar', closed: false, purchaseCents: 100_000, paymentsCents: 0 },
      { id: 'abr', closed: false, purchaseCents: 3_333, paymentsCents: 0 },
    ]);

    expect(chain[1]!.previousBalanceCents).toBe(0);
    expect(chain[1]!.totalDueCents).toBe(3_333);
  });

  it('mas a dívida que a fatura aberta HERDOU continua atravessando', () => {
    // Março fechou devendo; abril ainda está aberta; maio já existe por causa
    // de uma parcela. A dívida de março não pode sumir no caminho.
    const chain = computeInvoiceChain([
      { id: 'mar', closed: true, purchaseCents: 100_000, paymentsCents: 0 },
      { id: 'abr', closed: false, purchaseCents: 50_000, paymentsCents: 0 },
      { id: 'mai', closed: false, purchaseCents: 3_333, paymentsCents: 0 },
    ]);

    expect(chain[1]!.previousBalanceCents).toBe(100_000);
    expect(chain[2]!.previousBalanceCents).toBe(100_000);
    expect(chain[2]!.totalDueCents).toBe(103_333);
  });

  it('pagar a dívida herdada numa fatura aberta encerra a corrente', () => {
    const chain = computeInvoiceChain([
      { id: 'mar', closed: true, purchaseCents: 100_000, paymentsCents: 0 },
      { id: 'abr', closed: false, purchaseCents: 50_000, paymentsCents: 100_000 },
      { id: 'mai', closed: false, purchaseCents: 3_333, paymentsCents: 0 },
    ]);

    expect(chain[2]!.previousBalanceCents).toBe(0);
  });

  it('corrente vazia devolve lista vazia', () => {
    expect(computeInvoiceChain([])).toEqual([]);
  });
});

describe('invoiceSituation', () => {
  it('é a mesma regra usada pela fatura inteira', () => {
    expect(invoiceSituation(false, 0, 0)).toBe('OPEN');
    expect(invoiceSituation(true, 100, 0)).toBe('CLOSED');
    expect(invoiceSituation(true, 100, 40)).toBe('PARTIAL');
    expect(invoiceSituation(true, 100, 100)).toBe('PAID');
  });
});

describe('availableLimit', () => {
  it('limite menos o que já está devendo e o que ainda não fechou (UC-072)', () => {
    const limit = availableLimit(500_000, { openInvoicesCents: 120_000, unbilledCents: 30_000 });

    expect(limit.usedCents).toBe(150_000);
    expect(limit.availableCents).toBe(350_000);
    expect(limit.percentUsed).toBe(30);
  });

  it('estourar o limite mostra zero disponível, não número negativo', () => {
    const limit = availableLimit(100_000, { openInvoicesCents: 130_000, unbilledCents: 0 });

    expect(limit.availableCents).toBe(0);
    expect(limit.percentUsed).toBe(130);
  });

  it('cartão sem limite cadastrado não inventa percentual', () => {
    const limit = availableLimit(0, { openInvoicesCents: 50_000, unbilledCents: 0 });

    expect(limit.availableCents).toBe(0);
    expect(limit.percentUsed).toBeNull();
  });
});
