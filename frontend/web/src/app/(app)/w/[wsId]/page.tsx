'use client';

/**
 * UC-117 — o painel.
 *
 * Uma chamada só (`reports/summary`) traz tudo. Dez requisições fariam a tela
 * aparecer em pedaços e repetiriam a mesma expansão de ocorrências no
 * servidor dez vezes.
 *
 * A ordem dos blocos é a das perguntas, não a da arquitetura: quanto eu tenho,
 * como foi o mês, o que ainda vem, onde o dinheiro foi, e o que eu prometi
 * para mim mesmo.
 */

import Link from 'next/link';
import { parseAsString, useQueryStates } from 'nuqs';
import { AlertTriangle, ChevronLeft, ChevronRight, TrendingDown } from 'lucide-react';
import { useWorkspace } from '@/providers/workspace-provider';
import { useSummary } from '@/features/reports/api';
import { CategoryBars } from '@/features/reports/category-bars';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import {
  NATURE_LABEL,
  addMonthsToKey,
  currentMonth,
  formatCents,
  formatDate,
  formatDayMonth,
  formatMonthLong,
  plural,
} from '@/lib/format';
import { cn } from '@/lib/utils';

export default function DashboardPage() {
  const ws = useWorkspace();
  const [{ mes }, setState] = useQueryStates(
    { mes: parseAsString.withDefault(currentMonth()) },
    { history: 'replace' },
  );

  const summary = useSummary(ws.workspaceId, mes);
  const data = summary.data;

  const base = `/w/${ws.workspaceId}`;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{ws.name}</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {data ? formatMonthLong(data.month) : 'Carregando…'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void setState({ mes: addMonthsToKey(mes, -1) })}
            aria-label="Mês anterior"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void setState({ mes: addMonthsToKey(mes, 1) })}
            aria-label="Mês seguinte"
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>
      </header>

      {summary.isPending && <p className="text-muted-foreground text-sm">Montando o painel…</p>}

      {data && (
        <>
          {data.firstNegativeMonth && (
            <Alert tone="error" className="flex items-start gap-2">
              <TrendingDown className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                Seu saldo previsto fica negativo em{' '}
                <strong>{formatMonthLong(data.firstNegativeMonth)}</strong>.{' '}
                <Link href={`${base}/previsao`} className="underline">
                  Ver a previsão
                </Link>
                .
              </span>
            </Alert>
          )}

          {/* ------------------------------------------------ quanto eu tenho */}
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardTitle className="text-muted-foreground text-sm font-medium">
                Patrimônio
              </CardTitle>
              <p
                className={cn(
                  'mt-1 text-2xl font-semibold tabular-nums',
                  data.netWorthCents < 0 && 'text-expense',
                )}
              >
                {formatCents(data.netWorthCents)}
              </p>
              <CardDescription className="mt-1">
                Projetado: {formatCents(data.projectedNetWorthCents)}
              </CardDescription>
            </Card>

            <Card>
              <CardTitle className="text-muted-foreground text-sm font-medium">
                Entrou no mês
              </CardTitle>
              <p className="text-income mt-1 text-2xl font-semibold tabular-nums">
                {formatCents(data.incomeCents)}
              </p>
              <CardDescription className="mt-1">
                Previsto: {formatCents(data.plannedIncomeCents)}
              </CardDescription>
            </Card>

            <Card>
              <CardTitle className="text-muted-foreground text-sm font-medium">
                Saiu no mês
              </CardTitle>
              <p className="text-expense mt-1 text-2xl font-semibold tabular-nums">
                {formatCents(data.expenseCents)}
              </p>
              <CardDescription className="mt-1">
                Previsto: {formatCents(data.plannedExpenseCents)}
              </CardDescription>
            </Card>
          </div>

          <Card className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <CardTitle>Sobrou no mês</CardTitle>
              {/* O recorte real, formatado: com `monthStartDay` diferente de 1
                  ele não coincide com o mês do calendário, e é a única pista
                  que o usuário tem disso. */}
              <CardDescription className="mt-1">
                {formatDate(data.period.from)} a {formatDate(data.period.to)}
              </CardDescription>
            </div>
            <p
              className={cn(
                'text-2xl font-semibold tabular-nums',
                data.leftoverCents < 0 ? 'text-expense' : 'text-income',
              )}
            >
              {formatCents(data.leftoverCents)}
            </p>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* ------------------------------------------- onde o dinheiro foi */}
            <Card>
              <div className="flex items-baseline justify-between gap-2">
                <CardTitle>Para onde foi</CardTitle>
                <Link
                  href={`${base}/relatorios`}
                  className="text-muted-foreground hover:text-primary text-sm"
                >
                  Ver tudo
                </Link>
              </div>
              <div className="mt-4">
                <CategoryBars slices={data.byCategory} totalCents={data.expenseCents} limit={6} />
              </div>
            </Card>

            {/* ------------------------------------------- fixas × variáveis */}
            <Card>
              <CardTitle>Fixo e escolha</CardTitle>
              <CardDescription className="mt-1">
                O que já estava contratado e o que foi decisão sua.
              </CardDescription>

              <dl className="mt-4 space-y-2 text-sm">
                {data.byNature.map((n) => (
                  <div key={n.nature ?? 'sem'} className="flex items-baseline justify-between">
                    <dt>{n.nature ? NATURE_LABEL[n.nature] : 'Sem classificação'}</dt>
                    <dd className="tabular-nums">
                      {formatCents(n.amountCents)}
                      <span className="text-muted-foreground ml-2">{n.percent}%</span>
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="border-border mt-4 space-y-2 border-t pt-4 text-sm">
                <div className="flex items-baseline justify-between">
                  <span>Essencial</span>
                  <span className="tabular-nums">{formatCents(data.essentialCents)}</span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="text-muted-foreground">Não essencial</span>
                  <span className="tabular-nums">{formatCents(data.nonEssentialCents)}</span>
                </div>
              </div>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* --------------------------------------------- o que ainda vem */}
            <Card>
              <div className="flex items-baseline justify-between gap-2">
                <CardTitle>Ainda vem neste mês</CardTitle>
                <Link
                  href={`${base}/planejamento`}
                  className="text-muted-foreground hover:text-primary text-sm"
                >
                  Planejamento
                </Link>
              </div>

              {data.upcoming.length === 0 ? (
                <p className="text-muted-foreground mt-4 text-sm">
                  Nada pendente no período. Tudo que estava previsto já foi confirmado.
                </p>
              ) : (
                <ul className="mt-4 space-y-2 text-sm">
                  {data.upcoming.map((item) => (
                    <li
                      key={`${item.plannedItemId}-${item.date}`}
                      className="flex items-baseline justify-between gap-3"
                    >
                      <span className="min-w-0 truncate">
                        <span className="text-muted-foreground mr-2 tabular-nums">
                          {formatDayMonth(item.date)}
                        </span>
                        {item.name}
                      </span>
                      <span
                        className={cn(
                          'shrink-0 tabular-nums',
                          item.type === 'INCOME' ? 'text-income' : 'text-expense',
                        )}
                      >
                        {formatCents(item.amountCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* ------------------------------------------------- orçamentos */}
            <Card>
              <div className="flex items-baseline justify-between gap-2">
                <CardTitle>Orçamentos</CardTitle>
                <Link
                  href={`${base}/orcamentos`}
                  className="text-muted-foreground hover:text-primary text-sm"
                >
                  Ajustar
                </Link>
              </div>

              {data.budgets.length === 0 ? (
                <p className="text-muted-foreground mt-4 text-sm">
                  Nenhum limite definido. Defina um e o Fina avisa antes de estourar.
                </p>
              ) : (
                <ul className="mt-4 space-y-3 text-sm">
                  {data.budgets.slice(0, 5).map((b) => (
                    <li key={b.id}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate">{b.categoryName}</span>
                        <span className="shrink-0 tabular-nums">
                          {formatCents(b.spentCents)} / {formatCents(b.limitCents)}
                          {b.percent >= 80 && (
                            <Badge tone={b.percent >= 100 ? 'expense' : 'warning'} className="ml-2">
                              {b.percent}%
                            </Badge>
                          )}
                        </span>
                      </div>
                      <div className="bg-muted mt-1 h-1.5 w-full overflow-hidden rounded-full">
                        <div
                          className={cn(
                            'h-full rounded-full',
                            b.percent >= 100
                              ? 'bg-expense'
                              : b.percent >= 80
                                ? 'bg-warning'
                                : 'bg-income',
                          )}
                          style={{ width: `${Math.min(100, b.percent)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* ------------------------------------------------------ metas */}
            <Card>
              <div className="flex items-baseline justify-between gap-2">
                <CardTitle>Metas</CardTitle>
                <Link
                  href={`${base}/metas`}
                  className="text-muted-foreground hover:text-primary text-sm"
                >
                  Ver todas
                </Link>
              </div>

              {data.goals.length === 0 ? (
                <p className="text-muted-foreground mt-4 text-sm">
                  Nenhuma meta aberta no momento.
                </p>
              ) : (
                <ul className="mt-4 space-y-3 text-sm">
                  {data.goals.slice(0, 4).map((g) => (
                    <li key={g.id}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate">{g.name}</span>
                        <span className="shrink-0 tabular-nums">
                          {formatCents(g.accumulatedCents)} / {formatCents(g.targetCents)}
                        </span>
                      </div>
                      <div className="bg-muted mt-1 h-1.5 w-full overflow-hidden rounded-full">
                        <div
                          className="bg-primary h-full rounded-full"
                          style={{ width: `${Math.min(100, g.progressPercent)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* -------------------------------------- plano de poupança */}
            <Card>
              <div className="flex items-baseline justify-between gap-2">
                <CardTitle>Plano de poupança</CardTitle>
                <Link
                  href={`${base}/previsao`}
                  className="text-muted-foreground hover:text-primary text-sm"
                >
                  Previsão
                </Link>
              </div>

              {data.savingsMonths.every((m) => m.targetCents === 0) ? (
                <p className="text-muted-foreground mt-4 text-sm">
                  Nenhum plano definido. Diga quanto quer guardar por mês.
                </p>
              ) : (
                <ul className="mt-4 space-y-2 text-sm">
                  {data.savingsMonths.slice(0, 4).map((m) => (
                    <li key={m.month} className="flex items-baseline justify-between gap-2">
                      <span className="flex items-center gap-2">
                        {m.shortfallCents > 0 && (
                          <AlertTriangle className="text-warning size-3.5 shrink-0" aria-hidden />
                        )}
                        {formatMonthLong(m.month)}
                      </span>
                      <span className="tabular-nums">
                        {formatCents(m.coveredCents)} de {formatCents(m.targetCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card>
            <CardTitle>Próximos meses</CardTitle>
            <CardDescription className="mt-1">
              A sobra prevista, mês a mês, no cenário esperado.
            </CardDescription>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[30rem] text-sm">
                <thead className="border-border text-muted-foreground border-b text-left">
                  <tr>
                    <th className="py-2 font-medium">Mês</th>
                    <th className="py-2 text-right font-medium">Sobra</th>
                    <th className="py-2 text-right font-medium">Saldo final</th>
                  </tr>
                </thead>
                <tbody>
                  {data.forecastMonths.map((m) => (
                    <tr key={m.month} className="border-border border-b last:border-0">
                      <td className="py-2">{formatMonthLong(m.month)}</td>
                      <td
                        className={cn(
                          'py-2 text-right tabular-nums',
                          m.leftoverCents < 0 && 'text-expense',
                        )}
                      >
                        {formatCents(m.leftoverCents)}
                      </td>
                      <td
                        className={cn(
                          'py-2 text-right font-medium tabular-nums',
                          m.closingBalanceCents < 0 && 'text-expense',
                        )}
                      >
                        {formatCents(m.closingBalanceCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <p className="text-muted-foreground text-xs">
            {plural(data.byCategory.length, 'categoria com gasto', 'categorias com gasto')} no
            período.
          </p>
        </>
      )}
    </div>
  );
}
