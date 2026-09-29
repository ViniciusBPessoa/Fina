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
 *
 * REDESENHO: a linha tinha 56px e cinco colunas de texto cinza do mesmo
 * tamanho — data, descrição, categoria, conta, valor —, e o olho não achava
 * onde pousar. Agora a categoria vira um ponto colorido com nome ao lado da
 * descrição, o valor é o único elemento com peso à direita, e o menu de ações
 * só aparece quando o ponteiro está na linha, o que tira 50 reticências
 * cinzentas da tela.
 */

import { useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowRightLeft, Check, Clock, MoreHorizontal } from 'lucide-react';
import type { Transaction } from '@fina/contracts';
import { cn } from '@/lib/utils';
import { formatCents, formatDayMonth } from '@/lib/format';
import { Badge } from '@/components/ui/badge';

const ROW_HEIGHT = 60;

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
  const [hovered, setHovered] = useState<string | null>(null);

  const virtualizer = useVirtualizer({
    count: transactions.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  const allSelected = transactions.length > 0 && selected.size === transactions.length;

  return (
    <div className="bg-card border-border shadow-card overflow-hidden rounded-lg border">
      <div className="bg-muted/60 text-muted-foreground border-border flex items-center gap-2 border-b px-3 py-2.5 text-[0.6875rem] font-semibold tracking-wide uppercase sm:gap-3 sm:px-4">
        {canEdit && (
          <input
            type="checkbox"
            checked={allSelected}
            onChange={onToggleAll}
            aria-label="Selecionar todos desta página"
            className="accent-primary size-3.5 cursor-pointer"
          />
        )}
        {/* A coluna de data sai no celular. Com ela, sobravam 68px para a
            descrição numa tela de 390px e todo lançamento virava "Stre…" —
            a coluna que a tela existe para mostrar era a única ilegível. A
            data continua na linha, abaixo da descrição. */}
        <span className="hidden w-14 shrink-0 sm:block">Data</span>
        <span className="min-w-0 flex-1">Descrição</span>
        <span className="hidden w-32 shrink-0 sm:block">Conta</span>
        <span className="w-28 shrink-0 text-right sm:w-32">Valor</span>
        <span className="w-8 shrink-0" />
      </div>

      <div ref={scrollRef} className="max-h-[62vh] overflow-y-auto">
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const transaction = transactions[item.index]!;
            const isSelected = selected.has(transaction.id);
            const isHovered = hovered === transaction.id;
            const pending = transaction.status === 'PENDING';

            return (
              <div
                key={transaction.id}
                onMouseEnter={() => setHovered(transaction.id)}
                onMouseLeave={() => setHovered((id) => (id === transaction.id ? null : id))}
                className={cn(
                  'border-border absolute top-0 left-0 flex w-full items-center gap-2 border-b px-3 text-sm transition-colors sm:gap-3 sm:px-4',
                  isSelected ? 'bg-primary-soft' : 'hover:bg-accent/60',
                )}
                style={{ height: item.size, transform: `translateY(${item.start}px)` }}
              >
                {canEdit && (
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => onToggleSelect(transaction.id)}
                    aria-label={`Selecionar ${transaction.description}`}
                    className="accent-primary size-3.5 cursor-pointer"
                  />
                )}

                <span className="text-muted-foreground hidden w-14 shrink-0 text-xs tabular-nums sm:block">
                  {formatDayMonth(transaction.date)}
                </span>

                <button
                  type="button"
                  onClick={() => onOpen(transaction)}
                  className="min-w-0 flex-1 rounded-sm text-left"
                >
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium">{transaction.description}</span>
                    {transaction.isAdjustment && <Badge tone="muted">ajuste</Badge>}
                    {pending && <Badge tone="warning">pendente</Badge>}
                  </span>
                  <span className="text-muted-foreground mt-0.5 flex items-center gap-1.5 text-xs">
                    <span className="shrink-0 tabular-nums sm:hidden">
                      {formatDayMonth(transaction.date)} ·
                    </span>
                    {transaction.type === 'TRANSFER' ? (
                      <>
                        <ArrowRightLeft className="size-3 shrink-0" aria-hidden />
                        {/* `truncate` porque a linha tem altura fixa: sem ele,
                            "transferência para Reserva" quebrava em duas e
                            vazava para dentro da linha seguinte. */}
                        <span className="truncate">
                          transferência para {transaction.toAccountName}
                        </span>
                      </>
                    ) : (
                      <>
                        {/* O ponto herda a cor da categoria; sem cor definida
                            ele fica no cinza da borda, para a linha não ficar
                            com um buraco onde as outras têm um marcador. */}
                        <span
                          className="inline-block size-2 shrink-0 rounded-full"
                          style={{ background: transaction.categoryColor ?? 'var(--border)' }}
                          aria-hidden
                        />
                        <span className="truncate">
                          {transaction.categoryName ?? 'Sem categoria'}
                        </span>
                      </>
                    )}
                    {transaction.tags.map((tag) => (
                      <span key={tag.id} className="text-muted-foreground shrink-0">
                        · {tag.name}
                      </span>
                    ))}
                  </span>
                </button>

                <span className="text-muted-foreground hidden w-32 shrink-0 truncate text-xs sm:block">
                  {transaction.accountName}
                </span>

                <span className="flex w-28 shrink-0 items-center justify-end gap-2 sm:w-32">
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
                      'grid size-5 shrink-0 place-items-center rounded-full transition-colors',
                      transaction.status === 'CLEARED'
                        ? 'text-income bg-income-soft'
                        : 'text-warning bg-warning-soft',
                      canEdit && 'hover:brightness-95 dark:hover:brightness-110',
                    )}
                  >
                    {transaction.status === 'CLEARED' ? (
                      <Check className="size-3" />
                    ) : (
                      <Clock className="size-3" />
                    )}
                  </button>

                  <span
                    className={cn(
                      'font-medium tabular-nums',
                      transaction.type === 'INCOME' && 'text-income',
                      transaction.type === 'EXPENSE' && 'text-expense',
                      pending && 'opacity-60',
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

                {/* Invisível em repouso, mas SEMPRE no DOM e sempre focável:
                    escondê-lo de fato tiraria as ações de quem navega por
                    teclado, que é justamente quem não tem ponteiro para
                    revelá-lo. `focus-within` no container o traz de volta. */}
                <button
                  type="button"
                  className={cn(
                    'hover:bg-accent text-muted-foreground hover:text-foreground grid size-8 shrink-0 place-items-center rounded-md transition',
                    isHovered ? 'opacity-100' : 'opacity-0 focus-visible:opacity-100',
                  )}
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
