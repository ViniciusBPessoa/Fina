'use client';

/**
 * O extrato (UC-050, UC-054, UC-055).
 *
 * ETAPA 12: deixou de ser uma tabela e virou um EXTRATO, no formato dos apps
 * de banco — os lançamentos agrupados por dia, com o dia escrito como a gente
 * fala ("Hoje", "Ontem", "sexta, 31 out"), o ícone da categoria à esquerda e o
 * valor como o único peso à direita.
 *
 * Duas coisas mudaram por baixo:
 *
 *  · **A rolagem é a da página**, e não uma caixa com `max-h-[62vh]`. No
 *    celular, uma área que rola dentro de outra que rola é a pior coisa que se
 *    pode fazer com um polegar. Continua virtualizada (`useWindowVirtualizer`),
 *    porque a mesma lista recebe o resultado de uma importação de extrato.
 *  · **O cabeçalho do dia entra na lista virtual como um item**, com altura
 *    própria. Agrupar só faz sentido na ordenação por data; ordenado por
 *    valor, o extrato vira uma lista corrida com a data em cada linha.
 *
 * O `status` continua editável direto na linha: "o dinheiro caiu" é a
 * alteração mais frequente que existe aqui e não merece abrir o formulário.
 */

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { Check, Clock, MoreHorizontal } from 'lucide-react';
import type { Transaction } from '@fina/contracts';
import { Badge } from '@/components/ui/badge';
import { CategoryAvatar } from '@/components/ui/category-avatar';
import { Money } from '@/components/ui/money';
import { formatDayHeading, formatShortDate } from '@/lib/format';
import { cn } from '@/lib/utils';

const ROW_HEIGHT = 68;
const HEADER_HEIGHT = 44;

type Item =
  | { kind: 'day'; key: string; date: string }
  | { kind: 'row'; key: string; transaction: Transaction };

interface TransactionTableProps {
  transactions: Transaction[];
  currency: string;
  canEdit: boolean;
  /** Agrupar por dia — só faz sentido quando a ordem é por data. */
  grouped?: boolean;
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleAll: () => void;
  onToggleStatus: (transaction: Transaction) => void;
  onOpen: (transaction: Transaction) => void;
  onMenu: (transaction: Transaction) => void;
}

export function TransactionTable({
  transactions,
  currency,
  canEdit,
  grouped = true,
  selected,
  onToggleSelect,
  onToggleAll,
  onToggleStatus,
  onOpen,
  onMenu,
}: TransactionTableProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  // A lista começa abaixo do cabeçalho e dos filtros; o virtualizador precisa
  // saber onde, já que mede a rolagem da janela inteira.
  useLayoutEffect(() => {
    setScrollMargin(listRef.current?.offsetTop ?? 0);
  }, [transactions.length]);

  const items = useMemo<Item[]>(() => {
    if (!grouped) {
      return transactions.map((t) => ({ kind: 'row' as const, key: t.id, transaction: t }));
    }
    const out: Item[] = [];
    let lastDate: string | null = null;
    for (const t of transactions) {
      if (t.date !== lastDate) {
        out.push({ kind: 'day', key: `day-${t.date}`, date: t.date });
        lastDate = t.date;
      }
      out.push({ kind: 'row', key: t.id, transaction: t });
    }
    return out;
  }, [transactions, grouped]);

  const virtualizer = useWindowVirtualizer({
    count: items.length,
    estimateSize: (index) => (items[index]?.kind === 'day' ? HEADER_HEIGHT : ROW_HEIGHT),
    overscan: 10,
    scrollMargin,
  });

  const allSelected = transactions.length > 0 && selected.size === transactions.length;

  return (
    <div className="bg-card border-border/70 shadow-card overflow-hidden rounded-xl border">
      {canEdit && (
        <label className="text-muted-foreground border-border hidden cursor-pointer items-center gap-2.5 border-b px-5 py-2.5 text-xs font-semibold md:flex">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={onToggleAll}
            className="accent-primary size-3.5 cursor-pointer"
          />
          Selecionar todos desta página
        </label>
      )}

      <div ref={listRef} style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((virtual) => {
          const item = items[virtual.index]!;
          const style = {
            height: virtual.size,
            transform: `translateY(${virtual.start - virtualizer.options.scrollMargin}px)`,
          };

          if (item.kind === 'day') {
            return (
              <div
                key={item.key}
                className="bg-muted/50 absolute top-0 left-0 flex w-full items-end px-5 pb-2 text-[0.8125rem] font-bold first-letter:uppercase"
                style={style}
              >
                <span className="first-letter:uppercase">{formatDayHeading(item.date)}</span>
              </div>
            );
          }

          return (
            <Row
              key={item.key}
              transaction={item.transaction}
              currency={currency}
              canEdit={canEdit}
              showDate={!grouped}
              selected={selected.has(item.transaction.id)}
              onToggleSelect={onToggleSelect}
              onToggleStatus={onToggleStatus}
              onOpen={onOpen}
              onMenu={onMenu}
              style={style}
            />
          );
        })}
      </div>
    </div>
  );
}

