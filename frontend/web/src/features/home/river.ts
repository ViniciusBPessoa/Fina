import type { BalanceHistory, CreditCard, FreeEntry, FreeUntilMonthEnd } from '@fina/contracts';
import { partsOf } from '@fina/utils';

/**
 * O rio do mês (DESIGN.md): de que ele é feito e que forma ele tem.
 *
 * A espessura é dinheiro e o comprimento é tempo. Até hoje ele é o saldo de cada
 * dia; de hoje em diante ele se divide, e cada parte se desprende no dia em que
 * sai da conta. O que chega ao fim é o livre.
 *
 * Nada aqui decide valor: o livre e as parcelas vêm prontos da API (§4.7), e este
 * arquivo só os coloca no lugar. É função pura para poder ser conferida sem tela.
 */

export type Part = 'bills' | 'savings' | 'cards';

/** Um tanto de dinheiro que sai num dia. */
export interface Stream {
  part: Part;
  date: string;
  cents: number;
}

export interface River {
  from: string;
  to: string;
  today: string;
  freeCents: number;
  balanceCents: number;
  /** Do que sai primeiro para o que sai por último. */
  streams: Stream[];
  /** O saldo de cada dia em que ele mudou. `null` enquanto não se sabe. */
  past: Array<{ date: string; cents: number }> | null;
}

