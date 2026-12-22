'use client';

/**
 * O planejamento mês a mês (UC-078), em duas formas da mesma coisa.
 *
 * No computador é uma grade: itens nas linhas, meses nas colunas, e a conta de
 * cada mês no pé, terminando no saldo e na faixa entre o pior e o melhor caso.
 *
 * No celular a grade espremida não serve para nada. Ali é UM mês por vez, com a
 * conta escrita em frase e os previstos em ordem do que pede resposta: o que
 * atrasou, o que ainda vem, o que não vai acontecer, o que já foi.
 *
 * Tocar num valor abre o que dá para fazer com ele logo abaixo, nas duas formas.
 */

import { Fragment, useMemo, useState } from 'react';
import type { ForecastComparison, Occurrence, PlannedItem } from '@fina/contracts';
import { Money, PlannedMoney } from '@/components/ui/money';
import { Segmented } from '@/components/ui/segmented';
import { currentMonth, formatMarginDate, formatMonthLong } from '@/lib/format';
import { cn } from '@/lib/utils';
import { OccurrencePanel } from './occurrence-panel';
import { occurrenceCents, occurrenceState, type OccurrenceState } from './occurrence-state';

interface PlannedGridProps {
  wsId: string;
  items: PlannedItem[];
  occurrences: Occurrence[];
  months: string[];
  /** Os três cenários para os mesmos meses. Ausente em meses que já passaram. */
  forecast?: ForecastComparison;
  canEdit: boolean;
}

interface MonthTotals {
  income: number;
  expense: number;
}

/** "dezembro", e o ano só no que não é deste. */
function monthTitle(month: string): string {
  const [name, , year] = formatMonthLong(month).split(' ');
  return year === currentMonth().slice(0, 4) ? name! : `${name} ${year}`;
}

const cellKey = (itemId: string, month: string) => `${itemId}:${month}`;

export function PlannedGrid({
  wsId,
  items,
  occurrences,
  months,
  forecast,
  canEdit,
}: PlannedGridProps) {
  /** `itemId:YYYY-MM` da célula aberta. */
  const [open, setOpen] = useState<string | null>(null);

  const cells = useMemo(() => {
    const map = new Map<string, Occurrence[]>();
    for (const occurrence of occurrences) {
      const key = cellKey(occurrence.plannedItemId, occurrence.date.slice(0, 7));
      map.set(key, [...(map.get(key) ?? []), occurrence]);
    }
    return map;
  }, [occurrences]);

  const totals = useMemo(() => {
    const map = new Map<string, MonthTotals>(
      months.map((month) => [month, { income: 0, expense: 0 }]),
    );
    for (const occurrence of occurrences) {
      const bucket = map.get(occurrence.date.slice(0, 7));
      if (!bucket || occurrence.status === 'SKIPPED') continue;
      bucket[occurrence.type === 'INCOME' ? 'income' : 'expense'] += occurrenceCents(occurrence);
    }
    return map;
  }, [occurrences, months]);

  const toggle = (key: string) => setOpen((current) => (current === key ? null : key));

  /** Respondido, o painel some e o foco volta para o valor que o abriu. */
  const done = (key: string) => {
    setOpen(null);
    requestAnimationFrame(() => {
      for (const el of document.querySelectorAll<HTMLElement>(`[data-cell="${key}"]`)) {
        if (el.offsetParent !== null) el.focus();
      }
    });
  };

  const shared = { wsId, items, cells, totals, months, forecast, canEdit, open, toggle, done };

  return (
    <>
      <div className="hidden lg:block">
        <WideGrid {...shared} />
      </div>
      <div className="lg:hidden">
        <MonthList {...shared} />
      </div>
    </>
  );
}

interface ViewProps {
  wsId: string;
  items: PlannedItem[];
  cells: Map<string, Occurrence[]>;
  totals: Map<string, MonthTotals>;
  months: string[];
  forecast?: ForecastComparison;
  canEdit: boolean;
  open: string | null;
  toggle: (key: string) => void;
  done: (key: string) => void;
}

// ------------------------------------------------------------- computador