function Row({
  transaction,
  currency,
  canEdit,
  showDate,
  selected,
  onToggleSelect,
  onToggleStatus,
  onOpen,
  onMenu,
  style,
}: {
  transaction: Transaction;
  currency: string;
  canEdit: boolean;
  showDate: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onToggleStatus: (transaction: Transaction) => void;
  onOpen: (transaction: Transaction) => void;
  onMenu: (transaction: Transaction) => void;
  style: React.CSSProperties;
}) {
  const pending = transaction.status === 'PENDING';
  const installment =
    transaction.installmentNumber && transaction.installmentCount
      ? `${transaction.installmentNumber}/${transaction.installmentCount}`
      : null;

  const subtitle =
    transaction.type === 'TRANSFER'
      ? `${transaction.accountName} → ${transaction.toAccountName ?? ''}`
      : [transaction.categoryName ?? 'Sem categoria', transaction.accountName].join(' · ');

  return (
    <div
      className={cn(
        'group border-border/60 absolute top-0 left-0 flex w-full items-center gap-3 border-b px-3 transition-colors sm:px-5',
        selected ? 'bg-primary-soft' : 'hover:bg-accent/50',
      )}
      style={style}
    >
      {canEdit && (
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect(transaction.id)}
          aria-label={`Selecionar ${transaction.description}`}
          className="accent-primary hidden size-3.5 shrink-0 cursor-pointer md:block"
        />
      )}

      <button
        type="button"
        onClick={() => onOpen(transaction)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 text-left"
      >
        <CategoryAvatar name={transaction.categoryName} type={transaction.type} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold">{transaction.description}</span>
            {installment && (
              <span className="text-muted-foreground shrink-0 text-xs font-semibold">
                {installment}
              </span>
            )}
            {transaction.isAdjustment && <Badge tone="muted">ajuste</Badge>}
          </span>
          <span className="text-muted-foreground mt-0.5 block truncate text-xs">
            {showDate && `${formatShortDate(transaction.date)} · `}
            {subtitle}
            {transaction.tags.map((tag) => ` · ${tag.name}`).join('')}
          </span>
        </span>
      </button>

      <span className="flex shrink-0 flex-col items-end gap-1">
        <Money
          cents={transaction.amountCents}
          currency={currency}
          signed={transaction.type}
          className={cn(
            'text-sm font-bold',
            transaction.type === 'INCOME' && 'text-income',
            pending && 'opacity-60',
          )}
        />
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => onToggleStatus(transaction)}
          aria-label={
            transaction.status === 'CLEARED' ? 'Marcar como pendente' : 'Marcar como efetivado'
          }
          title={
            transaction.status === 'CLEARED'
              ? 'Efetivado — entra no saldo. Toque para marcar como pendente.'
              : 'Pendente — só no saldo projetado. Toque quando o dinheiro cair.'
          }
          className={cn(
            'flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.6875rem] font-semibold transition-colors',
            transaction.status === 'CLEARED'
              ? 'text-muted-foreground hover:bg-accent'
              : 'bg-warning-soft text-warning',
          )}
        >
          {transaction.status === 'CLEARED' ? (
            <>
              <Check className="size-3" aria-hidden /> efetivado
            </>
          ) : (
            <>
              <Clock className="size-3" aria-hidden /> pendente
            </>
          )}
        </button>
      </span>

      {/* Invisível em repouso no desktop, mas SEMPRE no DOM e sempre focável:
          escondê-lo de fato tiraria as ações de quem navega por teclado. No
          celular (sem ponteiro) ele fica visível. */}
      <button
        type="button"
        className="hover:bg-accent text-muted-foreground hover:text-foreground grid size-8 shrink-0 place-items-center rounded-full transition pointer-fine:opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        onClick={() => onMenu(transaction)}
        aria-label={`Ações de ${transaction.description}`}
      >
        <MoreHorizontal className="size-4" />
      </button>
    </div>
  );
}