function daysBetween(a: string, b: string): number {
  const utc = (date: string) => {
    const { year, month, day } = partsOf(date);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

/** A soma das contas do dia a dia, dia a dia. */
export function sumHistories(histories: readonly BalanceHistory[]): River['past'] {
  const dates = [...new Set(histories.flatMap((h) => h.points.map((p) => p.date)))].sort();
  return dates.map((date) => ({
    date,
    cents: histories.reduce((total, { points }) => {
      const last = points.findLast((point) => point.date <= date);
      return total + (last?.balanceCents ?? 0);
    }, 0),
  }));
}

export function buildRiver(
  free: FreeUntilMonthEnd,
  cards: readonly CreditCard[] | undefined,
  past: River['past'],
  today: string,
): River {
  const { period, details, components } = free;
  // O que venceu ainda não saiu: na conta, ele sai de hoje em diante.
  const notBefore = (date: string) => (date < today ? today : date);

  const raw: Stream[] = [
    ...details.outflows.map((entry: FreeEntry) => ({
      part: 'bills' as const,
      date: notBefore(entry.date),
      cents: entry.amountCents ?? 0,
    })),
    ...details.cards.map((card) => ({
      part: 'cards' as const,
      date: notBefore(
        cards?.find((c) => c.accountId === card.accountId)?.currentInvoice?.dueDate ?? period.to,
      ),
      cents: card.debtCents,
    })),
    { part: 'savings', date: notBefore(period.to), cents: components.savingsRemainingCents },
  ];

  const byDay = new Map<string, Stream>();
  for (const stream of raw) {
    if (stream.cents <= 0) continue;
    const key = `${stream.date} ${stream.part}`;
    const same = byDay.get(key);
    byDay.set(key, same ? { ...same, cents: same.cents + stream.cents } : stream);
  }

  return {
    from: period.from,
    to: period.to,
    today,
    freeCents: free.freeCents,
    balanceCents: components.balanceCents,
    streams: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
    past,
  };
}

/**
 * O mesmo rio sem medida nenhuma, para "Ocultar valores": a espessura conta o
 * valor tanto quanto o número, e uma tarja só no número não esconderia nada.
 */
export function blindRiver(river: River): River {
  const parts = [...new Set(river.streams.map((stream) => stream.part))];
  const streams = parts.map((part) => ({
    ...river.streams.findLast((stream) => stream.part === part)!,
    cents: 2,
  }));
  streams.sort((a, b) => a.date.localeCompare(b.date));
  const short = river.freeCents < 0;
  const freeCents = short ? -1 : 2;
  const balanceCents = streams.length * 2 + freeCents;
  return {
    ...river,
    freeCents,
    balanceCents,
    streams,
    past: river.past && [{ date: river.from, cents: balanceCents }],
  };
}

// ------------------------------------------------------------------ a forma

/** O vão entre duas partes, em px. */
const GAP = 3;
/** Nenhuma parte some: 200,00 ao lado de 15.000,00 ainda é uma linha. */
const THIN = 3;
/** A largura mínima do que cai. */
const TRUNK = 8;

export interface Band extends Stream {
  /** Topo e altura dentro do rio. Altura zero: não há dinheiro para ela. */
  y: number;
  height: number;
  /** Onde ela dobra para baixo, e com que largura. */
  exit: number;
  trunk: number;
}

export interface RiverShape {
  width: number;
  height: number;
  /** Onde está hoje. */
  now: number;
  /** O livre, ou o que falta. `x` é onde começa: hoje, ou o dia em que falta. */
  free: { x: number; y: number; height: number; short: boolean };
  bands: Band[];
  /** Os degraus do saldo até hoje: a borda de baixo do rio. */
  steps: Array<{ x: number; y: number }>;
  /** O topo do rio até hoje. Desce quando falta dinheiro, porque a falta fica em cima. */
  top: number;
  /** Onde o que já saiu começa a cair. `null` se nada saiu, ou se não se sabe. */
  gone: { from: number } | null;
}

/** Onde cada dia fica, de 0 a `width`. */
export function dayScale(river: Pick<River, 'from' | 'to' | 'today' | 'streams'>, width: number) {
  const total = daysBetween(river.from, river.to) + 1;
  const day = (date: string) => daysBetween(river.from, date) + 1;
  // A fatura que vence no mês que vem fica depois do último dia, sem esticar o
  // eixo até lá: dali em diante só se sabe que é "depois".
  const tail = river.streams.some((stream) => stream.date > river.to) ? 2 : 0;
  const nowDay = Math.min(Math.max(day(river.today), 1), total);
  // Nos primeiros e nos últimos dias, um dos lados ficaria sem lugar para o que
  // tem a dizer. A escala continua reta dentro de cada lado.
  const now = Math.min(Math.max(nowDay / (total + tail), 0.17), 0.56) * width;

  const at = (date: string): number => {
    if (date > river.to) return width;
    const d = Math.max(day(date), 1);
    if (d <= nowDay) return (d / nowDay) * now;
    const left = total + tail - nowDay;
    return now + ((d - nowDay) / left) * (width - now);
  };
  return { now, at };
}

export function shapeRiver(river: River, width: number, height: number): RiverShape {
  const { now, at } = dayScale(river, width);
  const short = Math.max(-river.freeCents, 0);
  const past = river.past ?? [];
  const most = Math.max(river.balanceCents, 0, ...past.map((point) => point.cents));
  const scale = most + short > 0 ? height / (most + short) : 0;
  const thick = (cents: number) => (cents > 0 ? Math.max(cents * scale - GAP, THIN) : 0);

  // De cima para baixo: o livre, depois quem sai por último. Assim quem cai
  // nunca atravessa quem fica.
  let y = 0;
  const top = short * scale;
  const free = {
    x: now,
    y: 0,
    height: short > 0 ? Math.max(top - GAP, 0) : thick(river.freeCents),
    short: short > 0,
  };
  y = short > 0 ? top : river.freeCents * scale;

  // O que falta é de quem sai por último: até lá o dinheiro ainda deu.
  let missing = short;
  const stacked: Band[] = [];
  for (const stream of [...river.streams].reverse()) {
    const unpaid = Math.min(missing, stream.cents);
    missing -= unpaid;
    const paid = stream.cents - unpaid;
    if (short > 0 && unpaid > 0) free.x = at(stream.date);
    const h = thick(paid);
    stacked.push({ ...stream, y, height: h, exit: at(stream.date), trunk: Math.max(h, TRUNK) });
    y += paid * scale;
  }

  const bands = spread(stacked.reverse(), now, width);

  const steps = [...past]
    .filter((point) => point.date <= river.today)
    .map((point, index) => ({
      x: index === 0 ? 0 : at(point.date),
      y: top + Math.max(point.cents, 0) * scale,
    }));

  const floor = top + most * scale;
  const peak = steps.findLastIndex((step) => step.y >= floor - 0.5);
  const drop = peak >= 0 ? steps[peak + 1] : undefined;

  return {
    width,
    height,
    now,
    free,
    bands,
    steps,
    top,
    gone: drop && drop.x < now - 1 ? { from: drop.x } : null,
  };
}

/** Afasta quem cai no mesmo dia, ou em dias vizinhos, para um não cobrir o outro. */
function spread(bands: Band[], now: number, width: number): Band[] {
  const placed = bands.map((band) => ({ ...band }));
  let edge = now + 6;
  for (const band of placed) {
    band.exit = Math.min(Math.max(band.exit, edge + band.trunk), width);
    edge = band.exit + 4;
  }
  let limit = width;
  for (const band of [...placed].reverse()) {
    band.exit = Math.min(band.exit, limit);
    limit = band.exit - band.trunk - 4;
  }
  return placed;
}

/** O rio de lado, no celular: quanto da margem é de cada parte, da esquerda para a direita. */
export interface Bank {
  free: { x: number; width: number } | null;
  parts: Array<{ part: Part; x: number; width: number }>;
}

export function bankRiver(river: River, width: number): Bank {
  // Quem sai por último fica mais perto do livre, que vai até o fim.
  const order = [...new Set([...river.streams].reverse().map((stream) => stream.part))];
  let missing = Math.max(-river.freeCents, 0);
  const paid = new Map<Part, number>();
  for (const stream of [...river.streams].reverse()) {
    const unpaid = Math.min(missing, stream.cents);
    missing -= unpaid;
    paid.set(stream.part, (paid.get(stream.part) ?? 0) + stream.cents - unpaid);
  }

  const free = Math.max(river.freeCents, 0);
  const flowing = order.filter((part) => paid.get(part)! > 0);
  const total = free + flowing.reduce((sum, part) => sum + paid.get(part)!, 0);
  if (total === 0) return { free: null, parts: [] };

  const pieces = flowing.length + (free > 0 ? 1 : 0);
  const scale = (width - (THIN + GAP) * pieces) / total;
  let x = 0;
  const place = (cents: number) => {
    const piece = { x, width: cents * scale + THIN };
    x += piece.width + GAP;
    return piece;
  };
  return {
    free: free > 0 ? place(free) : null,
    parts: flowing.map((part) => ({ part, ...place(paid.get(part)!) })),
  };
}
