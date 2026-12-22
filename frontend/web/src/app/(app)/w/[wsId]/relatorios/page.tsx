'use client';

/**
 * UC-118 a UC-122 — os relatórios.
 *
 * O botão de exportar é um `<a href>`, não um `fetch`: o browser precisa
 * receber o `Content-Disposition` do servidor para baixar o arquivo. Um fetch
 * traria o CSV para a memória do JavaScript sem nunca virar arquivo no disco.
 *
 * O link carrega os MESMOS parâmetros que a tela está mostrando (UC-122):
 * exportar tem que devolver o que se está vendo, não o relatório padrão.
 *
 * ETAPA 11 — "O QUE MUDOU" VIROU A PRIMEIRA ABA, E O PADRÃO.
 *
 * Mudança deliberada de comportamento. As quatro abas anteriores respondem
 * "quanto gastei em X", e essa é uma pergunta cuja resposta a pessoa já sabe
 * de cabeça, com erro de uns 20%. A pergunta que leva alguém a abrir um
 * aplicativo de finanças é "por que este mês foi pior?", e nenhuma das abas
 * respondia: ordenadas por VALOR, o aluguel lidera todo mês e não informa
 * nada, porque ele é igual todo mês.
 *
 * As outras quatro continuam a um clique de distância.
 */

import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { ArrowLeft, Download, Equal } from 'lucide-react';
import { useWorkspace } from '@/providers/workspace-provider';
import {
  exportUrl,
  useByCategory,
  useByNature,
  useNetWorth,
  useSavingsRate,
  useVariation,
} from '@/features/reports/api';
import { CategoryBars } from '@/features/reports/category-bars';
import { VariationList } from '@/features/reports/variation-list';
import { Button, buttonClass } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Segmented } from '@/components/ui/segmented';
import { SkeletonRows } from '@/components/ui/skeleton';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { MonthNav } from '@/components/ui/month-nav';
import { LoadError, failedToLoad } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { NATURE_LABEL, currentMonth, formatDate, formatMonthShort } from '@/lib/format';
import { cn } from '@/lib/utils';

import { Money } from '@/components/ui/money';
const ABAS = ['mudou', 'categoria', 'natureza', 'patrimonio', 'poupanca'] as const;
const BASES = ['previous', 'average3'] as const;
const MESES_SERIE = 12;

