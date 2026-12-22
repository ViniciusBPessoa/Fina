'use client';

/**
 * UC-074 a UC-088 — o que VAI acontecer.
 *
 * A tela tem duas visões porque as perguntas são duas: a GRADE responde "o que
 * vem por aí e quanto", e o PREVISTO × REALIZADO responde "o que eu planejei
 * aconteceu?". A segunda só faz sentido olhando para o passado, e por isso tem
 * navegação de mês própria em vez de compartilhar a janela da grade.
 *
 * O mês inicial vive na URL: recarregar a página, colar o link num chat ou
 * voltar no browser tinham que manter o recorte, e `useState` perderia os três.
 */

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import {
  CalendarCheck,
  CalendarClock,
  Lightbulb,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import type { PlannedItem } from '@fina/contracts';
import { useWorkspace } from '@/providers/workspace-provider';
import { ApiError } from '@/lib/api-client';
import {
  AMOUNT_MODE_LABEL,
  CERTAINTY_LABEL,
  FREQUENCY_LABEL,
  addMonthsToKey,
  currentMonth,
  formatDate,
  formatMonthLong,
  monthBounds,
  monthSequence,
  plural,
} from '@/lib/format';
import { cn } from '@/lib/utils';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError, failedToLoad } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { useAccounts } from '@/features/accounts/api';
import { useCategoryTree } from '@/features/categories/api';
import {
  useDeletePlannedItem,
  useOccurrences,
  usePausePlannedItem,
  usePlannedItems,
  usePlannedVsActual,
} from '@/features/planned/api';
import { GridLegend, PlannedGrid } from '@/features/planned/components/planned-grid';
import { PlannedItemSheet } from '@/features/planned/components/planned-item-sheet';

import { Money, PlannedMoney } from '@/components/ui/money';
/** Seis colunas: um semestre cabe na tela e ainda dá contexto suficiente. */
const MONTHS_VISIBLE = 6;

/**
 * A cor da diferença entre previsto e realizado.
 *
 * O sinal sozinho não decide: receber MAIS que o previsto é bom, gastar mais é
 * ruim, e gastar MENOS é bom. Quem pinta por `differenceCents > 0` acerta a
 * receita e erra a despesa — e é um erro que passa despercebido porque metade
 * das linhas fica certa.
 */
function differenceTone(type: 'INCOME' | 'EXPENSE', differenceCents: number): string {
  if (differenceCents === 0) return '';
  const favoravel = type === 'INCOME' ? differenceCents > 0 : differenceCents < 0;
  return favoravel ? 'text-income' : 'text-expense';
}

const VIEWS = ['grade', 'comparar'] as const;

