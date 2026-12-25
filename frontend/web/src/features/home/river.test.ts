import { describe, expect, it } from 'vitest';
import type { CreditCard, FreeEntry, FreeUntilMonthEnd } from '@fina/contracts';
import { bankRiver, blindRiver, buildRiver, shapeRiver, sumHistories, type River } from './river';

const HOJE = '2026-12-17';

const conta = (date: string, amountCents: number | null, overdue = false): FreeEntry => ({
  name: 'Conta',
  date,
  amountCents,
  estimated: amountCents === null,
  overdue,
  plannedItemId: `item-${date}`,
  plannedDate: date,
  transactionId: null,
});

/** 5.912,40 nas contas, 989,80 a pagar, 1.718,08 no cartão, 200,00 a guardar. */
const livre: FreeUntilMonthEnd = {
  period: { from: '2026-12-01', to: '2026-12-31' },
  freeCents: 300_452,
  components: {
    balanceCents: 591_240,
    pendingOutflowCents: 0,
    plannedOutflowCents: 98_980,
    cardDebtCents: 171_808,
    savingsRemainingCents: 20_000,
  },
  details: {
    accounts: [{ accountId: 'corrente', name: 'Conta', balanceCents: 591_240 }],
    outflows: [
      conta('2026-12-10', 48_000, true),
      conta('2026-12-14', 38_990, true),
      conta('2026-12-15', null, true),
      conta('2026-12-18', 11_990),
    ],
    incomes: [],
    cards: [{ accountId: 'cartao', name: 'Cartão', debtCents: 171_808 }],
    savingsTargetCents: 70_000,
  },
  overdueOutflowCents: 86_990,
  expectedIncomeCents: 0,
  unestimatedOutflowCount: 1,
  unestimatedIncomeCount: 0,
};

const cartoes = [
  { accountId: 'cartao', currentInvoice: { dueDate: '2027-01-10' } },
] as unknown as CreditCard[];

const curto: River = {
  from: '2026-12-01',
  to: '2026-12-31',
  today: HOJE,
  freeCents: -81_000,
  balanceCents: 64_000,
  streams: [{ part: 'bills', date: '2026-12-20', cents: 145_000 }],
  past: [
    { date: '2026-12-01', cents: 295_000 },
    { date: '2026-12-10', cents: 94_000 },
    { date: HOJE, cents: 64_000 },
  ],
};

describe('buildRiver', () => {
  it('o livre e as partes somam o saldo', () => {
    const river = buildRiver(livre, cartoes, null, HOJE);
    const saem = river.streams.reduce((total, stream) => total + stream.cents, 0);
    expect(river.freeCents + saem).toBe(river.balanceCents);
  });

  it('o que venceu sai de hoje em diante, junto, e o sem estimativa fica fora', () => {
    const { streams } = buildRiver(livre, cartoes, null, HOJE);
    expect(streams).toEqual([
      { part: 'bills', date: HOJE, cents: 86_990 },
      { part: 'bills', date: '2026-12-18', cents: 11_990 },
      { part: 'savings', date: '2026-12-31', cents: 20_000 },
      { part: 'cards', date: '2027-01-10', cents: 171_808 },
    ]);
  });

  it('sem saber quando a fatura vence, ela sai no fim do mês', () => {
    const { streams } = buildRiver(livre, undefined, null, HOJE);
    expect(streams.find((stream) => stream.part === 'cards')?.date).toBe('2026-12-31');
  });
});

describe('sumHistories', () => {
  it('soma as contas em cada dia em que alguma mudou', () => {
    const ponto = (date: string, balanceCents: number) => ({ date, balanceCents });
    expect(
      sumHistories([
        { points: [ponto('2026-12-01', 100), ponto('2026-12-05', 300)] },
        { points: [ponto('2026-12-01', 50), ponto('2026-12-03', 20)] },
      ]),
    ).toEqual([
      { date: '2026-12-01', cents: 150 },
      { date: '2026-12-03', cents: 120 },
      { date: '2026-12-05', cents: 320 },
    ]);
  });
});

