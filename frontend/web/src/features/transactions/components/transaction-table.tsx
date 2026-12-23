'use client';

/**
 * O extrato (UC-050, UC-054, UC-055).
 *
 * A mesma coluna do Início: a data na margem, o lançamento ao lado. A data só é
 * escrita na primeira linha de cada dia, e o dia que muda ganha um respiro.
 *
 *  · **O estado se lê na letra.** Efetivado é negrito, pendente é redondo com a
 *    palavra embaixo, que é também o botão de "já caiu". Efetivado virar
 *    pendente é raro, e mora nas ações da linha.
 *  · **A rolagem é a da página**, e continua virtualizada
 *    (`useWindowVirtualizer`), porque a mesma lista recebe o resultado de uma
 *    importação de extrato.
 *  · **Selecionar é um modo**, ligado por uma palavra. As caixas não ocupam a
 *    lista de quem só veio ler, e existem no celular também.
 */

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { MoreHorizontal } from 'lucide-react';
import type { Transaction } from '@fina/contracts';
import { Money } from '@/components/ui/money';
import { formatMarginDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { TextAction } from '@/components/ui/text-action';
import { STATES } from '@/components/ui/state';

/**
 * O chute inicial da altura. A de verdade é medida: no celular a categoria e a
 * conta podem ocupar duas ou três linhas.
 */
const ROW_HEIGHT = 68;
/** O respiro entre um dia e o outro. */
const DAY_GAP = 14;

interface TransactionTableProps {
  transactions: Transaction[];
  canEdit: boolean;
  /** Agrupar por dia — só faz sentido quando a ordem é por data. */
  grouped?: boolean;
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleAll: () => void;
  onClearSelection: () => void;
  onToggleStatus: (transaction: Transaction) => void;
  onOpen: (transaction: Transaction) => void;
  onMenu: (transaction: Transaction) => void;
}

export function TransactionTable({
  transactions,
  canEdit,
  grouped = true,
  selected,
  onToggleSelect,
  onToggleAll,
  onClearSelection,
  onToggleStatus,
  onOpen,
  onMenu,
}: TransactionTableProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const [selecting, setSelecting] = useState(false);

  // A lista começa abaixo do cabeçalho e dos filtros; o virtualizador precisa
  // saber onde, já que mede a rolagem da janela inteira.
  useLayoutEffect(() => {
    setScrollMargin(listRef.current?.offsetTop ?? 0);
  }, [transactions.length, selecting]);

  /** Sem agrupar (ordem por valor), toda linha traz a própria data. */
  const opensDay = useMemo(
    () => transactions.map((t, i) => !grouped || i === 0 || t.date !== transactions[i - 1]!.date),
    [transactions, grouped],
  );
  const gapBefore = (index: number) => grouped && index > 0 && opensDay[index];

  const virtualizer = useWindowVirtualizer({
    count: transactions.length,
    estimateSize: (index) => ROW_HEIGHT + (gapBefore(index) ? DAY_GAP : 0),
    getItemKey: (index) => transactions[index]?.id ?? index,
    overscan: 10,
    scrollMargin,
  });

  const allSelected = transactions.length > 0 && selected.size === transactions.length;

  return (
    <div>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-x-6 text-sm">
          <TextAction
            onClick={() => {
              if (selecting) onClearSelection();
              setSelecting((on) => !on);
            }}
          >
            {selecting ? 'Parar de selecionar' : 'Selecionar vários'}
          </TextAction>
          {selecting && (
            <label className="flex min-h-target cursor-pointer items-center gap-2.5">
              <input type="checkbox" checked={allSelected} onChange={onToggleAll} />
              Todos desta página
            </label>
          )}
        </div>
      )}

      <div ref={listRef} style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((virtual) => {
          const transaction = transactions[virtual.index]!;
          return (
            <Row
              key={transaction.id}
              measure={virtualizer.measureElement}
              index={virtual.index}
              transaction={transaction}
              canEdit={canEdit}
              showDate={opensDay[virtual.index]!}
              selecting={selecting}
              selected={selected.has(transaction.id)}
              onToggleSelect={onToggleSelect}
              onToggleStatus={onToggleStatus}
              onOpen={onOpen}
              onMenu={onMenu}
              style={{
                paddingTop: gapBefore(virtual.index) ? DAY_GAP : 0,
                transform: `translateY(${virtual.start - virtualizer.options.scrollMargin}px)`,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

function Row({
  transaction,
  canEdit,
  showDate,
  selecting,
  selected,
  onToggleSelect,
  onToggleStatus,
  onOpen,
  onMenu,
  measure,
  index,
  style,
}: {
  transaction: Transaction;
  canEdit: boolean;
  showDate: boolean;
  selecting: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onToggleStatus: (transaction: Transaction) => void;
  onOpen: (transaction: Transaction) => void;
  onMenu: (transaction: Transaction) => void;
  /** O virtualizador lê a altura do elemento e descobre a linha por `data-index`. */
  measure: (element: HTMLElement | null) => void;
  index: number;
  style: React.CSSProperties;
}) {
  const pending = transaction.status === 'PENDING';
  const written = STATES[pending ? 'planned' : 'confirmed'].className;
  const installment =
    transaction.installmentNumber && transaction.installmentCount
      ? `${transaction.installmentNumber} de ${transaction.installmentCount}`
      : null;

  const subtitle = [
    transaction.type === 'TRANSFER'
      ? `${transaction.accountName} para ${transaction.toAccountName ?? 'outra conta'}`
      : `${transaction.categoryName ?? 'Sem categoria'}, ${transaction.accountName}`,
    installment && `parcela ${installment}`,
    transaction.isAdjustment && 'ajuste de saldo',
    ...transaction.tags.map((tag) => tag.name),
  ]
    .filter(Boolean)
    .join(', ');

  const date = formatMarginDate(transaction.date);
  const [weekday, day] = date.includes(', ') ? date.split(', ') : [null, date];

  return (
    <div
      ref={measure}
      data-index={index}
      className="absolute top-0 left-0 grid w-full grid-cols-[3.2rem_minmax(0,1fr)] gap-x-3 md:grid-cols-[8rem_minmax(0,1fr)] md:gap-x-9"
      style={style}
    >
      <p
        className={cn(
          'text-muted-foreground pt-[0.65rem] text-sm leading-tight md:text-right',
          !showDate && 'sr-only',
        )}
      >
        {weekday && <span className="hidden md:inline">{weekday}, </span>}
        {day}
      </p>

      <div className={cn('col-start-2 flex min-w-0 items-start gap-x-2', selected && 'bg-accent')}>
        {selecting && (
          <label className="grid size-target shrink-0 cursor-pointer place-items-center">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect(transaction.id)}
              aria-label={`Selecionar ${transaction.description}`}
            />
          </label>
        )}

        <button
          type="button"
          onClick={() => onOpen(transaction)}
          className="group min-w-0 flex-1 py-1.5 text-left"
        >
          <span
            className={cn(
              'block break-words decoration-1 underline-offset-4 group-hover:underline',
              written,
            )}
          >
            {transaction.description}
          </span>
          <span className="text-muted-foreground block text-sm break-words">{subtitle}</span>
        </button>

        <span className="flex shrink-0 flex-col items-end py-1.5">
          <Money
            plain
            cents={transaction.amountCents}
            signed={transaction.type}
            className={cn(written)}
          />
          {pending && (
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => onToggleStatus(transaction)}
              // A área do dedo passa da palavra: são 44px, sem empurrar a linha.
              className="text-muted-foreground relative text-sm underline underline-offset-4 after:absolute after:-inset-x-3 after:-inset-y-3"
              aria-label={`${transaction.description}: marcar como efetivado`}
            >
              pendente, já caiu?
            </button>
          )}
        </span>

        <button
          type="button"
          className="text-muted-foreground hover:text-foreground -mr-2 grid size-target shrink-0 place-items-center"
          onClick={() => onMenu(transaction)}
          aria-label={`Ações de ${transaction.description}`}
        >
          <MoreHorizontal className="size-5" />
        </button>
      </div>
    </div>
  );
}
