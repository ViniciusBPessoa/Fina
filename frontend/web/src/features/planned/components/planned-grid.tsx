'use client';

/**
 * O planejamento mês a mês (UC-078), em duas formas da mesma coisa.
 *
 * No computador é uma grade: o que entra, o que sai e, em verde, o que sobra em
 * cada mês. Embaixo, o saldo e a faixa entre o pior e o melhor caso.
 *
 * No celular a grade espremida não serve para nada. Ali é UM mês por vez, com a
 * conta escrita em frase e os previstos em ordem do que pede resposta: o que
 * atrasou, o que ainda vem, o que não vai acontecer, o que já foi.
 *
 * Tocar num valor abre, logo abaixo, o que dá para fazer com aquela vez. Tocar no
 * nome abre o previsto inteiro: editar, pausar, apagar. Por isso não há outra lista
 * de cadastrados nesta tela.
 */

import { Fragment, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ForecastComparison, Occurrence, PlannedItem } from '@fina/contracts';
import { Money, PlannedMoney } from '@/components/ui/money';
import { Segmented } from '@/components/ui/segmented';
import { currentMonth, formatMarginDate, formatMonthLong } from '@/lib/format';
import { useWide } from '@/lib/use-wide';
import { cn } from '@/lib/utils';
import { ItemPanel, type ItemActions } from './item-panel';
import { OccurrencePanel } from './occurrence-panel';
import { occurrenceCents, occurrenceState } from './occurrence-state';
import type { State } from '@/components/ui/state';
import { StateIcon, StateMark } from '@/components/ui/state-mark';

