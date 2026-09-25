'use client';

/**
 * A tabela de lançamentos (UC-050, UC-054, UC-055).
 *
 * **Virtualizada** (§11): com cinquenta linhas por página a diferença é
 * invisível, mas a mesma tabela vai receber o resultado de uma importação de
 * extrato na etapa 9. Deixar para virtualizar depois significaria mexer em
 * seleção, atalho e edição inline de novo.
 *
 * O `status` é editável direto na linha, sem abrir o formulário: "o dinheiro
 * caiu" é a alteração mais frequente que existe aqui (UC-050), e ela não
 * merece dois cliques e um painel.
 */

import { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Check, Clock, MoreHorizontal } from 'lucide-react';
import type { Transaction } from '@fina/contracts';
import { cn } from '@/lib/utils';
import { formatCents, formatDayMonth } from '@/lib/format';
import { Badge } from '@/components/ui/badge';

const ROW_HEIGHT = 56;

interface TransactionTableProps {
  transactions: Transaction[];
  currency: string;
  canEdit: boolean;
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
  selected,
  onToggleSelect,
  onToggleAll,
  onToggleStatus,
  onOpen,
  onMenu,
}: TransactionTableProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: transactions.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  const allSelected = transactions.length > 0 && selected.size === transactions.length;

  return (
    <div className="border-border overflow-hidden rounded-lg border">
      <div className="bg-muted/50 text-muted-foreground border-border flex items-center gap-3 border-b px-3 py-2 text-xs font-medium">
        {canEdit && (
          <input
            type="checkbox"
            checked={allSelected}
            onChange={onToggleAll}
            aria-label="Selecionar todos desta página"
          />
        )}
        <span className="w-14 shrink-0">Data</span>
        <span className="min-w-0 flex-1">Descrição</span>
        <span className="hidden w-32 shrink-0 sm:block">Conta</span>
        <span className="w-28 shrink-0 text-right">Valor</span>
        <span className="w-8 shrink-0" />
      </div>

      <div ref={scrollRef} className="max-h-[60vh] overflow-y-auto">
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const transaction = transactions[item.index]!;
            const isSelected = selected.has(transaction.id);

            return (
              <div
                key={transaction.id}
                className={cn(
                  'border-border hover:bg-accent/50 absolute top-0 left-0 flex w-full items-center gap-3 border-b px-3 text-sm transition',
                  isSelected && 'bg-accent',
                )}
                style={{ height: item.size, transform: `translateY(${item.start}px)` }}
              >
                {canEdit && (
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => onToggleSelect(transaction.id)}
                    aria-label={`Selecionar ${transaction.description}`}
                  />
                )}

                <span className="text-muted-foreground w-14 shrink-0 text-xs tabular-nums">
                  {formatDayMonth(transaction.date)}
                </span>

                <button
                  type="button"
                  onClick={() => onOpen(transaction)}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="flex items-center gap-2">
                    <span className="truncate">{transaction.description}</span>
                    {transaction.isAdjustment && <Badge tone="muted">ajuste</Badge>}
                  </span>
                  <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
                    {transaction.type === 'TRANSFER' ? (
                      <>transferência → {transaction.toAccountName}</>
                    ) : (
                      <>
                        {transaction.categoryColor && (
                          <span
                            className="inline-block size-2 rounded-full"
                            style={{ background: transaction.categoryColor }}
                          />
                        )}
                        {transaction.categoryName ?? 'Sem categoria'}
                      </>
                    )}
                    {transaction.tags.map((tag) => (
                      <span key={tag.id} className="text-muted-foreground">
                        · {tag.name}
                      </span>
                    ))}
                  </span>
                </button>

                <span className="text-muted-foreground hidden w-32 shrink-0 truncate text-xs sm:block">
                  {transaction.accountName}
                </span>

                <span className="flex w-28 shrink-0 items-center justify-end gap-1.5">
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => onToggleStatus(transaction)}
                    aria-label={
                      transaction.status === 'CLEARED'
                        ? 'Marcar como pendente'
                        : 'Marcar como efetivado'
                    }
                    title={
                      transaction.status === 'CLEARED'
                        ? 'Efetivado — entra no saldo'
                        : 'Pendente — só no saldo projetado'
                    }
                    className={cn(
                      'rounded p-0.5',
                      transaction.status === 'CLEARED' ? 'text-muted-foreground' : 'text-expense',
                      canEdit && 'hover:bg-accent',
                    )}
                  >
                    {transaction.status === 'CLEARED' ? (
                      <Check className="size-3.5" />
                    ) : (
                      <Clock className="size-3.5" />
                    )}
                  </button>

                  <span
                    className={cn(
                      'tabular-nums',
                      transaction.type === 'INCOME' && 'text-income',
                      transaction.type === 'EXPENSE' && 'text-expense',
                      transaction.status === 'PENDING' && 'opacity-60',
                    )}
                  >
                    {transaction.type === 'INCOME'
                      ? '+'
                      : transaction.type === 'EXPENSE'
                        ? '−'
                        : ''}
                    {formatCents(transaction.amountCents, currency)}
                  </span>
                </span>

                <button
                  type="button"
                  className="hover:bg-accent w-8 shrink-0 rounded p-1"
                  onClick={() => onMenu(transaction)}
                  aria-label={`Ações de ${transaction.description}`}
                >
                  <MoreHorizontal className="size-4" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