function WideGrid({
  wsId,
  items,
  cells,
  totals,
  months,
  forecast,
  canEdit,
  open,
  toggle,
  done,
}: ViewProps) {
  const now = currentMonth();
  const tint = (month: string) => month === now && 'bg-accent';

  const footer = (
    label: string,
    value: (t: MonthTotals) => React.ReactNode,
    className?: string,
  ) => (
    <tr className={className}>
      <th scope="row" className="py-1.5 text-left font-[inherit]">
        {label}
      </th>
      {months.map((month) => (
        <td key={month} className={cn('py-1.5 pr-3 text-right', tint(month))}>
          {value(totals.get(month) ?? { income: 0, expense: 0 })}
        </td>
      ))}
    </tr>
  );

  return (
    <table className="w-full table-fixed border-collapse">
      <thead>
        <tr className="border-foreground border-b-2">
          <th className="w-[15rem]">
            <span className="sr-only">Previsto</span>
          </th>
          {months.map((month) => (
            <th
              key={month}
              scope="col"
              className={cn('pt-1 pr-3 pb-2 text-right font-[650]', tint(month))}
            >
              {monthTitle(month)}
            </th>
          ))}
        </tr>
      </thead>

      <tbody>
        {items.map((item) => {
          const opened = months.find((month) => open === cellKey(item.id, month));
          return (
            <Fragment key={item.id}>
              <tr>
                <th
                  scope="row"
                  className="py-2.5 pr-4 text-left align-top leading-tight font-normal"
                >
                  {item.name}
                  <ItemNote item={item} />
                </th>
                {months.map((month) => (
                  <td key={month} className={cn('align-top', tint(month))}>
                    <Cell
                      item={item}
                      month={month}
                      occurrences={cells.get(cellKey(item.id, month)) ?? []}
                      open={opened === month}
                      onToggle={() => toggle(cellKey(item.id, month))}
                    />
                  </td>
                ))}
              </tr>
              {opened && (
                <tr>
                  <td colSpan={months.length + 1} className="pl-6">
                    <OccurrencePanel
                      wsId={wsId}
                      item={item}
                      occurrences={cells.get(cellKey(item.id, opened)) ?? []}
                      canEdit={canEdit}
                      onDone={() => done(cellKey(item.id, opened))}
                    />
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>

      <tfoot>
        {footer(
          'Entra',
          (t) => (
            <Money plain cents={t.income} signed="INCOME" />
          ),
          'border-foreground border-t-2',
        )}
        {footer('Sai', (t) => (
          <Money plain cents={t.expense} signed="EXPENSE" />
        ))}
        {footer(
          'Sobra no mês',
          (t) => (
            <Money plain cents={t.income - t.expense} />
          ),
          'font-bold',
        )}
        {forecast && (
          <tr>
            <th scope="row" className="pt-3 pr-4 text-left align-top leading-tight font-normal">
              Saldo no fim do mês
              <span className="text-muted-foreground mt-1 block text-sm">
                entre o pior e o melhor caso. O traço é o esperado, com o cartão e o que vai para a
                poupança
              </span>
            </th>
            <Bands forecast={forecast} months={months} tint={tint} />
          </tr>
        )}
      </tfoot>
    </table>
  );
}

/** Só a primeira palavra que a grade não diz sozinha. */
function ItemNote({ item }: { item: PlannedItem }) {
  const note = [
    item.type === 'INCOME' && 'entra',
    item.amountMode === 'VARIABLE' && 'varia',
    item.amountMode === 'RANGE' && 'entre um mínimo e um máximo',
    item.autoConfirm && 'confirma sozinho',
  ].filter(Boolean);
  if (note.length === 0) return null;
  return <span className="text-muted-foreground block text-sm">{note.join(', ')}</span>;
}

function Cell({
  item,
  month,
  occurrences,
  open,
  onToggle,
}: {
  item: PlannedItem;
  month: string;
  occurrences: Occurrence[];
  open: boolean;
  onToggle: () => void;
}) {
  if (occurrences.length === 0) {
    return <span className="text-muted-foreground block py-2.5 pr-3 text-right">–</span>;
  }

  const total = occurrences.reduce(
    (sum, o) => sum + (o.status === 'SKIPPED' && occurrences.length > 1 ? 0 : occurrenceCents(o)),
    0,
  );
  const { state, label, className } = cellState(occurrences);
  const single = occurrences.length === 1 ? occurrences[0]! : null;

  const note =
    occurrences.length > 1
      ? `${occurrences.length} vezes`
      : state === 'postponed'
        ? `para ${formatMarginDate(single!.date).split(', ').at(-1)}`
        : state === 'overdue'
          ? 'atrasado'
          : single?.adjusted && state !== 'confirmed'
            ? 'ajustado'
            : null;

  return (
    <button
      type="button"
      data-cell={cellKey(item.id, month)}
      aria-expanded={open}
      aria-label={`${item.name}, ${formatMonthLong(month)}, ${label}`}
      onClick={onToggle}
      className="group min-h-[46px] w-full py-2 pr-3 text-right leading-tight"
    >
      <span
        className={cn(
          className,
          state !== 'overdue' &&
            state !== 'skipped' &&
            'decoration-1 underline-offset-4 group-hover:underline',
          open && 'underline decoration-2',
        )}
      >
        {state === 'estimated' && '≈ '}
        <PlannedMoney
          plain
          cents={total}
          signed={item.type === 'INCOME' && state !== 'skipped' ? 'INCOME' : undefined}
        />
      </span>
      {note && <span className="text-muted-foreground block text-sm">{note}</span>}
    </button>
  );
}

/** Várias ocorrências num mês: vale a que mais pede atenção. */
function cellState(occurrences: Occurrence[]) {
  const states = occurrences.map(occurrenceState);
  const priority: OccurrenceState[] = [
    'overdue',
    'unestimated',
    'estimated',
    'postponed',
    'planned',
    'confirmed',
    'skipped',
  ];
  return states.sort((a, b) => priority.indexOf(a.state) - priority.indexOf(b.state))[0]!;
}

const BAND_HEIGHT = 140;

/**
 * A faixa entre os cenários, uma por mês, na mesma escala. O zero só aparece
 * quando algum mês passa por ele: é a única linha que quer dizer alguma coisa.
 */
function Bands({
  forecast,
  months,
  tint,
}: {
  forecast: ForecastComparison;
  months: string[];
  tint: (month: string) => string | false;
}) {
  const of = (scenario: 'conservative' | 'expected' | 'optimistic', month: string) =>
    forecast[scenario].months.find((m) => m.month === month)?.closingBalanceCents ?? 0;

  const all = months.flatMap((month) => [of('conservative', month), of('optimistic', month)]);
  const low = Math.min(0, ...all);
  const span = Math.max(1, Math.max(0, ...all) - low);
  const y = (cents: number) => Math.round(((cents - low) / span) * BAND_HEIGHT);

  return months.map((month) => {
    const [worst, middle, best] = [
      of('conservative', month),
      of('expected', month),
      of('optimistic', month),
    ];
    return (
      <td key={month} className={cn('pr-3 pt-5 pb-3 align-bottom', tint(month))}>
        <div className="relative" style={{ height: BAND_HEIGHT }}>
          {low < 0 && (
            <span
              aria-hidden
              className="bg-muted-foreground absolute right-0 left-0 h-px"
              style={{ bottom: y(0) }}
            />
          )}
          <span
            aria-hidden
            className="bg-forecast-band absolute right-[7px] w-[9px]"
            style={{ bottom: y(worst), height: Math.max(3, y(best) - y(worst)) }}
          />
          <span
            aria-hidden
            className="bg-forecast-line absolute right-0 h-[3px] w-[23px]"
            style={{ bottom: y(middle) - 1 }}
          />
          <span
            className="text-muted-foreground absolute right-[31px] text-sm leading-none"
            style={{ bottom: y(middle) - 7 }}
          >
            <RoundMoney cents={middle} />
          </span>
          <span className="sr-only">
            Pior caso <Money cents={worst} />, melhor caso <Money cents={best} />.
          </span>
        </div>
      </td>
    );
  });
}

/** Sem centavos: numa previsão eles seriam uma precisão que não existe. */
function RoundMoney({ cents }: { cents: number }) {
  return (
    <span data-money className="whitespace-nowrap">
      {(Math.round(cents / 100) || 0).toLocaleString('pt-BR').replace('-', '−')}
    </span>
  );
}

// ---------------------------------------------------------------- celular

const GROUPS: ReadonlyArray<{ title: string; states: readonly OccurrenceState[] }> = [
  { title: 'Atrasado', states: ['overdue'] },
  { title: 'Ainda vem', states: ['planned', 'postponed', 'estimated', 'unestimated'] },
  { title: 'Não vai acontecer', states: ['skipped'] },
  { title: 'Já foi', states: ['confirmed'] },
];

function MonthList({
  wsId,
  items,
  cells,
  totals,
  months,
  forecast,
  canEdit,
  open,
  toggle,
  done,
}: ViewProps) {
  const [picked, setPicked] = useState<string | null>(null);
  // O mês escolhido pode sair da janela quando se anda seis meses.
  const month =
    picked && months.includes(picked)
      ? picked
      : months.includes(currentMonth())
        ? currentMonth()
        : months[0]!;

  const total = totals.get(month) ?? { income: 0, expense: 0 };
  const left = total.income - total.expense;
  const scenario = (key: 'conservative' | 'expected' | 'optimistic') =>
    forecast?.[key].months.find((m) => m.month === month)?.closingBalanceCents;
  const [worst, middle, best] = [
    scenario('conservative'),
    scenario('expected'),
    scenario('optimistic'),
  ];

  const rows = items.flatMap((item) =>
    (cells.get(cellKey(item.id, month)) ?? []).map((occurrence) => ({
      item,
      occurrence,
      key: `${item.id}:${occurrence.occurrenceDate}`,
      ...occurrenceState(occurrence),
    })),
  );
  rows.sort((a, b) => a.occurrence.date.localeCompare(b.occurrence.date));

  return (
    <div>
      <Segmented
        label="Mês"
        className="flex w-full justify-between"
        options={months.map((m) => ({
          value: m,
          label: formatMonthLong(m).slice(0, 3),
          title: formatMonthLong(m),
        }))}
        value={month}
        onChange={setPicked}
      />

      <h2 className="font-title mt-6 text-[1.4rem] leading-tight tracking-tight">
        Em {monthTitle(month)} entram <Money plain cents={total.income} className="proportional" />,
        saem <Money plain cents={total.expense} className="proportional" /> e{' '}
        {left < 0 ? 'faltam' : 'sobram'}{' '}
        <Money plain cents={Math.abs(left)} className="proportional" />.
      </h2>
      {middle !== undefined && worst !== undefined && best !== undefined && (
        <p className="text-muted-foreground mt-2">
          O mês termina com <Money plain cents={middle} /> nas contas
          {worst === best ? (
            '.'
          ) : (
            <>
              . No pior caso, <Money plain cents={worst} />; no melhor, <Money plain cents={best} />
              .
            </>
          )}
        </p>
      )}

      {rows.length === 0 && <p className="text-muted-foreground mt-6">Nada previsto neste mês.</p>}

      {GROUPS.map(({ title, states }) => {
        const group = rows.filter((row) => states.includes(row.state));
        if (group.length === 0) return null;
        return (
          <section key={title} className="mt-7">
            <h3 className="text-muted-foreground">{title}</h3>
            <ul>
              {group.map(({ item, occurrence, key, state, label, className }) => (
                <li key={key}>
                  <button
                    type="button"
                    data-cell={key}
                    aria-expanded={open === key}
                    onClick={() => toggle(key)}
                    className="flex min-h-[48px] w-full items-baseline justify-between gap-x-5 py-2 text-left"
                  >
                    <span className="min-w-0">
                      <span className={className}>{item.name}</span>
                      <span className="text-muted-foreground block text-sm">
                        {formatMarginDate(occurrence.date)}
                        {occurrence.postponed &&
                          `, adiado do dia ${Number(occurrence.occurrenceDate.slice(8, 10))}`}
                        {state === 'estimated' && ', estimativa'}
                      </span>
                      <span className="sr-only">{label}</span>
                    </span>
                    <span className={cn('shrink-0', className)}>
                      {state === 'estimated' && '≈ '}
                      <PlannedMoney
                        plain
                        cents={occurrenceCents(occurrence)}
                        signed={
                          item.type === 'INCOME' && state !== 'skipped' ? 'INCOME' : undefined
                        }
                      />
                    </span>
                  </button>
                  {open === key && (
                    <div className="pl-4">
                      <OccurrencePanel
                        wsId={wsId}
                        item={item}
                        occurrences={[occurrence]}
                        canEdit={canEdit}
                        onDone={() => done(key)}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** Como ler: sem isto a letra seria enfeite. */
export function GridLegend() {
  return (
    <p className="text-muted-foreground text-sm">
      Em <b>negrito</b>, o que já aconteceu. Em <i>itálico</i>, estimativa.{' '}
      <span className="overdue">Ondulado</span>, o que passou da data. <s>Riscado</s>, o que não vai
      acontecer. Toque num valor para responder ou mudar.
    </p>
  );
}
