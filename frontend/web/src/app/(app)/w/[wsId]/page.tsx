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
 *
 * REDESENHO: eram dez cartões de peso idêntico empilhados, e a tela não tinha
 * primeiro lugar nenhum — o patrimônio, que é a resposta à pergunta que faz a
 * pessoa abrir o aplicativo, estava do mesmo tamanho que o rodapé "4 categorias
 * com gasto no período". Agora os quatro números do mês estão juntos num bloco
 * de abertura, com o patrimônio maior que os outros três, e o resto vem depois
 * em pares. Nenhum dado saiu da tela; o que mudou foi a ordem de leitura.
 */

import Link from 'next/link';
import { parseAsString, useQueryStates } from 'nuqs';
import { TrendingDown } from 'lucide-react';
import { useWorkspace } from '@/providers/workspace-provider';
import { useSummary } from '@/features/reports/api';
import { CategoryBars } from '@/features/reports/category-bars';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardDescription, CardHeader, CardTitle, cardLinkClass } from '@/components/ui/card';
import { MonthNav } from '@/components/ui/month-nav';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { Skeleton, SkeletonRows, SkeletonStat } from '@/components/ui/skeleton';
import { Stat } from '@/components/ui/stat';
import {
  NATURE_LABEL,
  currentMonth,
  formatCents,
  formatDate,
  formatDayMonth,
  formatMonthLong,
  formatMonthShort,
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
    <div className="space-y-5">
      <PageHeader
        title={ws.name}
        description={data ? formatMonthLong(data.month) : 'Carregando…'}
        actions={<MonthNav month={mes} onChange={(m) => void setState({ mes: m })} />}
      />

      {summary.isPending && (
        <>
          <p className="sr-only" role="status">
            Montando o painel…
          </p>
          <Card>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <SkeletonStat key={i} />
              ))}
            </div>
          </Card>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <Skeleton className="mb-4 h-5 w-32" />
              <SkeletonRows rows={5} />
            </Card>
            <Card>
              <Skeleton className="mb-4 h-5 w-28" />
              <SkeletonRows rows={4} />
            </Card>
          </div>
        </>
      )}

      {data && (
        <>
          {data.firstNegativeMonth && (
            <Alert tone="error" icon={false}>
              <span className="flex items-start gap-2.5">
                <TrendingDown className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  Seu saldo previsto fica negativo em{' '}
                  <strong>{formatMonthLong(data.firstNegativeMonth)}</strong>.{' '}
                  <Link href={`${base}/previsao`} className="font-medium underline">
                    Ver a previsão
                  </Link>
                  .
                </span>
              </span>
            </Alert>
          )}

          {/* ------------------------------------------ os quatro do mês */}
          <Card flush>
            {/* `divide-x` só a partir de `lg`: em duas colunas os traços
                verticais cortariam a segunda linha no lugar errado, e no
                celular, empilhado, a divisão é horizontal. */}
            <div className="divide-border grid divide-y sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
              <div className="p-5">
                <Stat
                  label="Patrimônio"
                  value={formatCents(data.netWorthCents)}
                  size="lg"
                  tone="auto"
                  negative={data.netWorthCents < 0}
                  hint={`Projetado ${formatCents(data.projectedNetWorthCents)}`}
                />
              </div>
              <div className="p-5">
                <Stat
                  label="Entrou no mês"
                  value={formatCents(data.incomeCents)}
                  tone="income"
                  hint={`Previsto ${formatCents(data.plannedIncomeCents)}`}
                />
              </div>
              <div className="p-5">
                <Stat
                  label="Saiu no mês"
                  value={formatCents(data.expenseCents)}
                  tone="expense"
                  hint={`Previsto ${formatCents(data.plannedExpenseCents)}`}
                />
              </div>
              <div className="p-5">
                <Stat
                  label="Sobrou no mês"
                  value={formatCents(data.leftoverCents)}
                  tone={data.leftoverCents < 0 ? 'expense' : 'income'}
                  /* O recorte real, e não "setembro": com `monthStartDay`
                     diferente de 1 ele não coincide com o mês do calendário, e
                     esta é a única pista que o usuário tem disso. */
                  hint={`${formatDate(data.period.from)} a ${formatDate(data.period.to)}`}
                />
              </div>
            </div>

            <InOutBar incomeCents={data.incomeCents} expenseCents={data.expenseCents} />
          </Card>

          <div className="grid items-start gap-4 lg:grid-cols-3">
            {/* ------------------------------------------- onde o dinheiro foi */}
            <Card className="lg:col-span-2">
              <CardHeader
                action={
                  <Link href={`${base}/relatorios`} className={cardLinkClass}>
                    Ver tudo
                  </Link>
                }
              >
                <CardTitle>Para onde foi</CardTitle>
              </CardHeader>
              <CategoryBars slices={data.byCategory} totalCents={data.expenseCents} limit={6} />
            </Card>

            {/* ------------------------------------------- fixas × variáveis */}
            <Card>
              <CardHeader>
                <CardTitle>Fixo e escolha</CardTitle>
                <CardDescription className="mt-0.5">
                  O que já estava contratado e o que foi decisão sua.
                </CardDescription>
              </CardHeader>

              <dl className="space-y-2.5 text-sm">
                {data.byNature.map((n) => (
                  <div
                    key={n.nature ?? 'sem'}
                    className="flex items-baseline justify-between gap-2"
                  >
                    <dt className="truncate">
                      {n.nature ? NATURE_LABEL[n.nature] : 'Sem classificação'}
                    </dt>
                    <dd className="shrink-0 tabular-nums">
                      {formatCents(n.amountCents)}
                      <span className="text-muted-foreground ml-2">{n.percent}%</span>
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="border-border mt-4 space-y-2.5 border-t pt-4 text-sm">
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

          <div className="grid items-start gap-4 lg:grid-cols-2">
            {/* --------------------------------------------- o que ainda vem */}
            <Card>
              <CardHeader
                action={
                  <Link href={`${base}/planejamento`} className={cardLinkClass}>
                    Planejamento
                  </Link>
                }
              >
                <CardTitle>Ainda vem neste mês</CardTitle>
              </CardHeader>

              {data.upcoming.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  Nada pendente no período. Tudo que estava previsto já foi confirmado.
                </p>
              ) : (
                <ul className="-mx-2 text-sm">
                  {data.upcoming.map((item) => (
                    <li
                      key={`${item.plannedItemId}-${item.date}`}
                      className="flex items-baseline justify-between gap-3 rounded-md px-2 py-1.5"
                    >
                      <span className="min-w-0 truncate">
                        <span className="text-muted-foreground mr-2.5 tabular-nums">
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
              <CardHeader
                action={
                  <Link href={`${base}/orcamentos`} className={cardLinkClass}>
                    Ajustar
                  </Link>
                }
              >
                <CardTitle>Orçamentos</CardTitle>
              </CardHeader>

              {data.budgets.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  Nenhum limite definido. Defina um e o Fina avisa antes de estourar.
                </p>
              ) : (
                <ul className="space-y-3.5 text-sm">
                  {data.budgets.slice(0, 5).map((b) => (
                    <li key={b.id}>
                      <div className="mb-1.5 flex items-baseline justify-between gap-2">
                        <span className="truncate">{b.categoryName}</span>
                        <span className="text-muted-foreground shrink-0 tabular-nums">
                          <span className="text-foreground">{formatCents(b.spentCents)}</span> /{' '}
                          {formatCents(b.limitCents)}
                          {b.percent >= 80 && (
                            <Badge tone={b.percent >= 100 ? 'expense' : 'warning'} className="ml-2">
                              {b.percent}%
                            </Badge>
                          )}
                        </span>
                      </div>
                      <Progress percent={b.percent} tone="budget" label={b.categoryName} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-2">
            {/* ------------------------------------------------------ metas */}
            <Card>
              <CardHeader
                action={
                  <Link href={`${base}/metas`} className={cardLinkClass}>
                    Ver todas
                  </Link>
                }
              >
                <CardTitle>Metas</CardTitle>
              </CardHeader>

              {data.goals.length === 0 ? (
                <p className="text-muted-foreground text-sm">Nenhuma meta aberta no momento.</p>
              ) : (
                <ul className="space-y-3.5 text-sm">
                  {data.goals.slice(0, 4).map((g) => (
                    <li key={g.id}>
                      <div className="mb-1.5 flex items-baseline justify-between gap-2">
                        <span className="truncate">{g.name}</span>
                        <span className="text-muted-foreground shrink-0 tabular-nums">
                          <span className="text-foreground">{formatCents(g.accumulatedCents)}</span>{' '}
                          / {formatCents(g.targetCents)}
                        </span>
                      </div>
                      <Progress percent={g.progressPercent} label={g.name} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* -------------------------------------- plano de poupança */}
            <Card>
              <CardHeader
                action={
                  <Link href={`${base}/previsao`} className={cardLinkClass}>
                    Previsão
                  </Link>
                }
              >
                <CardTitle>Plano de poupança</CardTitle>
              </CardHeader>

              {data.savingsMonths.every((m) => m.targetCents === 0) ? (
                <p className="text-muted-foreground text-sm">
                  Nenhum plano definido. Diga quanto quer guardar por mês.
                </p>
              ) : (
                <ul className="space-y-3 text-sm">
                  {data.savingsMonths.slice(0, 4).map((m) => (
                    <li key={m.month} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        {formatMonthLong(m.month)}
                        {m.shortfallCents > 0 && (
                          <Badge tone="warning">falta {formatCents(m.shortfallCents)}</Badge>
                        )}
                      </span>
                      <span className="text-muted-foreground shrink-0 tabular-nums">
                        <span className="text-foreground">{formatCents(m.coveredCents)}</span> de{' '}
                        {formatCents(m.targetCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <UpcomingMonths months={data.forecastMonths} />

          <p className="text-muted-foreground text-xs">
            {plural(data.byCategory.length, 'categoria com gasto', 'categorias com gasto')} no
            período.
          </p>
        </>
      )}
    </div>
  );
}

/**
 * Quanto do que entrou já saiu.
 *
 * O trilho inteiro é a receita do período e o preenchimento é a despesa. A
 * primeira versão desta faixa dividia a largura entre entrada e saída, cada
 * uma proporcional à SOMA das duas — e aí a faixa mostrava 26% de vermelho
 * enquanto a frase embaixo dizia "você gastou 36% do que entrou". As duas
 * estavam certas para contas diferentes, o que é a pior forma de estar errado
 * num painel. Agora a barra e a frase respondem à mesma pergunta.
 *
 * Passar de 100% não transborda: a barra fica cheia e muda de recado, porque
 * uma barra que sai da caixa não diz "gastei 140%", diz que a tela quebrou.
 */
function InOutBar({ incomeCents, expenseCents }: { incomeCents: number; expenseCents: number }) {
  if (incomeCents === 0 && expenseCents === 0) return null;

  const spentPercent = incomeCents > 0 ? Math.round((expenseCents * 100) / incomeCents) : 100;
  const over = expenseCents > incomeCents;

  return (
    <div className="border-border border-t px-5 py-4">
      <Progress
        percent={spentPercent}
        tone={over ? 'expense' : spentPercent >= 80 ? 'warning' : 'income'}
        label="Parte da receita do período que já foi gasta"
      />
      <p className="text-muted-foreground mt-2 text-xs">
        {incomeCents === 0
          ? 'Nada entrou neste período.'
          : over
            ? `Saiu ${formatCents(expenseCents - incomeCents)} a mais do que entrou neste período.`
            : `Você gastou ${spentPercent}% do que entrou.`}
      </p>
    </div>
  );
}

/**
 * A sobra prevista dos próximos meses.
 *
 * Era uma tabela de três colunas de números. Números em coluna respondem
 * "quanto", mas a pergunta aqui é "está melhorando ou piorando?", e essa só se
 * responde comparando os valores entre si — que é trabalho para o olho, não
 * para a leitura. A barra faz essa comparação; os números continuam ao lado,
 * porque a resposta exata também importa na hora de decidir.
 *
 * Continua sendo uma `<table>` com cabeçalho: a barra é decoração sobre dados
 * que seguem tabulares para quem navega por leitor de tela.
 */
function UpcomingMonths({
  months,
}: {
  months: ReadonlyArray<{ month: string; leftoverCents: number; closingBalanceCents: number }>;
}) {
  // A escala é o maior valor ABSOLUTO: um mês de −2.000 precisa de uma barra
  // tão longa quanto um de +2.000, senão o mês ruim parece pequeno.
  const scale = Math.max(1, ...months.map((m) => Math.abs(m.leftoverCents)));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Próximos meses</CardTitle>
        <CardDescription className="mt-0.5">
          A sobra prevista, mês a mês, no cenário esperado.
        </CardDescription>
      </CardHeader>

      {/* Sem rolagem lateral no celular: a coluna da barra é a mais larga e é
          a única decorativa, então some abaixo de `sm`. Com ela, a tabela
          pedia 544px numa tela de 390 e os dois valores ficavam fora da vista
          — quem olha no celular via barras sem números. */}
      <div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-border border-b">
              <th className="eyebrow pb-2 text-left">Mês</th>
              <th className="eyebrow pb-2 text-right sm:text-left">Sobra</th>
              <th className="eyebrow pb-2 text-right">Saldo final</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => {
              const negative = m.leftoverCents < 0;
              const width = Math.max(2, Math.round((Math.abs(m.leftoverCents) * 100) / scale));

              return (
                <tr key={m.month} className="border-border border-b last:border-0">
                  <td className="text-muted-foreground py-2.5 pr-4 whitespace-nowrap">
                    {formatMonthShort(m.month)}
                  </td>
                  <td className="py-2.5 pr-4 sm:w-full sm:pr-6">
                    <div className="flex items-center gap-3">
                      <div className="bg-muted hidden h-2 min-w-24 flex-1 overflow-hidden rounded-full sm:block">
                        <div
                          className={cn(
                            'h-full rounded-full',
                            negative ? 'bg-expense' : 'bg-income',
                          )}
                          style={{ width: `${width}%` }}
                        />
                      </div>
                      <span
                        className={cn(
                          'flex-1 text-right tabular-nums sm:w-28 sm:flex-none',
                          negative && 'text-expense',
                        )}
                      >
                        {formatCents(m.leftoverCents)}
                      </span>
                    </div>
                  </td>
                  <td
                    className={cn(
                      'py-2.5 text-right font-medium tabular-nums whitespace-nowrap',
                      m.closingBalanceCents < 0 && 'text-expense',
                    )}
                  >
                    {formatCents(m.closingBalanceCents)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