describe('shapeRiver', () => {
  const cheio = buildRiver(
    livre,
    cartoes,
    [
      { date: '2026-12-01', cents: 231_177 },
      { date: '2026-12-05', cents: 801_177 },
      { date: '2026-12-08', cents: 698_729 },
      { date: HOJE, cents: 591_240 },
    ],
    HOJE,
  );

  it('empilha sem sobrepor, com quem sai por último logo abaixo do livre', () => {
    const { free, bands } = shapeRiver(cheio, 1360, 300);
    const pilha = [...bands].reverse();
    expect(pilha.map((band) => band.part)).toEqual(['cards', 'savings', 'bills', 'bills']);
    let fundo = free.y + free.height;
    for (const band of pilha) {
      expect(band.y).toBeGreaterThanOrEqual(fundo - 0.01);
      fundo = band.y + band.height;
    }
    expect(fundo).toBeLessThanOrEqual(300);
  });

  it('quem cai não encosta em quem cai ao lado, e ninguém sai da tela', () => {
    for (const width of [900, 1020, 1360]) {
      const { bands, now } = shapeRiver(cheio, width, 300);
      bands.forEach((band, index) => {
        expect(band.exit).toBeLessThanOrEqual(width);
        expect(band.exit - band.trunk).toBeGreaterThan(index === 0 ? now : bands[index - 1]!.exit);
      });
    }
  });

  it('o que já saiu começa a cair no primeiro dia depois do pico', () => {
    const shape = shapeRiver(cheio, 1360, 300);
    expect(shape.gone?.from).toBeCloseTo(shape.steps[2]!.x);
    expect(shapeRiver({ ...cheio, past: null }, 1360, 300).gone).toBeNull();
  });

  it('a falta começa no dia da conta que não tem dinheiro', () => {
    const { free, bands, top } = shapeRiver(curto, 1360, 300);
    expect(free.short).toBe(true);
    expect(free.height).toBeGreaterThan(0);
    // A parte da conta que o saldo cobre tem a espessura do saldo.
    expect(bands[0]!.y).toBeCloseTo(top);
    expect(bands[0]!.height).toBeLessThan(free.height);
    expect(free.x).toBeGreaterThan(shapeRiver(curto, 1360, 300).now);
  });

  it('aguenta o primeiro dia, o último, o saldo zerado e o negativo', () => {
    const casos: River[] = [
      { ...cheio, today: '2026-12-01', past: [{ date: '2026-12-01', cents: 591_240 }] },
      { ...cheio, today: '2026-12-31' },
      { ...curto, balanceCents: 0, freeCents: -145_000, past: [] },
      {
        ...curto,
        balanceCents: -5_000,
        freeCents: -150_000,
        past: [{ date: HOJE, cents: -5_000 }],
      },
      { ...curto, balanceCents: 0, freeCents: 0, streams: [], past: null },
    ];
    for (const river of casos) {
      const shape = shapeRiver(river, 1360, 300);
      const numeros = [
        shape.now,
        shape.free.x,
        shape.free.height,
        ...shape.bands.flatMap((band) => [band.y, band.height, band.exit]),
        ...shape.steps.flatMap((step) => [step.x, step.y]),
      ];
      expect(numeros.every((n) => Number.isFinite(n) && n >= 0 && n <= 1361)).toBe(true);
    }
  });
});

describe('bankRiver', () => {
  it('cabe na margem, sem sobrepor, e quem sai primeiro fica do lado de fora', () => {
    const { free, parts } = bankRiver(buildRiver(livre, cartoes, null, HOJE), 74);
    expect(parts.map(({ part }) => part)).toEqual(['cards', 'savings', 'bills']);
    let fim = free!.x + free!.width;
    for (const { x, width } of parts) {
      expect(x).toBeGreaterThan(fim);
      expect(width).toBeGreaterThanOrEqual(3);
      fim = x + width;
    }
    expect(fim).toBeLessThanOrEqual(74);
  });

  it('faltando dinheiro não há livre na margem, só o que o saldo cobre', () => {
    const { free, parts } = bankRiver(curto, 74);
    expect(free).toBeNull();
    expect(parts).toHaveLength(1);
    expect(bankRiver({ ...curto, balanceCents: 0, freeCents: -145_000 }, 74).parts).toEqual([]);
  });
});

describe('blindRiver', () => {
  it('dois meses com valores diferentes ficam iguais', () => {
    const river = buildRiver(livre, cartoes, null, HOJE);
    const outro: River = {
      ...river,
      freeCents: 9_000_000,
      balanceCents: 9_290_788,
      streams: river.streams.map((stream) => ({ ...stream, cents: stream.cents * 3 })),
    };
    expect(blindRiver(outro)).toEqual(blindRiver(river));
  });

  it('continua somando o saldo, e ainda diz que falta', () => {
    const { freeCents, balanceCents, streams } = blindRiver(curto);
    expect(freeCents).toBeLessThan(0);
    expect(streams.reduce((t, s) => t + s.cents, freeCents)).toBe(balanceCents);
  });
});
