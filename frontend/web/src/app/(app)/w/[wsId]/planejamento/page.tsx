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
import type { PlannedItem, PlannedVsActual } from '@fina/contracts';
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
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError, failedToLoad } from '@/components/ui/load-error';
import { Line } from '@/components/ui/margin-row';
import { MonthNav } from '@/components/ui/month-nav';
import { PageHeader } from '@/components/ui/page-header';
import { SkeletonRows } from '@/components/ui/skeleton';
import { useAccounts } from '@/features/accounts/api';
import { useCategoryTree } from '@/features/categories/api';
import { useForecastComparison } from '@/features/forecast/api';
import {
  useDeletePlannedItem,
  useOccurrences,
  usePausePlannedItem,
  usePlannedItems,
  usePlannedVsActual,
} from '@/features/planned/api';
import { useSummary } from '@/features/reports/api';
import { GridLegend, PlannedGrid } from '@/features/planned/components/planned-grid';
import { PlannedItemSheet } from '@/features/planned/components/planned-item-sheet';
import { Money, PlannedMoney } from '@/components/ui/money';

/** Seis colunas: um semestre cabe na tela e ainda dá contexto suficiente. */
const MONTHS_VISIBLE = 6;

const VIEWS = ['grade', 'comparar'] as const;

/** "Os próximos seis meses", ou de quando a quando, para quem andou. */
function windowTitle(months: string[]): string {
  if (months[0] === currentMonth()) return 'Os próximos seis meses';
  const [first, last] = [months[0]!, months.at(-1)!].map(formatMonthLong) as [string, string];
  const sameYear = months[0]!.slice(0, 4) === months.at(-1)!.slice(0, 4);
  return `De ${sameYear ? first.split(' ')[0] : first} a ${last}`;
}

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
  const summary = useSummary(ws.workspaceId, currentMonth());
  // A previsão parte do saldo de hoje: para um mês que já passou, ela não existe.
  const ahead = firstMonth >= currentMonth();
  const forecast = useForecastComparison(ws.workspaceId, MONTHS_VISIBLE, firstMonth);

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

  const base = `/w/${ws.workspaceId}`;
  const free = summary.data?.freeUntilMonthEnd;

  return (
    <div className="space-y-8">
      <PageHeader
        title={view === 'grade' ? windowTitle(months) : 'Previsto e realizado'}
        description={
          free && (
            // O livre é sempre sobre hoje. Dito aqui porque é a tela em que mais
            // se anda por outros meses.
            <>
              Hoje{' '}
              {free.freeCents < 0 ? (
                <>
                  faltam{' '}
                  <mark className="marker-under">
                    <Money plain cents={-free.freeCents} />
                  </mark>{' '}
                  para o mês fechar.
                </>
              ) : (
                <>
                  você tem{' '}
                  <mark className="marker">
                    <Money plain cents={free.freeCents} />
                  </mark>{' '}
                  livres até o fim do mês.
                </>
              )}{' '}
              Mudar de mês aqui não muda isso.
            </>
          )
        }
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setSheetOpen(true);
            }}
            disabled={!ws.canEdit}
            title={ws.canEdit ? undefined : 'Somente leitura neste espaço'}
          >
            Novo previsto
          </Button>
        }
      />

      {error && <Alert tone="error">{error}</Alert>}

      {/* "Sugestões" e "Fecho do mês" também moram aqui: são as duas outras
          perguntas de quem planeja — "o que eu esqueci de prever?" e "o mês fechou
          certo?". */}
      <nav aria-label="Seções do planejamento" className="flex flex-wrap gap-x-7">
        {(
          [
            ['grade', 'Mês a mês'],
            ['comparar', 'Previsto e realizado'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => void setState({ view: value })}
            aria-current={view === value ? 'page' : undefined}
            className={cn('lk', view === value && 'lk-quiet font-bold')}
          >
            {label}
          </button>
        ))}
        <Link href={`${base}/sugestoes`} className="lk">
          Sugestões
        </Link>
        <Link href={`${base}/fecho`} className="lk">
          Fecho do mês
        </Link>
      </nav>

      <LoadError
        queries={view === 'comparar' ? [items, comparison] : [items, occurrences]}
        what="o planejamento"
      />

      {items.isPending && <SkeletonRows rows={6} />}

      {items.data && all.length === 0 && (
        <EmptyState
          title="Nada previsto ainda"
          description="Cadastre o aluguel, o salário, a assinatura: o que você já sabe que vem. A partir daí o Fina consegue dizer quanto vai sobrar."
          action={
            ws.canEdit && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setSheetOpen(true);
                }}
              >
                Criar o primeiro previsto
              </Button>
            )
          }
        />
      )}

      {view === 'grade' && active.length > 0 && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-x-8">
            <GridLegend />
            <div className="flex gap-x-6 text-sm">
              <button
                type="button"
                className="lk"
                onClick={() =>
                  void setState({ start: addMonthsToKey(firstMonth, -MONTHS_VISIBLE) })
                }
              >
                Seis meses antes
              </button>
              {firstMonth !== currentMonth() && (
                <button type="button" className="lk" onClick={() => void setState({ start: null })}>
                  Hoje
                </button>
              )}
              <button
                type="button"
                className="lk"
                onClick={() => void setState({ start: addMonthsToKey(firstMonth, MONTHS_VISIBLE) })}
              >
                Seis meses depois
              </button>
            </div>
          </div>

          {/* Sem as ocorrências a grade seria toda "–", que quer dizer "nada
              previsto neste mês". */}
          {occurrences.data && !failedToLoad(occurrences) && (
            <PlannedGrid
              wsId={ws.workspaceId}
              items={active}
              occurrences={occurrences.data.occurrences}
              months={months}
              forecast={ahead ? forecast.data : undefined}
              canEdit={ws.canEdit}
            />
          )}
          {occurrences.isPending && <SkeletonRows rows={6} />}

          <p className="max-w-prose pt-4 text-[1.2rem]">
            E se eu parcelar uma compra, ou a renda mudar?{' '}
            <Link href={`${base}/previsao#e-se`} className="lk">
              Testar na Previsão
            </Link>
          </p>
        </section>
      )}

      {view === 'comparar' && (
        <section className="space-y-6">
          <MonthNav month={compareMonth} onChange={(next) => void setState({ month: next })} />

          {comparison.isPending && <SkeletonRows rows={6} />}

          {comparison.data && comparison.data.rows.length === 0 && (
            <p className="text-muted-foreground">
              Nada estava previsto em {formatMonthLong(compareMonth)}.
            </p>
          )}

          {comparison.data && comparison.data.rows.length > 0 && (
            <Comparison data={comparison.data} />
          )}
        </section>
      )}

      {all.length > 0 && (
        <section className="max-w-[46rem]">
          <h2 className="font-title text-[1.4rem] leading-tight tracking-tight md:text-[1.6rem]">
            Os previstos cadastrados
          </h2>

          <ul className="mt-4 space-y-5">
            {all.map((item) => (
              <li key={item.id} className={cn(!item.active && 'text-muted-foreground')}>
                <Line
                  className="py-0"
                  name={
                    <span className="text-[1.1rem]">
                      {item.name} {!item.active && <Badge>pausado</Badge>}
                    </span>
                  }
                  note={
                    <>
                      {FREQUENCY_LABEL[item.frequency].toLowerCase()}
                      {item.interval > 1 && ` (a cada ${item.interval})`},{' '}
                      {AMOUNT_MODE_LABEL[item.amountMode].toLowerCase()}. {item.accountName},{' '}
                      {item.categoryName}. {CERTAINTY_LABEL[item.certainty]}
                      {item.autoConfirm && ', confirma sozinho'}
                      {item.realizedCount > 0 &&
                        `, ${plural(item.realizedCount, 'já confirmada', 'já confirmadas')}`}
                      .
                    </>
                  }
                  value={
                    item.amountMode === 'RANGE' ? (
                      <span className={cn(item.type === 'INCOME' && 'text-income')}>
                        {item.type === 'INCOME' && '+'}
                        <Money plain cents={item.minCents ?? 0} /> a{' '}
                        <Money plain cents={item.maxCents ?? 0} />
                      </span>
                    ) : (
                      <PlannedMoney
                        plain
                        cents={item.amountCents ?? estimateOf(item.id)}
                        signed={item.type === 'INCOME' ? 'INCOME' : undefined}
                      />
                    )
                  }
                />

                {ws.canEdit && (
                  <div className="text-foreground flex flex-wrap gap-x-6 text-sm">
                    <button
                      type="button"
                      className="lk"
                      onClick={() => {
                        setEditing(item);
                        setSheetOpen(true);
                      }}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="lk"
                      onClick={async () => {
                        try {
                          await pause.mutateAsync({ id: item.id, active: !item.active });
                        } catch (err) {
                          report(err);
                        }
                      }}
                    >
                      {item.active ? 'Pausar' : 'Retomar'}
                    </button>
                    <button
                      type="button"
                      className="lk text-danger"
                      onClick={() => setDeleting(item)}
                    >
                      Apagar
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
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

/**
 * Previsto contra realizado (UC-088). A diferença é dita em palavra, e não em
 * cor: receber mais que o previsto é bom, gastar mais é ruim, e o mesmo "+"
 * significaria as duas coisas.
 */
function Comparison({ data }: { data: PlannedVsActual }) {
  const { totals } = data;

  const difference = (row: PlannedVsActual['rows'][number]) => {
    if (row.realized === 0) return '–';
    // Aconteceu sem ter estimativa: a "diferença" seria o valor inteiro.
    if (row.realizedPlannedCents === 0) return 'sem estimativa';
    if (row.differenceCents === 0) return 'no previsto';
    return (
      <>
        <Money plain cents={Math.abs(row.differenceCents)} /> a{' '}
        {row.differenceCents > 0 ? 'mais' : 'menos'}
      </>
    );
  };
  const pending = (row: PlannedVsActual['rows'][number]) => (
    <>
      {row.pending > 0 && (
        <>
          {row.pendingCents !== 0 && 'falta '}
          <PlannedMoney plain cents={row.pendingCents} />
        </>
      )}
      {row.pending > 0 && row.skipped > 0 && ', '}
      {row.skipped > 0 && (
        <>
          <PlannedMoney plain cents={row.skippedCents} /> não ocorreu
        </>
      )}
      {row.pending === 0 && row.skipped === 0 && '–'}
    </>
  );

  return (
    <>
      <p className="text-muted-foreground text-sm">
        De {formatDate(data.from)} a {formatDate(data.to)}, o seu mês financeiro.
      </p>

      <table className="hidden w-full md:table">
        <thead>
          <tr className="border-foreground border-b-2 text-left font-[650]">
            <th className="py-2">
              <span className="sr-only">Previsto</span>
            </th>
            <th className="py-2 pl-6 text-right">Planejado</th>
            <th className="py-2 pl-6 text-right">Realizado</th>
            <th className="py-2 pl-6 text-right">Diferença</th>
            <th className="py-2 pl-6 text-right">Ficou de fora</th>
          </tr>
        </thead>
        <tbody>
          {data.rows.map((row) => (
            <tr key={row.plannedItemId}>
              <th scope="row" className="py-2 text-left font-normal">
                {row.itemName}
                <span className="text-muted-foreground block text-sm">{row.categoryName}</span>
              </th>
              <td className="py-2 pl-6 text-right">
                <PlannedMoney
                  plain
                  cents={row.plannedCents}
                  signed={row.type === 'INCOME' ? 'INCOME' : undefined}
                />
              </td>
              <td className="py-2 pl-6 text-right font-bold">
                {row.realized > 0 ? <Money plain cents={row.actualCents} /> : '–'}
              </td>
              <td className="py-2 pl-6 text-right">{difference(row)}</td>
              <td className="text-muted-foreground py-2 pl-6 text-right">{pending(row)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {(
            [
              [
                'Entradas',
                'INCOME',
                totals.plannedIncomeCents,
                totals.actualIncomeCents,
                totals.pendingIncomeCents,
              ],
              [
                'Saídas',
                'EXPENSE',
                totals.plannedExpenseCents,
                totals.actualExpenseCents,
                totals.pendingExpenseCents,
              ],
            ] as const
          ).map(([label, type, planned, actual, left], index) => (
            <tr key={label} className={cn(index === 0 && 'border-foreground border-t-2')}>
              <th scope="row" className="py-2 text-left font-bold">
                {label}
              </th>
              <td className="py-2 pl-6 text-right">
                <Money plain cents={planned} signed={type} />
              </td>
              <td className="py-2 pl-6 text-right font-bold">
                <Money plain cents={actual} signed={type} />
              </td>
              {/* A diferença fica vazia no pé: somar diferenças de linhas que
                  ainda têm pendência daria um número que não significa nada. */}
              <td />
              <td className="text-muted-foreground py-2 pl-6 text-right">
                {left > 0 && (
                  <>
                    falta <Money plain cents={left} />
                  </>
                )}
              </td>
            </tr>
          ))}
        </tfoot>
      </table>

      <ul className="md:hidden">
        {data.rows.map((row) => (
          <li key={row.plannedItemId}>
            <Line
              className="py-2.5"
              name={row.itemName}
              note={
                <>
                  previsto <PlannedMoney plain cents={row.plannedCents} />
                  {row.realized > 0 && <>; {difference(row)}</>}
                  {(row.pending > 0 || row.skipped > 0) && <>; {pending(row)}</>}
                </>
              }
              value={
                row.realized > 0 ? (
                  <Money
                    plain
                    cents={row.actualCents}
                    signed={row.type === 'INCOME' ? 'INCOME' : undefined}
                    className="font-bold"
                  />
                ) : (
                  <span className="text-muted-foreground">nada ainda</span>
                )
              }
            />
          </li>
        ))}
      </ul>
    </>
  );
}