export default function PlanningPage() {
  const ws = useWorkspace();

  const [{ view, start, month }, setState] = useQueryStates(
    {
      view: parseAsStringLiteral(VIEWS).withDefault('grade'),
      start: parseAsString,
      month: parseAsString,
    },
    { history: 'replace' },
  );

  const firstMonth = start ?? currentMonth();
  /**
   * A comparação abre no mês CORRENTE, não no anterior.
   *
   * O mês anterior é o recorte mais justo — ele já fechou, então previsto e
   * realizado são comparáveis de verdade. Mas a pergunta que se faz olhando
   * esta tela é "estou dentro do previsto ESTE mês?", e abrir no mês passado
   * fazia quem acabou de cadastrar os previstos cair direto num "nada estava
   * previsto", que parece defeito. O mês anterior continua a um clique.
   */
  const compareMonth = month ?? currentMonth();

  const months = useMemo(() => monthSequence(firstMonth, MONTHS_VISIBLE), [firstMonth]);
  const range = useMemo(
    () => ({
      from: monthBounds(months[0] ?? firstMonth).from,
      to: monthBounds(months[months.length - 1] ?? firstMonth).to,
    }),
    [months, firstMonth],
  );

  const items = usePlannedItems(ws.workspaceId, true);
  const occurrences = useOccurrences(ws.workspaceId, range);
  const accounts = useAccounts(ws.workspaceId, false);
  const tree = useCategoryTree(ws.workspaceId);
  const comparison = usePlannedVsActual(ws.workspaceId, compareMonth, view === 'comparar');

  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<PlannedItem | null>(null);
  const [deleting, setDeleting] = useState<PlannedItem | null>(null);

  const pause = usePausePlannedItem(ws.workspaceId);
  const remove = useDeletePlannedItem(ws.workspaceId);

  const report = (err: unknown) =>
    setError(err instanceof ApiError ? err.message : 'Algo deu errado.');

  const all = items.data?.items ?? [];
  const active = all.filter((item) => item.active);

  /**
   * O que a grade estima para um previsto que varia e não tem valor padrão. A
   * lista de cadastrados mostrava "R$ 0,00" para ele, com a média escrita logo
   * acima, na grade.
   */
  const estimateOf = (itemId: string) =>
    occurrences.data?.occurrences.find(
      (o) => o.plannedItemId === itemId && o.estimated && o.amountCents > 0,
    )?.amountCents ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Planejamento"
        description="O que você já sabe que vai entrar e sair."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setSheetOpen(true);
            }}
            disabled={!ws.canEdit}
            title={ws.canEdit ? undefined : 'Somente leitura neste espaço'}
          >
            <Plus aria-hidden />
            Novo previsto
          </Button>
        }
      />

      {error && <Alert tone="error">{error}</Alert>}

      {/* Abas em pílula. "Sugestões" e "Fecho do mês" saíram do menu na
          etapa 12 e moram aqui também: são as duas outras perguntas de quem
          planeja — "o que eu esqueci de prever?" e "o mês fechou certo?". */}
      <nav aria-label="Seções do planejamento" className="-mx-4 md:mx-0">
        <div className="scrollbar-none flex gap-2 overflow-x-auto px-4 md:px-0">
          {(
            [
              ['grade', 'Grade'],
              ['comparar', 'Previsto × realizado'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => void setState({ view: value })}
              aria-current={view === value ? 'page' : undefined}
              className={cn(
                'h-9 shrink-0 rounded-full px-4 text-sm font-semibold whitespace-nowrap transition-colors',
                view === value
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-card border-border text-muted-foreground hover:text-foreground border',
              )}
            >
              {label}
            </button>
          ))}
          <Link
            href={`/w/${ws.workspaceId}/sugestoes`}
            className="bg-card border-border text-muted-foreground hover:text-foreground flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold whitespace-nowrap"
          >
            <Lightbulb className="size-4" aria-hidden />
            Sugestões
          </Link>
          <Link
            href={`/w/${ws.workspaceId}/fecho`}
            className="bg-card border-border text-muted-foreground hover:text-foreground flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold whitespace-nowrap"
          >
            <CalendarCheck className="size-4" aria-hidden />
            Fecho do mês
          </Link>
        </div>
      </nav>

      <LoadError
        queries={view === 'comparar' ? [items, comparison] : [items, occurrences]}
        what="o planejamento"
      />

      {items.isPending && <p className="text-muted-foreground text-sm">Carregando previstos…</p>}

      {items.data && all.length === 0 && (
        <EmptyState
          icon={CalendarClock}
          title="Nada previsto ainda"
          description="Cadastre o aluguel, o salário, a assinatura — o que você já sabe que vem. A partir daí a Fina consegue dizer quanto vai sobrar."
          action={
            ws.canEdit && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setSheetOpen(true);
                }}
              >
                <Plus className="size-4" />
                Criar o primeiro previsto
              </Button>
            )
          }
        />
      )}

      {view === 'grade' && active.length > 0 && (
        <section className="space-y-3">
          {occurrences.data && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Card>
                <CardDescription>Ainda vai entrar</CardDescription>
                <CardTitle className="text-income mt-1 tabular-nums">
                  <Money
                    cents={occurrences.data.totals.plannedIncomeCents}
                    currency={ws.currency}
                  />
                </CardTitle>
              </Card>
              <Card>
                <CardDescription>Ainda vai sair</CardDescription>
                <CardTitle className="text-expense mt-1 tabular-nums">
                  <Money
                    cents={occurrences.data.totals.plannedExpenseCents}
                    currency={ws.currency}
                  />
                </CardTitle>
              </Card>
              <Card>
                <CardDescription>No período</CardDescription>
                <CardTitle className="mt-1 text-base font-normal">
                  {plural(occurrences.data.totals.pendingCount, 'pendente', 'pendentes')} ·{' '}
                  {plural(occurrences.data.totals.realizedCount, 'confirmada', 'confirmadas')}
                  {occurrences.data.totals.skippedCount > 0 &&
                    ` · ${plural(occurrences.data.totals.skippedCount, 'cancelada', 'canceladas')}`}
                </CardTitle>
              </Card>
            </div>
          )}

          {/* Sem as ocorrências a grade seria toda "—", que quer dizer "nada
              previsto neste mês". */}
          {!failedToLoad(occurrences) && (
            <PlannedGrid
              wsId={ws.workspaceId}
              items={active}
              occurrences={occurrences.data?.occurrences ?? []}
              months={months}
              canEdit={ws.canEdit}
              onPrev={() => void setState({ start: addMonthsToKey(firstMonth, -MONTHS_VISIBLE) })}
              onNext={() => void setState({ start: addMonthsToKey(firstMonth, MONTHS_VISIBLE) })}
            />
          )}

          <GridLegend />
        </section>
      )}

      {view === 'comparar' && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void setState({ month: addMonthsToKey(compareMonth, -1) })}
            >
              Mês anterior
            </Button>
            <p className="text-sm font-medium">{formatMonthLong(compareMonth)}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void setState({ month: addMonthsToKey(compareMonth, 1) })}
            >
              Mês seguinte
            </Button>
          </div>

          {comparison.isPending && (
            <p className="text-muted-foreground text-sm">Carregando comparação…</p>
          )}

          {comparison.data && comparison.data.rows.length === 0 && (
            <Alert tone="info">Nada estava previsto em {formatMonthLong(compareMonth)}.</Alert>
          )}

          {comparison.data && comparison.data.rows.length > 0 && (
            <>
              <p className="text-muted-foreground text-xs">
                De {formatDate(comparison.data.from)} a {formatDate(comparison.data.to)} — o seu mês
                financeiro.
              </p>

              <div className="border-border overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[42rem] text-sm">
                  <thead className="border-border bg-muted/40 border-b">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Previsto</th>
                      <th className="px-3 py-2 text-right font-medium">Planejado</th>
                      <th className="px-3 py-2 text-right font-medium">Realizado</th>
                      <th className="px-3 py-2 text-right font-medium">Diferença</th>
                      <th className="px-3 py-2 text-right font-medium">Pendente</th>
                      <th className="px-3 py-2 text-right font-medium">Não ocorreu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.data.rows.map((row) => (
                      <tr key={row.plannedItemId} className="border-border border-b last:border-0">
                        <td className="px-3 py-2">
                          <span className="block">{row.itemName}</span>
                          <span className="text-muted-foreground text-xs">
                            {row.categoryName} · {row.type === 'INCOME' ? 'entra' : 'sai'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          <PlannedMoney cents={row.plannedCents} currency={ws.currency} />
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {row.realized > 0 ? (
                            <Money cents={row.actualCents} currency={ws.currency} />
                          ) : (
                            '—'
                          )}
                        </td>
                        <td
                          className={cn(
                            'px-3 py-2 text-right tabular-nums',
                            row.realizedPlannedCents > 0 &&
                              differenceTone(row.type, row.differenceCents),
                          )}
                        >
                          {row.realized === 0 ? (
                            '—'
                          ) : row.realizedPlannedCents === 0 ? (
                            // Aconteceu sem ter estimativa: a "diferença" seria
                            // o valor inteiro, pintada de estouro.
                            <span className="text-muted-foreground text-xs">sem estimativa</span>
                          ) : row.differenceCents === 0 ? (
                            'no previsto'
                          ) : (
                            <>
                              {row.differenceCents > 0 ? '+' : '−'}
                              <Money cents={Math.abs(row.differenceCents)} currency={ws.currency} />
                            </>
                          )}
                        </td>
                        <td className="text-muted-foreground px-3 py-2 text-right tabular-nums">
                          {row.pending > 0 ? (
                            <PlannedMoney cents={row.pendingCents} currency={ws.currency} />
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="text-muted-foreground px-3 py-2 text-right tabular-nums">
                          {row.skipped > 0 ? (
                            <PlannedMoney cents={row.skippedCents} currency={ws.currency} />
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-border bg-muted/40 border-t">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Entradas</th>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <Money
                          cents={comparison.data.totals.plannedIncomeCents}
                          currency={ws.currency}
                        />
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <Money
                          cents={comparison.data.totals.actualIncomeCents}
                          currency={ws.currency}
                        />
                      </td>
                      {/* A diferença fica vazia no rodapé: somar diferenças de
                          linhas que ainda têm pendência daria um número que não
                          significa nada. O pendente vai na coluna dele. */}
                      <td />
                      <td className="px-3 py-2 text-right tabular-nums">
                        <Money
                          cents={comparison.data.totals.pendingIncomeCents}
                          currency={ws.currency}
                        />
                      </td>
                      <td />
                    </tr>
                    <tr className="border-border border-t">
                      <th className="px-3 py-2 text-left font-medium">Saídas</th>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <Money
                          cents={comparison.data.totals.plannedExpenseCents}
                          currency={ws.currency}
                        />
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <Money
                          cents={comparison.data.totals.actualExpenseCents}
                          currency={ws.currency}
                        />
                      </td>
                      <td />
                      <td className="px-3 py-2 text-right tabular-nums">
                        <Money
                          cents={comparison.data.totals.pendingExpenseCents}
                          currency={ws.currency}
                        />
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {all.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Os previstos cadastrados</h2>

          <div className="grid gap-3 sm:grid-cols-2">
            {all.map((item) => (
              <Card key={item.id} className={item.active ? undefined : 'opacity-60'}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">{item.name}</CardTitle>
                    <CardDescription className="mt-0.5 text-xs">
                      {FREQUENCY_LABEL[item.frequency]}
                      {item.interval > 1 && ` (a cada ${item.interval})`}
                      {' · '}
                      {AMOUNT_MODE_LABEL[item.amountMode]}
                      {!item.active && ' · pausado'}
                    </CardDescription>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold tabular-nums">
                      {item.amountMode === 'RANGE' ? (
                        <>
                          <Money cents={item.minCents ?? 0} currency={ws.currency} /> –{' '}
                          <Money cents={item.maxCents ?? 0} currency={ws.currency} />
                        </>
                      ) : (
                        <PlannedMoney
                          cents={item.amountCents ?? estimateOf(item.id)}
                          currency={ws.currency}
                        />
                      )}
                    </p>
                    <Badge tone={item.type === 'INCOME' ? 'income' : 'expense'}>
                      {item.type === 'INCOME' ? 'entra' : 'sai'}
                    </Badge>
                  </div>
                </div>

                <p className="text-muted-foreground mt-3 text-xs">
                  {item.accountName} · {item.categoryName} · {CERTAINTY_LABEL[item.certainty]}
                  {item.autoConfirm && ' · confirma sozinho'}
                  {item.realizedCount > 0 &&
                    ` · ${plural(item.realizedCount, 'já confirmada', 'já confirmadas')}`}
                </p>

                {ws.canEdit && (
                  <div className="mt-4 flex flex-wrap gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditing(item);
                        setSheetOpen(true);
                      }}
                    >
                      <Pencil className="size-4" />
                      Editar
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        try {
                          await pause.mutateAsync({ id: item.id, active: !item.active });
                        } catch (err) {
                          report(err);
                        }
                      }}
                    >
                      {item.active ? (
                        <>
                          <Pause className="size-4" />
                          Pausar
                        </>
                      ) : (
                        <>
                          <Play className="size-4" />
                          Retomar
                        </>
                      )}
                    </Button>

                    <Button variant="ghost" size="sm" onClick={() => setDeleting(item)}>
                      <Trash2 className="size-4" />
                      Apagar
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        </section>
      )}

      {sheetOpen && (
        <PlannedItemSheet
          wsId={ws.workspaceId}
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          item={editing}
          accounts={accounts.data?.accounts ?? []}
          incomeCategories={tree.data?.income ?? []}
          expenseCategories={tree.data?.expense ?? []}
          // Remonta o formulário ao trocar de item: sem a `key`, o estado dos
          // campos do item anterior ficaria na tela.
          key={editing?.id ?? 'novo'}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Apagar previsto"
        message={
          <p>
            <strong>{deleting?.name}</strong> sai do planejamento. Os lançamentos que ele já gerou
            continuam onde estão.
          </p>
        }
        confirmLabel="Apagar"
        pending={remove.isPending}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync(deleting.id);
          } catch (err) {
            report(err);
          } finally {
            setDeleting(null);
          }
        }}
      />
    </div>
  );
}
