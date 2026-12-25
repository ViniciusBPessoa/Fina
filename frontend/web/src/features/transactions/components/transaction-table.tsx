'use client';

/**
 * O extrato (UC-050, UC-054, UC-055), um dia depois do outro.
 *
 *  · **O dia abre a lista dele**, com quanto entrou ou saiu naquele dia. No
 *    computador ele fica na margem; no celular, em cima.
 *  · **O estado é símbolo e palavra.** Só o pendente leva um, que é também o botão
 *    de "já caiu": quase tudo no extrato já aconteceu. Efetivado virar pendente é
 *    raro, e mora nas ações da linha.
 *  · **Selecionar é um modo**, ligado por uma palavra. As caixas não ocupam a
 *    lista de quem só veio ler, e existem no celular também.
 *
 * Sem virtualização: a página tem no máximo cinquenta linhas, e com todas na tela
 * a busca do navegador as encontra.
 */

import { useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import type { Transaction } from '@fina/contracts';
import { Money } from '@/components/ui/money';
import { StateIcon } from '@/components/ui/state-mark';
import { TextAction } from '@/components/ui/text-action';
import { formatMarginDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { groupByDay } from '../days';

interface TransactionTableProps {
  transactions: Transaction[];
  canEdit: boolean;
  /** Agrupar por dia — só faz sentido quando a ordem é por data. */
  grouped?: boolean;
  /** A página começa ou termina no meio da lista: o dia da ponta pode estar cortado. */
  cut: { start: boolean; end: boolean };
  /** Quais contas são cartão: a compra nele não saiu do saldo. */
  cardIds: ReadonlySet<string>;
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
  cut,
  cardIds,
  selected,
  onToggleSelect,
  onToggleAll,
  onClearSelection,
  onToggleStatus,
  onOpen,
  onMenu,
}: TransactionTableProps) {
  const [selecting, setSelecting] = useState(false);
  const allSelected = transactions.length > 0 && selected.size === transactions.length;

  const row = (transaction: Transaction, date?: string) => (
    <Row
      key={transaction.id}
      transaction={transaction}
      date={date}
      canEdit={canEdit}
      onCard={cardIds.has(transaction.accountId)}
      selecting={selecting}
      selected={selected.has(transaction.id)}
      onToggleSelect={onToggleSelect}
      onToggleStatus={onToggleStatus}
      onOpen={onOpen}
      onMenu={onMenu}
    />
  );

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

      {grouped ? (
        groupByDay(transactions, cut).map((day) => (
          <section
            key={day.date}
            aria-label={formatMarginDate(day.date)}
            className="border-foreground border-t-2 pb-4 desk:grid desk:grid-cols-[8.5rem_minmax(0,1fr)] desk:gap-x-8 desk:pb-5"
          >
            <h2 className="flex items-baseline justify-between gap-4 pt-2 font-[650] desk:block desk:pt-2.5">
              {formatMarginDate(day.date)}
              {day.netCents !== null && (
                <span className="text-muted-foreground block text-sm font-normal">
                  <Money
                    plain
                    cents={Math.abs(day.netCents)}
                    signed={day.netCents < 0 ? 'EXPENSE' : 'INCOME'}
                  />{' '}
                  no dia
                </span>
              )}
            </h2>
            <ul>{day.transactions.map((transaction) => row(transaction))}</ul>
          </section>
        ))
      ) : (
        <ul className="border-foreground border-t-2">
          {transactions.map((transaction) => row(transaction, formatMarginDate(transaction.date)))}
        </ul>
      )}
    </div>
  );
}

function Row({
  transaction,
  date,
  canEdit,
  onCard,
  selecting,
  selected,
  onToggleSelect,
  onToggleStatus,
  onOpen,
  onMenu,
}: {
  transaction: Transaction;
  /** Escrita na linha quando a lista não está em ordem de data. */
  date?: string;
  canEdit: boolean;
  onCard: boolean;
  selecting: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onToggleStatus: (transaction: Transaction) => void;
  onOpen: (transaction: Transaction) => void;
  onMenu: (transaction: Transaction) => void;
}) {
  const details = [
    date,
    transaction.type === 'TRANSFER'
      ? `${transaction.accountName} para ${transaction.toAccountName ?? 'outra conta'}`
      : `${transaction.categoryName ?? 'Sem categoria'}, ${transaction.accountName}`,
    transaction.installmentNumber &&
      transaction.installmentCount &&
      `parcela ${transaction.installmentNumber} de ${transaction.installmentCount}`,
    transaction.isAdjustment && 'ajuste de saldo',
    ...transaction.tags.map((tag) => tag.name),
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <li
      className={cn(
        'border-border flex items-start gap-x-2 border-b last:border-b-0',
        selected && 'bg-accent',
      )}
    >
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
        className="group min-h-target min-w-0 flex-1 py-2.5 text-left desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] desk:items-baseline desk:gap-x-6"
      >
        <span className="block break-words underline-offset-4 group-hover:underline">
          {transaction.description}
        </span>
        <span className="text-muted-foreground block text-sm break-words">
          {onCard && (
            <span aria-hidden className="bg-credit mr-1.5 inline-block size-3 translate-y-px" />
          )}
          {details}
        </span>
      </button>

      <span className="flex shrink-0 flex-col items-end py-2.5 desk:min-w-28">
        <Money
          plain
          cents={transaction.amountCents}
          signed={transaction.type}
          className="font-semibold"
        />
        {transaction.status === 'PENDING' && (
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => onToggleStatus(transaction)}
            className="text-muted-foreground -mb-2.5 inline-flex min-h-target items-center gap-1.5 text-sm underline underline-offset-4"
            aria-label={`${transaction.description}: marcar como efetivado`}
          >
            <StateIcon state="planned" />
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
    </li>
  );
}
