'use client';

import Link from 'next/link';
import { Money } from '@/components/ui/money';
import type { State } from '@/components/ui/state';
import { StateIcon } from '@/components/ui/state-mark';
import { formatLongDay, formatNearDay, formatShortDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FILL } from './panel';
import { dayScale, shapeRiver, type Part, type River } from './river';
import { useWidth } from './use-river-size';

const HEIGHT = 300;
/** Do rio até os quadros: onde cada parte se abre. */
const FALL = 76;
const GUTTER = 14;

export interface Column {
  key: Part | 'gone';
  /** Quanto da largura, em relação às outras. */
  share: number;
  node: React.ReactNode;
}

export interface DayMark {
  date: string;
  state: State;
}

/**
 * O mês no computador.
 *
 * O rio corre da esquerda para a direita, os dias em cima. O que cai abre no
 * quadro que está embaixo, e por isso as colunas têm largura conhecida aqui: é
 * dela que sai a forma de cada queda.
 */
export function RiverMap({
  river,
  drawn,
  marks,
  columns,
  aside,
  accountsHref,
  salary,
  pastNotice,
}: {
  river: River;
  /** O mesmo rio, sem medida quando os valores estão ocultos. */
  drawn: River;
  marks: DayMark[];
  columns: Column[];
  /** O que não é parte do rio. Fica embaixo dos quadros da direita. */
  aside?: React.ReactNode;
  accountsHref: string;
  /** A maior entrada do período até hoje. */
  salary?: { name: string; date: string; cents: number };
  /** O que dizer no lugar do passado enquanto ele não chegou. */
  pastNotice?: React.ReactNode;
}) {
  const [measure, width] = useWidth();
  const shape = shapeRiver(drawn, width, HEIGHT);
  const { at } = dayScale(drawn, width);

  // "Já foi" e "Falta pagar" têm coluna própria. O resto divide a da direita com
  // o que não conta, para a lista ficar logo embaixo e não no pé da página.
  const left = columns.filter(({ key }) => key === 'gone' || key === 'bills');
  const right = columns.filter(({ key }) => key !== 'gone' && key !== 'bills');
  const rightShare = right.reduce((sum, { share }) => sum + share, 0) || (aside ? 1 : 0);
  const outer = split(0, width, [...left.map(({ share }) => share), rightShare].filter(Boolean));
  const inner = outer[left.length]
    ? split(
        outer[left.length]!.x,
        outer[left.length]!.width,
        right.map(({ share }) => share),
      )
    : [];
  const place = new Map<Column['key'], { x: number; width: number }>();
  left.forEach(({ key }, index) => place.set(key, outer[index]!));
  right.forEach(({ key }, index) => place.set(key, inner[index]!));

  const short = shape.free.short;
  const room = width - shape.free.x;
  const inside = shape.free.height >= 62 && room >= 420;
  const size = Math.min(shape.free.height * 0.72, room * 0.115, 84);
  const until = formatLongDay(river.to);

  const amount = <Money plain cents={river.freeCents} />;
  const meaning = short ? `é o que falta até ${until}` : `livres até ${until}`;

  const before = salary && [...shape.steps].reverse().find((step) => step.x < at(salary.date) - 1);

  return (
    <div ref={measure} className="relative">
      {!inside && width > 0 && (
        <h1 className={cn('mb-3 flex items-baseline gap-4', short ? 'text-danger' : 'text-income')}>
          <span className="type-free">{amount}</span>
          <span className="text-xl">{meaning}</span>
        </h1>
      )}
      {width > 0 && (
        <>
          <Days marks={marks} at={at} now={shape.now} width={width} river={river} />
          <div className="relative" style={{ height: HEIGHT + FALL }}>
            <svg
              aria-hidden
              width={width}
              height={HEIGHT + FALL}
              className="absolute inset-0 overflow-visible"
            >
              <Drawing shape={shape} place={place} />
            </svg>

            {inside && (
              <h1
                className={cn(
                  'absolute flex items-center gap-4 px-5',
                  short ? 'text-danger' : 'ground ground-free',
                )}
                style={{ left: shape.free.x, top: 0, height: shape.free.height, width: room }}
              >
                <span className="type-free" style={{ fontSize: size }}>
                  {amount}
                </span>
                <span className="max-w-40 text-lg leading-tight font-normal">{meaning}</span>
              </h1>
            )}

            {pastNotice ? (
              <div className="absolute top-2 left-0" style={{ maxWidth: shape.now - 24 }}>
                {pastNotice}
              </div>
            ) : null}
            <p
              className="absolute text-right text-sm leading-snug"
              style={{ right: width - shape.now + 14, top: shape.top + 10 }}
            >
              <Link
                href={accountsHref}
                className="inline-block min-h-target underline-offset-4 hover:underline"
              >
                <Money
                  plain
                  cents={river.balanceCents}
                  className="text-foreground block text-xl font-semibold"
                />
                nas contas hoje
              </Link>
            </p>
            {salary && before && at(salary.date) >= 150 && HEIGHT - before.y >= 60 && (
              <p
                className="text-muted-foreground absolute left-0 text-sm leading-snug"
                style={{ top: before.y + 10, maxWidth: at(salary.date) - 8 }}
              >
                <Money
                  plain
                  signed="INCOME"
                  cents={salary.cents}
                  className="block text-xl font-semibold"
                />
                {salary.name}, {formatShortDate(salary.date)}
              </p>
            )}
          </div>

          <div className="flex items-start" style={{ gap: GUTTER }}>
            {left.map(({ key, node }) => (
              // A queda do que já saiu entra pelo alto do quadro, que fica aberto.
              <div
                key={key}
                className={cn('shrink-0', key === 'gone' && shape.gone && '*:border-t-0')}
                style={{ width: place.get(key)!.width }}
              >
                {node}
              </div>
            ))}
            {rightShare > 0 && (
              <div className="shrink-0" style={{ width: outer[left.length]!.width }}>
                {right.length > 0 && (
                  <div className="flex" style={{ gap: GUTTER }}>
                    {right.map(({ key, node }) => (
                      <div
                        key={key}
                        className="grid shrink-0 grid-cols-1"
                        style={{ width: place.get(key)!.width }}
                      >
                        {node}
                      </div>
                    ))}
                  </div>
                )}
                {aside && <div className="px-1 pt-5">{aside}</div>}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** Reparte a largura, já descontado o vão. */
function split(x: number, width: number, shares: number[]) {
  const total = shares.reduce((sum, share) => sum + share, 0);
  const useful = width - GUTTER * (shares.length - 1);
  let cursor = x;
  return shares.map((share) => {
    const column = { x: cursor, width: (useful * share) / total };
    cursor += column.width + GUTTER;
    return column;
  });
}

function Drawing({
  shape,
  place,
}: {
  shape: ReturnType<typeof shapeRiver>;
  place: Map<Column['key'], { x: number; width: number }>;
}) {
  const { now, free, bands, steps, top, gone, height, width } = shape;
  const floor = height + FALL;
  const goneAt = place.get('gone');

  return (
    <>
      {steps.length > 0 && (
        <path
          className="fill-river"
          d={`M0 ${top}V${steps[0]!.y}${steps
            .slice(1)
            .map((step) => `H${step.x}V${step.y}`)
            .join('')}H${now}V${top}z`}
        />
      )}

      {/* O que já saiu não tem corpo: só o contorno do lugar que ocupava. */}
      {gone && goneAt && (
        <path
          className="stroke-input fill-none stroke-2"
          d={`M${goneAt.x + 1} ${floor}L${gone.from} ${height}${steps
            .filter((step) => step.x >= gone.from && step.x < now - 1)
            .map((step, index) => `${index ? `H${step.x}` : ''}V${step.y + 4}`)
            .join('')}H${now - 4}V${height}L${goneAt.x + goneAt.width - 1} ${floor}`}
        />
      )}

      {free.short ? (
        <rect
          className="stroke-danger fill-none stroke-2"
          strokeDasharray="7 5"
          x={free.x + 1}
          y={1}
          width={Math.max(width - free.x - 2, 0)}
          height={Math.max(free.height - 1, 0)}
        />
      ) : (
        <rect className="fill-free" x={now} y={0} width={width - now} height={free.height} />
      )}

      {(['bills', 'savings', 'cards'] as const).map((part) => {
        const panel = place.get(part);
        const own = bands.filter((band) => band.part === part && band.height > 0);
        if (!panel) return null;
        const total = own.reduce((sum, band) => sum + band.trunk, 0);
        let x = panel.x;
        return own.map((band) => {
          const share = (panel.width * band.trunk) / total;
          // Um fiapo entre hoje e a queda não informa nada: ela começa em hoje.
          const edge = band.exit - band.trunk - now < 12 ? now : band.exit - band.trunk;
          const path = (
            <path
              key={`${part}-${band.date}`}
              className={FILL[part]}
              d={`M${now} ${band.y}H${band.exit}V${height}L${x + share} ${floor + 1}H${x}L${edge} ${height}V${band.y + band.height}H${now}z`}
            />
          );
          x += share;
          return path;
        });
      })}

      <path className="stroke-foreground stroke-2" d={`M${now} -28V${height}`} />
    </>
  );
}

/** Os dias em que algo aconteceu ou vai acontecer. Com pouco lugar, some o menos urgente. */
function Days({
  marks,
  at,
  now,
  width,
  river,
}: {
  marks: DayMark[];
  at: (date: string) => number;
  now: number;
  width: number;
  river: River;
}) {
  const urgency: Partial<Record<State, number>> = { overdue: 0, planned: 1, estimated: 2 };
  const placed: Array<DayMark & { x: number; label: string; room: number }> = [];
  for (const mark of [...marks].sort((a, b) => (urgency[a.state] ?? 3) - (urgency[b.state] ?? 3))) {
    const later = mark.date > river.to;
    const x = later ? width - 18 : at(mark.date);
    const room = later ? 26 : 14;
    if (Math.abs(x - now) < 38 + room || x < 8) continue;
    if (placed.some((other) => Math.abs(other.x - x) < other.room + room)) continue;
    placed.push({
      ...mark,
      x,
      room,
      label: later ? formatNearDay(mark.date, 'short') : String(Number(mark.date.slice(8))),
    });
  }

  return (
    // Os quadros dizem as mesmas datas em texto; isto é a régua para o olho.
    <div aria-hidden className="relative h-14">
      <span
        className="bg-primary text-primary-foreground absolute top-3.5 z-1 -translate-x-1/2 rounded-control px-2.5 py-0.5 text-sm font-bold whitespace-nowrap"
        style={{ left: now }}
      >
        hoje, {Number(river.today.slice(8))}
      </span>
      {placed.map(({ date, state, x, label }) => (
        <span
          key={`${date}-${state}`}
          className={cn(
            'absolute top-0 grid -translate-x-1/2 justify-items-center gap-0.5 text-sm whitespace-nowrap',
            state === 'overdue' ? 'text-warning' : 'text-muted-foreground',
          )}
          style={{ left: x }}
        >
          {label}
          <StateIcon state={state} />
        </span>
      ))}
    </div>
  );
}