interface PlannedGridProps {
  wsId: string;
  items: PlannedItem[];
  occurrences: Occurrence[];
  months: string[];
  /** Os três cenários para os mesmos meses. Ausente em meses que já passaram. */
  forecast?: ForecastComparison;
  canEdit: boolean;
  actions: ItemActions;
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
const itemKey = (itemId: string) => cellKey(itemId, 'item');

export function PlannedGrid({
  wsId,
  items,
  occurrences,
  months,
  forecast,
  canEdit,
  actions,
}: PlannedGridProps) {
  const wide = useWide();
  /** `itemId:YYYY-MM` da célula aberta, ou `itemId:item` do previsto inteiro. */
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

  const shared = {
    wsId,
    items,
    cells,
    totals,
    months,
    forecast,
    canEdit,
    actions,
    open,
    toggle,
    done,
  };

  return wide ? <WideGrid {...shared} /> : <MonthList {...shared} />;
}

interface ViewProps {
  wsId: string;
  items: PlannedItem[];
  cells: Map<string, Occurrence[]>;
  totals: Map<string, MonthTotals>;
  months: string[];
  forecast?: ForecastComparison;
  canEdit: boolean;
  actions: ItemActions;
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
  actions,
  open,
  toggle,
  done,
}: ViewProps) {
  const now = currentMonth();
  const tint = (month: string) => month === now && 'bg-accent';
  const of = (month: string) => totals.get(month) ?? { income: 0, expense: 0 };

  const group = (title: string, type: 'INCOME' | 'EXPENSE', key: keyof MonthTotals) => {
    const rows = items.filter((item) => item.type === type);
    if (rows.length === 0) return null;
    return (
      <tbody>
        <tr className="border-foreground border-t-2 font-[650]">
          <th scope="row" className="pt-2.5 pb-1.5 text-left font-[inherit]">
            {title}
          </th>
          {months.map((month) => (
            <td key={month} className={cn('pt-2.5 pr-3 pb-1.5 text-right', tint(month))}>
              <Money plain cents={of(month)[key]} signed={type} />
            </td>
          ))}
        </tr>
        {rows.map((item) => {
          const opened = months.find((month) => open === cellKey(item.id, month));
          const whole = open === itemKey(item.id);
          return (
            <Fragment key={item.id}>
              <tr className="border-border border-t">
                <th scope="row" className="pr-4 text-left align-top font-normal">
                  <button
                    type="button"
                    data-cell={itemKey(item.id)}
                    aria-expanded={whole}
                    onClick={() => toggle(itemKey(item.id))}
                    className="group flex min-h-[46px] w-full items-start justify-between gap-2 py-2.5 text-left leading-tight"
                  >
                    <span className="min-w-0 break-words underline-offset-4 group-hover:underline">
                      {item.name}
                      <ItemNote item={item} />
                    </span>
                    <ChevronDown
                      aria-hidden
                      className={cn(
                        'text-muted-foreground mt-0.5 size-4 shrink-0',
                        whole && 'rotate-180',
                      )}
                    />
                  </button>
                </th>
                {months.map((month) => (
                  <td key={month} className={cn('h-px align-top', tint(month))}>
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
              {(opened || whole) && (
                <tr>
                  <td colSpan={months.length + 1}>
                    {/* A barra fica no bloco de dentro: na célula, ela alargaria a
                        borda da tabela, e tudo andaria dois pixels. */}
                    <div className="border-foreground border-l-4 pt-1 pl-5">
                      {whole ? (
                        <div className="animate-open max-w-prose pb-3">
                          <ItemPanel item={item} canEdit={canEdit} actions={actions} />
                        </div>
                      ) : (
                        <OccurrencePanel
                          wsId={wsId}
                          item={item}
                          occurrences={cells.get(cellKey(item.id, opened!)) ?? []}
                          canEdit={canEdit}
                          onDone={() => done(cellKey(item.id, opened!))}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    );
  };

  return (
    <table className="w-full table-fixed border-collapse">
      <thead>
        <tr>
          <th className="w-[17rem]">
            <span className="sr-only">Previsto</span>
          </th>
          {months.map((month) => (
            <th
              key={month}
              scope="col"
              className={cn('pt-2 pr-3 pb-2 text-right font-[650]', tint(month))}
            >
              {monthTitle(month)}
            </th>
          ))}
        </tr>
      </thead>

      {group('Entra', 'INCOME', 'income')}
      {group('Sai', 'EXPENSE', 'expense')}

      <tfoot>
        <tr className="text-lg font-[650]">
          <th scope="row" className="ground ground-free py-3 pl-3 text-left font-[inherit]">
            Sobra no mês
          </th>
          {months.map((month) => {
            const left = of(month).income - of(month).expense;
            return (
              <td
                key={month}
                className={cn(
                  'py-3 pr-3 text-right',
                  // Faltar não é uma sobra negativa: sai do verde e diz a palavra.
                  left < 0
                    ? 'border-danger text-danger border-2 border-dashed'
                    : 'ground ground-free',
                )}
              >
                {left < 0 && <span className="block text-sm">falta</span>}
                <Money plain cents={Math.abs(left)} />
              </td>
            );
          })}
        </tr>
        {forecast && (
          <tr>
            <th scope="row" className="pt-4 pr-4 text-left align-top leading-tight font-normal">
              Saldo no fim do mês
              <span className="text-muted-foreground mt-1 block text-sm">
                o traço é o esperado, com o cartão e a poupança; a faixa vai do pior ao melhor caso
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
  const { state, label } = cellState(occurrences);
  const single = occurrences.length === 1 ? occurrences[0]! : null;

  const note =
    occurrences.length > 1
      ? `${occurrences.length} vezes`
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
      className={cn(
        'group flex h-full min-h-[46px] w-full flex-col items-end py-2.5 pr-3 text-right leading-tight',
        // O mesmo amarelo do Início: isto espera uma resposta.
        state === 'overdue' && 'ground ground-wait',
      )}
    >
      <span className="flex items-center justify-end gap-1.5">
        {(state === 'confirmed' || state === 'estimated') && (
          <StateIcon state={state} className="text-muted-foreground size-3.5" />
        )}
        <span
          className={cn(
            'underline-offset-4 group-hover:underline',
            open && 'underline decoration-2',
            state === 'skipped' && 'text-muted-foreground',
          )}
        >
          <PlannedMoney
            plain
            cents={total}
            signed={item.type === 'INCOME' && state !== 'skipped' ? 'INCOME' : undefined}
          />
        </span>
      </span>
      {(state === 'overdue' || state === 'postponed' || state === 'skipped') && (
        <StateMark state={state} className="mt-1">
          {state === 'postponed' &&
            single &&
            ` para ${formatMarginDate(single.date).split(', ').at(-1)}`}
        </StateMark>
      )}
      {note && <span className="text-muted-foreground mt-1 block text-sm">{note}</span>}
    </button>
  );
}

/** Várias ocorrências num mês: vale a que mais pede atenção. */
function cellState(occurrences: Occurrence[]) {
  const states = occurrences.map(occurrenceState);
  const priority: State[] = [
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

const BAND_HEIGHT = 84;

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

const GROUPS: ReadonlyArray<{ title: string; states: readonly State[] }> = [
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
  actions,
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
  // O IPVA não tem linha em março, e é daqui que ele se edita.
  const elsewhere = items.filter((item) => !cells.has(cellKey(item.id, month)));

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

      <h2 className="type-group mt-6">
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
            <h3 className="border-foreground border-t-2 pt-2 font-[650]">{title}</h3>
            <ul>
              {group.map(({ item, occurrence, key, state }) => (
                <li key={key} className="border-border border-b last:border-b-0">
                  <button
                    type="button"
                    data-cell={key}
                    aria-expanded={open === key}
                    onClick={() => toggle(key)}
                    className={cn(
                      'grid min-h-control w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-5 py-2.5 text-left',
                      state === 'overdue' && 'ground ground-wait -mx-3 w-[calc(100%+1.5rem)] px-3',
                    )}
                  >
                    <span className="min-w-0 break-words">{item.name}</span>
                    <span
                      className={cn(
                        'font-semibold',
                        state === 'skipped' && 'text-muted-foreground font-normal',
                      )}
                    >
                      <PlannedMoney
                        plain
                        cents={occurrenceCents(occurrence)}
                        signed={
                          item.type === 'INCOME' && state !== 'skipped' ? 'INCOME' : undefined
                        }
                      />
                    </span>
                    <StateMark state={state} className="col-span-full">
                      , {formatMarginDate(occurrence.date)}
                      {occurrence.postponed &&
                        `, era dia ${Number(occurrence.occurrenceDate.slice(8, 10))}`}
                    </StateMark>
                  </button>
                  {open === key && (
                    <div className="border-foreground border-l-4 pl-4">
                      <OccurrencePanel
                        wsId={wsId}
                        item={item}
                        occurrences={[occurrence]}
                        canEdit={canEdit}
                        onDone={() => done(key)}
                      />
                      <div className="border-border border-t pt-3 pb-2">
                        <h4 className="font-[650]">O previsto inteiro</h4>
                        <ItemPanel item={item} canEdit={canEdit} actions={actions} />
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {elsewhere.length > 0 && (
        <section className="mt-7">
          <h3 className="border-foreground border-t-2 pt-2 font-[650]">Fora deste mês</h3>
          <ItemList items={elsewhere} {...{ canEdit, actions, open, toggle }} />
        </section>
      )}
    </div>
  );
}

/** Previstos sem uma vez para mostrar: só o nome, que abre o cadastro. */
export function ItemList({
  items,
  canEdit,
  actions,
  open,
  toggle,
}: Pick<ViewProps, 'items' | 'canEdit' | 'actions' | 'open' | 'toggle'>) {
  return (
    <ul>
      {items.map((item) => {
        const key = itemKey(item.id);
        return (
          <li key={item.id} className="border-border border-b last:border-b-0">
            <button
              type="button"
              data-cell={key}
              aria-expanded={open === key}
              onClick={() => toggle(key)}
              className="flex min-h-control w-full items-center justify-between gap-4 text-left underline-offset-4 hover:underline"
            >
              <span className="min-w-0 break-words">{item.name}</span>
              <ChevronDown
                aria-hidden
                className={cn(
                  'text-muted-foreground size-4 shrink-0',
                  open === key && 'rotate-180',
                )}
              />
            </button>
            {open === key && (
              <div className="border-foreground animate-open mb-3 border-l-4 pl-4">
                <ItemPanel item={item} canEdit={canEdit} actions={actions} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Como ler os símbolos. No celular cada linha já traz a palavra. */
export function GridLegend() {
  return (
    <div className="text-muted-foreground hidden flex-wrap items-center gap-x-5 gap-y-1 text-sm desk:flex">
      <StateMark state="confirmed" />
      <StateMark state="estimated" />
      <span>sem símbolo, previsto</span>
      <span>Toque num valor para responder, ou num nome para editar.</span>
    </div>
  );
}