export default function ReportsPage() {
  const ws = useWorkspace();
  const [{ aba, base, mes, dentro }, setState] = useQueryStates(
    {
      aba: parseAsStringLiteral(ABAS).withDefault('mudou'),
      /** Contra o que o mês é comparado na aba "O que mudou". */
      base: parseAsStringLiteral(BASES).withDefault('previous'),
      mes: parseAsString.withDefault(currentMonth()),
      /** A categoria aberta no drill-down (UC-118). */
      dentro: parseAsString,
    },
    { history: 'replace' },
  );

  const variation = useVariation(ws.workspaceId, mes, base);
  const byCategory = useByCategory(ws.workspaceId, mes, dentro ?? undefined);
  const byNature = useByNature(ws.workspaceId, mes);
  const netWorth = useNetWorth(ws.workspaceId, MESES_SERIE);
  const savings = useSavingsRate(ws.workspaceId, MESES_SERIE);

  const aberta = {
    mudou: variation,
    categoria: byCategory,
    natureza: byNature,
    patrimonio: netWorth,
    poupanca: savings,
  }[aba];

  const exportHref = () => {
    const base: Record<string, string> = { report: 'transactions', month: mes };
    if (aba === 'categoria')
      return exportUrl(ws.workspaceId, { report: 'by-category', month: mes });
    if (aba === 'natureza') return exportUrl(ws.workspaceId, { report: 'by-nature', month: mes });
    if (aba === 'patrimonio')
      return exportUrl(ws.workspaceId, { report: 'net-worth', months: String(MESES_SERIE) });
    if (aba === 'poupanca')
      return exportUrl(ws.workspaceId, { report: 'savings-rate', months: String(MESES_SERIE) });
    return exportUrl(ws.workspaceId, base);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Relatórios"
        description="Para onde o dinheiro foi, e como isso mudou ao longo do tempo."
        actions={
          /* Um link, não um botão com `fetch`: é o servidor que manda o
             `Content-Disposition`, e é ele que faz o browser baixar o arquivo
             em vez de trazer o CSV para a memória do JavaScript.

             Some na aba "O que mudou" porque o `exportQuerySchema` não tem
             esse relatório. Um botão que baixasse o relatório POR CATEGORIA
             dizendo "Exportar CSV" numa tela de variação entregaria um
             arquivo diferente do que está na tela — e ninguém conferiria. */
          aba !== 'mudou' && (
            <a href={exportHref()} download className={buttonClass({ variant: 'outline' })}>
              <Download aria-hidden />
              Exportar CSV
            </a>
          )
        }
      />

      {/* As cinco abas não cabem num celular: elas rolam de lado, em vez de
          alargar a página inteira. */}
      <nav
        className="scrollbar-none -mx-4 overflow-x-auto px-4 md:mx-0 md:px-0"
        aria-label="Relatórios"
      >
        <div className="border-border flex min-w-max gap-1 border-b">
          {(
            [
              ['mudou', 'O que mudou'],
              ['categoria', 'Por categoria'],
              ['natureza', 'Fixo e escolha'],
              ['patrimonio', 'Patrimônio'],
              ['poupanca', 'Quanto guardei'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => void setState({ aba: id, dentro: null })}
              className={cn(
                '-mb-px rounded-t-md border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors',
                aba === id
                  ? 'border-primary text-primary font-medium'
                  : 'text-muted-foreground hover:text-foreground border-transparent',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </nav>

      {(aba === 'mudou' || aba === 'categoria' || aba === 'natureza') && (
        <MonthNav month={mes} onChange={(m) => void setState({ mes: m })} />
      )}

      <LoadError queries={[aberta]} what="este relatório" />

      {aba === 'mudou' && !failedToLoad(variation) && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>O que mudou</CardTitle>
              <CardDescription className="mt-1">
                {variation.data
                  ? base === 'previous'
                    ? `Despesas de ${formatMonthShort(mes)} comparadas com ${formatMonthShort(variation.data.baselineLabel)}.`
                    : 'Despesas comparadas com a média dos três meses anteriores.'
                  : 'Carregando a comparação…'}
              </CardDescription>
            </div>

            <Segmented
              label="Comparar com"
              size="sm"
              value={base}
              onChange={(value) => void setState({ base: value })}
              options={[
                { value: 'previous', label: 'Mês anterior' },
                {
                  value: 'average3',
                  label: 'Média de 3 meses',
                  title: 'Melhor quando o mês anterior foi ele mesmo atípico',
                },
              ]}
            />
          </div>

          {variation.isPending && !variation.data ? (
            <SkeletonRows rows={5} />
          ) : !variation.data || variation.data.categories.length === 0 ? (
            /* Lista vazia aqui é boa notícia, e precisa ser dita como tal:
               "nada mudou" é diferente de "não há dados". */
            <EmptyState
              icon={Equal}
              title="Nada mudou de forma relevante"
              description={
                <>
                  As suas despesas de {formatMonthShort(mes)} ficaram próximas da base, sem variação
                  acima de <Money cents={500} currency={ws.currency} /> em nenhuma categoria.
                </>
              }
            />
          ) : (
            <>
              <div className="border-border flex flex-wrap items-baseline justify-between gap-2 border-b pb-3">
                <span className="text-sm">
                  No total:{' '}
                  <strong
                    className={cn(
                      'font-mono tabular-nums',
                      variation.data.deltaCents > 0 ? 'text-expense' : 'text-income',
                    )}
                  >
                    {variation.data.deltaCents > 0 ? '+' : '−'}
                    <Money cents={Math.abs(variation.data.deltaCents)} currency={ws.currency} />
                  </strong>
                  {variation.data.percent !== null &&
                    ` (${variation.data.percent > 0 ? '+' : ''}${variation.data.percent}%)`}
                </span>
                <span className="text-muted-foreground text-xs">
                  <Money cents={variation.data.baselineTotalCents} currency={ws.currency} /> →{' '}
                  <Money cents={variation.data.currentTotalCents} currency={ws.currency} />
                </span>
              </div>

              <VariationList categories={variation.data.categories} currency={ws.currency} />
            </>
          )}
        </Card>
      )}

      {aba === 'categoria' && byCategory.data && (
        <Card>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <CardTitle>{dentro ? 'Dentro da categoria' : 'Despesas por categoria'}</CardTitle>
              <CardDescription className="mt-1">
                <Money cents={byCategory.data.totalCents} /> no período.
              </CardDescription>
            </div>
            {dentro && (
              <Button size="sm" variant="ghost" onClick={() => void setState({ dentro: null })}>
                <ArrowLeft className="mr-2 size-4" aria-hidden />
                Voltar
              </Button>
            )}
          </div>

          <div className="mt-4">
            <CategoryBars
              slices={byCategory.data.slices}
              totalCents={byCategory.data.totalCents}
              limit={20}
              onDrillDown={dentro ? undefined : (id) => void setState({ dentro: id })}
            />
          </div>

          {byCategory.data.topTransactions.length > 0 && (
            <div className="border-border mt-6 border-t pt-4">
              <h3 className="text-sm font-medium">Maiores despesas do período</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {byCategory.data.topTransactions.map((t) => (
                  <li key={t.id} className="flex items-baseline justify-between gap-3">
                    <span className="truncate">
                      {/* `formatDate`, e não `t.date`: a API entrega a data de
                          negócio como `YYYY-MM-DD`, e ela estava indo crua
                          para a tela — "2026-09-10" no meio de uma lista em
                          português. */}
                      <span className="text-muted-foreground mr-2.5 tabular-nums">
                        {formatDate(t.date)}
                      </span>
                      {t.description}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      <Money cents={t.amountCents} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      {aba === 'natureza' && byNature.data && (
        <Card>
          <CardTitle>Fixo, variável e eventual</CardTitle>
          <CardDescription className="mt-1">
            <Money cents={byNature.data.totalCents} /> no período.
          </CardDescription>

          <dl className="mt-4 space-y-2 text-sm">
            {byNature.data.byNature.map((n) => (
              <div key={n.nature ?? 'sem'} className="flex items-baseline justify-between">
                <dt>{n.nature ? NATURE_LABEL[n.nature] : 'Sem classificação'}</dt>
                <dd className="tabular-nums">
                  <Money cents={n.amountCents} />
                  <span className="text-muted-foreground ml-2">{n.percent}%</span>
                </dd>
              </div>
            ))}
          </dl>

          <div className="border-border mt-4 border-t pt-4 text-sm">
            <div className="flex items-baseline justify-between">
              <span>Essencial</span>
              <span className="tabular-nums">
                <Money cents={byNature.data.essential.amountCents} />
                <span className="text-muted-foreground ml-2">
                  {byNature.data.essential.percent}%
                </span>
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-muted-foreground">Não essencial</span>
              <span className="tabular-nums">
                <Money cents={byNature.data.nonEssential.amountCents} />
                <span className="text-muted-foreground ml-2">
                  {byNature.data.nonEssential.percent}%
                </span>
              </span>
            </div>
          </div>
        </Card>
      )}

      {aba === 'patrimonio' && netWorth.data && (
        <Card flush>
          <div className="p-6 pb-0">
            <CardTitle>Patrimônio mês a mês</CardTitle>
            <CardDescription className="mt-1">
              {netWorth.data.changeCents >= 0 ? 'Cresceu ' : 'Caiu '}
              <Money cents={Math.abs(netWorth.data.changeCents)} /> no período.
            </CardDescription>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[24rem] text-sm">
              <thead className="border-border text-muted-foreground border-b text-left">
                <tr>
                  <th className="px-6 py-3 font-medium">Mês</th>
                  <th className="px-6 py-3 text-right font-medium">Patrimônio</th>
                </tr>
              </thead>
              <tbody>
                {netWorth.data.points.map((p) => (
                  <tr key={p.month} className="border-border border-b last:border-0">
                    <td className="px-6 py-2.5">{formatMonthShort(p.month)}</td>
                    <td
                      className={cn(
                        'px-6 py-2.5 text-right tabular-nums',
                        p.netWorthCents < 0 && 'text-expense',
                      )}
                    >
                      <Money cents={p.netWorthCents} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {aba === 'poupanca' && savings.data && (
        <Card flush>
          <div className="p-6 pb-0">
            <CardTitle>Quanto você guardou</CardTitle>
            <CardDescription className="mt-1">
              {savings.data.averagePercent === null
                ? 'Sem renda registrada no período.'
                : `Média de ${savings.data.averagePercent}% do que entrou.`}
            </CardDescription>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead className="border-border text-muted-foreground border-b text-left">
                <tr>
                  <th className="px-6 py-3 font-medium">Mês</th>
                  <th className="px-6 py-3 text-right font-medium">Entrou</th>
                  <th className="px-6 py-3 text-right font-medium">Saiu</th>
                  <th className="px-6 py-3 text-right font-medium">Guardou</th>
                  <th className="px-6 py-3 text-right font-medium">Taxa</th>
                </tr>
              </thead>
              <tbody>
                {savings.data.points.map((p) => (
                  <tr key={p.month} className="border-border border-b last:border-0">
                    <td className="px-6 py-2.5">{formatMonthShort(p.month)}</td>
                    <td className="text-income px-6 py-2.5 text-right tabular-nums">
                      <Money cents={p.incomeCents} />
                    </td>
                    <td className="text-expense px-6 py-2.5 text-right tabular-nums">
                      <Money cents={p.expenseCents} />
                    </td>
                    <td
                      className={cn(
                        'px-6 py-2.5 text-right tabular-nums',
                        p.savedCents < 0 && 'text-expense',
                      )}
                    >
                      <Money cents={p.savedCents} />
                    </td>
                    <td
                      className={cn(
                        'px-6 py-2.5 text-right font-medium tabular-nums',
                        p.percent !== null && p.percent < 0 && 'text-expense',
                      )}
                    >
                      {/* Mês sem renda mostra travessão, não 0%: são coisas
                          diferentes, e 0% acusaria a pessoa de não ter
                          guardado num mês em que não havia o que guardar. */}
                      {p.percent === null ? '—' : `${p.percent}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
