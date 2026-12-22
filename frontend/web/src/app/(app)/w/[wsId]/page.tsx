'use client';

/**
 * UC-117 — o Início.
 *
 * ETAPA 12 (repaginação, no formato dos apps de banco). A ordem é a das
 * perguntas de quem abre o app:
 *
 *   1. quanto eu tenho?            → o cabeçalho com o saldo em contas
 *   2. o que eu quero fazer agora? → a fileira de atalhos redondos
 *   3. tem algo me esperando?      → "Para você" (só aparece quando tem)
 *   4. e o cartão?                 → fatura atual e limite
 *   5. como vai o mês?             → entrou × saiu × previsto, e onde foi
 *   6. o que ainda vem?            → previstos do mês, próximos meses
 *
 * O que saiu daqui: "fixo e escolha" e "essencial × não essencial" foram
 * para Relatórios — são análise, e o Início é para o dia a dia. O plano de
 * poupança virou uma linha dentro do bloco de metas.
 *
 * Uma chamada só (`reports/summary`) traz quase tudo. Cartões, sugestões e
 * fecho do mês vêm das próprias rotas porque já existem e já têm cache.
 */

import Link from 'next/link';
import { parseAsString, useQueryStates } from 'nuqs';
import { useMe } from '@/features/auth/api';
import { CardStrip } from '@/features/home/card-strip';
import { HomeHero } from '@/features/home/home-hero';
import { Nudges } from '@/features/home/nudges';
import { QuickActions } from '@/features/home/quick-actions';
import { RecentTransactions } from '@/features/home/recent-transactions';
import { useSummary } from '@/features/reports/api';
import { CategoryBars } from '@/features/reports/category-bars';
import { useWorkspace } from '@/providers/workspace-provider';
import { Badge } from '@/components/ui/badge';
import { CategoryAvatar } from '@/components/ui/category-avatar';
import { Card, CardDescription, CardHeader, CardTitle, cardLinkClass } from '@/components/ui/card';
import { LoadError, failedToLoad } from '@/components/ui/load-error';
import { Money } from '@/components/ui/money';
import { MonthNav } from '@/components/ui/month-nav';
import { Progress } from '@/components/ui/progress';
import { SkeletonRows } from '@/components/ui/skeleton';
import { currentMonth, firstName, formatDayMonth, formatMonthShort } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { SummaryResponse } from '@fina/contracts';

function greeting(name: string | undefined): string {
  const hour = new Date().getHours();
  const hello =
    hour < 5 ? 'Boa noite' : hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  return name ? `${hello}, ${firstName(name)}` : hello;
}

export default function HomePage() {
  const ws = useWorkspace();
  const me = useMe();
  const [{ mes }, setState] = useQueryStates(
    { mes: parseAsString.withDefault(currentMonth()) },
    { history: 'replace' },
  );

  const summary = useSummary(ws.workspaceId, mes);
  const data = summary.data;
  const base = `/w/${ws.workspaceId}`;
  const atual = currentMonth();
  // Sem o resumo, os blocos que dependem dele saem da tela: um esqueleto que
  // nunca termina e um "nada pendente" diriam coisas que ninguém verificou.
  const failed = failedToLoad(summary);

  return (
    <div className="space-y-6">
      <HomeHero
        greeting={greeting(me.data?.user.name)}
        accountsHref={`${base}/contas`}
        failed={failed}
        data={
          data && {
            month: data.month,
            cashCents: data.cashCents,
            monthEndCashCents:
              data.forecastMonths.find((m) => m.month === atual)?.closingBalanceCents ?? null,
            netWorthCents: data.netWorthCents,
            incomeCents: data.incomeCents,
            expenseCents: data.expenseCents,
            leftoverCents: data.leftoverCents,
          }
        }
      />

      <LoadError queries={[summary]} what="o seu resumo" />

      <QuickActions base={base} />

      <div className="grid items-start gap-5 lg:grid-cols-3">
        {/* ---------------------------------------------- coluna principal */}
        <div className="min-w-0 space-y-5 lg:col-span-2">
          <Nudges
            wsId={ws.workspaceId}
            base={base}
            firstNegativeMonth={data?.firstNegativeMonth ?? null}
          />

          {/* No celular o cartão vem logo aqui; no desktop ele mora na coluna
              da direita. A mesma consulta, em cache: renderizar duas vezes não
              busca duas vezes. */}
          <div className="lg:hidden">
            <CardStrip wsId={ws.workspaceId} base={base} />
          </div>

          {!failed && (
            <MonthCard
              month={mes}
              onMonthChange={(m) => void setState({ mes: m })}
              data={data}
              reportsHref={`${base}/relatorios?mes=${mes}`}
            />
          )}

          {data && (
            <UpcomingMonths months={data.forecastMonths} forecastHref={`${base}/previsao`} />
          )}

          <RecentTransactions wsId={ws.workspaceId} base={base} />
        </div>

        {/* ------------------------------------------------- coluna lateral */}
        <div className="min-w-0 space-y-5">
          <div className="hidden lg:block">
            <CardStrip wsId={ws.workspaceId} base={base} />
          </div>

          {!failed && (
            <>
              <StillToCome data={data} planningHref={`${base}/planejamento`} />
              <Budgets data={data} budgetsHref={`${base}/orcamentos`} />
              <Goals data={data} goalsHref={`${base}/metas`} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ o mês

/**
 * O mês: quanto entrou e saiu contra o que estava previsto, e para onde foi.
 *
 * Cada linha é uma barra de "realizado de previsto": o trilho é o previsto e
 * o preenchimento, o realizado. Passou do previsto, a barra enche e o número
 * conta o resto — esconder o estouro seria mentir por arredondamento.
 */
function MonthCard({
  month,
  onMonthChange,
  data,
  reportsHref,
}: {
  month: string;
  onMonthChange: (month: string) => void;
  data?: SummaryResponse;
  reportsHref: string;
}) {
  return (
    <Card>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <CardTitle className="text-lg">Resumo do mês</CardTitle>
        <MonthNav month={month} onChange={onMonthChange} />
      </div>

      {!data ? (
        <SkeletonRows rows={4} />
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-2">
            <PlannedVsActual
              label="Entrou"
              actualCents={data.incomeCents}
              plannedCents={data.plannedIncomeCents}
              tone="income"
            />
            <PlannedVsActual
              label="Saiu"
              actualCents={data.expenseCents}
              plannedCents={data.plannedExpenseCents}
              tone="expense"
            />
          </div>

          <SpentSentence incomeCents={data.incomeCents} expenseCents={data.expenseCents} />

          <div className="border-border mt-5 border-t pt-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="text-[0.9375rem] font-bold">Para onde foi</h3>
              <Link href={reportsHref} className={cardLinkClass}>
                Relatórios
              </Link>
            </div>
            <CategoryBars slices={data.byCategory} totalCents={data.expenseCents} limit={5} />
          </div>
        </>
      )}
    </Card>
  );
}

function PlannedVsActual({
  label,
  actualCents,
  plannedCents,
  tone,
}: {
  label: string;
  actualCents: number;
  plannedCents: number;
  tone: 'income' | 'expense';
}) {
  const percent = plannedCents > 0 ? Math.round((actualCents * 100) / plannedCents) : 0;
  return (
    <div>
      <p className="text-muted-foreground text-[0.8125rem] font-medium">{label}</p>
      <p
        className={cn(
          'numeral mt-0.5 text-2xl font-extrabold',
          tone === 'income' ? 'text-income' : 'text-expense',
        )}
      >
        <Money cents={actualCents} />
      </p>
      {plannedCents > 0 ? (
        <>
          <Progress
            className="mt-2.5"
            percent={percent}
            tone={tone}
            label={`${label}: realizado do previsto`}
          />
          <p className="text-muted-foreground mt-1.5 text-xs">
            de <Money cents={plannedCents} /> previstos
          </p>
        </>
      ) : (
        <p className="text-muted-foreground mt-2 text-xs">Nada previsto para o mês</p>
      )}
    </div>
  );
}

/** A frase que responde "gastei quanto do que entrou?", sem barra que a contradiga. */
function SpentSentence({
  incomeCents,
  expenseCents,
}: {
  incomeCents: number;
  expenseCents: number;
}) {
  if (incomeCents === 0 && expenseCents === 0) return null;
  const percent = incomeCents > 0 ? Math.round((expenseCents * 100) / incomeCents) : null;
  const over = expenseCents > incomeCents;

  return (
    <p
      className={cn(
        'mt-5 rounded-xl px-3.5 py-2.5 text-sm',
        over ? 'bg-expense-soft text-expense' : 'bg-muted text-foreground',
      )}
    >
      {incomeCents === 0 ? (
        'Nada entrou neste período ainda.'
      ) : over ? (
        <>
          Saiu <Money cents={expenseCents - incomeCents} className="font-bold" /> a mais do que
          entrou.
        </>
      ) : (
        <>
          Você gastou <strong className="font-bold">{percent}%</strong> do que entrou.
        </>
      )}
    </p>
  );
}

// ---------------------------------------------------------- o que ainda vem

function StillToCome({ data, planningHref }: { data?: SummaryResponse; planningHref: string }) {
  return (
    <Card>
      <CardHeader
        action={
          <Link href={planningHref} className={cardLinkClass}>
            Planejamento
          </Link>
        }
      >
        <CardTitle>Ainda vem neste mês</CardTitle>
      </CardHeader>

      {!data ? (
        <SkeletonRows rows={4} />
      ) : data.upcoming.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nada pendente no período. Tudo que estava previsto já foi confirmado.
        </p>
      ) : (
        <ul className="-my-1">
          {data.upcoming.slice(0, 7).map((item) => (
            <li key={`${item.plannedItemId}-${item.date}`} className="flex items-center gap-3 py-2">
              <span className="bg-muted flex size-10 shrink-0 flex-col items-center justify-center rounded-xl leading-none">
                <span className="text-[0.9375rem] font-extrabold">{item.date.slice(8, 10)}</span>
                <span className="text-muted-foreground text-[0.625rem] font-semibold uppercase">
                  {formatDayMonth(item.date).slice(3)}
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{item.name}</span>
                {item.certainty !== 'CONFIRMED' && (
                  <span className="text-muted-foreground block text-xs">
                    {item.certainty === 'PROBABLE' ? 'provável' : 'incerto'}
                  </span>
                )}
              </span>
              {item.amountCents === 0 ? (
                // Um variável sem histórico vinha como "R$ 0,00": a tela
                // afirmava um valor que ninguém estimou.
                <span className="text-muted-foreground shrink-0 text-xs">a estimar</span>
              ) : (
                <Money
                  cents={item.amountCents}
                  signed={item.type}
                  className={cn(
                    'shrink-0 text-sm font-semibold',
                    item.type === 'INCOME' && 'text-income',
                  )}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// -------------------------------------------------------------- orçamentos

function Budgets({ data, budgetsHref }: { data?: SummaryResponse; budgetsHref: string }) {
  return (
    <Card>
      <CardHeader
        action={
          <Link href={budgetsHref} className={cardLinkClass}>
            Ajustar
          </Link>
        }
      >
        <CardTitle>Orçamentos</CardTitle>
      </CardHeader>

      {!data ? (
        <SkeletonRows rows={3} />
      ) : data.budgets.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nenhum limite definido. Defina um e o Fina avisa antes de estourar.
        </p>
      ) : (
        <ul className="space-y-4">
          {[...data.budgets]
            .sort((a, b) => b.percent - a.percent)
            .slice(0, 5)
            .map((b) => (
              <li key={b.id}>
                <div className="mb-1.5 flex items-center gap-2.5">
                  <CategoryAvatar name={b.categoryName} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                    {b.categoryName}
                  </span>
                  {b.percent >= 80 && (
                    <Badge tone={b.percent >= 100 ? 'expense' : 'warning'}>{b.percent}%</Badge>
                  )}
                </div>
                <Progress percent={b.percent} tone="budget" label={b.categoryName} />
                <p className="text-muted-foreground mt-1.5 text-xs">
                  <Money cents={b.spentCents} className="text-foreground font-semibold" /> de{' '}
                  <Money cents={b.limitCents} />
                </p>
              </li>
            ))}
        </ul>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------- metas

function Goals({ data, goalsHref }: { data?: SummaryResponse; goalsHref: string }) {
  const plan = data?.savingsMonths[0];
  const hasPlan = data ? data.savingsMonths.some((m) => m.targetCents > 0) : false;

  return (
    <Card>
      <CardHeader
        action={
          <Link href={goalsHref} className={cardLinkClass}>
            Ver todas
          </Link>
        }
      >
        <CardTitle>Metas</CardTitle>
      </CardHeader>

      {!data ? (
        <SkeletonRows rows={3} />
      ) : (
        <>
          {data.goals.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nenhuma meta aberta no momento.</p>
          ) : (
            <ul className="space-y-4">
              {data.goals.slice(0, 3).map((g) => (
                <li key={g.id}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-semibold">{g.name}</span>
                    <span className="text-muted-foreground shrink-0 text-xs font-semibold">
                      {g.progressPercent}%
                    </span>
                  </div>
                  <Progress percent={g.progressPercent} label={g.name} />
                  <p className="text-muted-foreground mt-1.5 text-xs">
                    <Money cents={g.accumulatedCents} className="text-foreground font-semibold" />{' '}
                    de <Money cents={g.targetCents} />
                  </p>
                </li>
              ))}
            </ul>
          )}

          {hasPlan && plan && (
            <div className="border-border mt-5 border-t pt-4">
              <p className="text-sm font-semibold">Plano de poupança</p>
              <p className="text-muted-foreground mt-0.5 text-xs leading-5">
                {plan.shortfallCents > 0 ? (
                  <>
                    Em {formatMonthShort(plan.month)}, a sobra prevista cobre{' '}
                    <Money cents={plan.coveredCents} className="text-foreground font-semibold" /> de{' '}
                    <Money cents={plan.targetCents} />.{' '}
                    <span className="text-warning font-semibold">
                      Faltam <Money cents={plan.shortfallCents} />.
                    </span>
                  </>
                ) : (
                  <>
                    Em {formatMonthShort(plan.month)} a sobra prevista cobre os{' '}
                    <Money cents={plan.targetCents} className="text-foreground font-semibold" /> que
                    você quer guardar.
                  </>
                )}
              </p>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

// ------------------------------------------------------------ próximos meses

/**
 * A sobra prevista dos próximos meses e o saldo em contas com que cada um
 * termina — na mesma base do número grande do topo.
 *
 * A barra compara os meses entre si ("está melhorando ou piorando?"); os
 * números continuam ao lado porque a resposta exata importa na hora de
 * decidir. A escala é o maior valor ABSOLUTO: um mês de −2.000 precisa de uma
 * barra tão longa quanto um de +2.000.
 */
function UpcomingMonths({
  months,
  forecastHref,
}: {
  months: SummaryResponse['forecastMonths'];
  forecastHref: string;
}) {
  if (months.length === 0) return null;
  const scale = Math.max(1, ...months.map((m) => Math.abs(m.leftoverCents)));

  return (
    <Card>
      <CardHeader
        action={
          <Link href={forecastHref} className={cardLinkClass}>
            Previsão
          </Link>
        }
      >
        <CardTitle>Próximos meses</CardTitle>
        <CardDescription className="mt-0.5">
          Quanto sobra em cada mês e com quanto as contas terminam, no cenário esperado.
        </CardDescription>
      </CardHeader>

      <table className="w-full text-sm">
        <thead className="sr-only">
          <tr>
            <th>Mês</th>
            <th>Sobra</th>
            <th>Saldo em contas no fim do mês</th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => {
            const negative = m.leftoverCents < 0;
            const width = Math.max(3, Math.round((Math.abs(m.leftoverCents) * 100) / scale));
            return (
              <tr key={m.month} className="border-border border-b last:border-0">
                <td className="text-muted-foreground w-14 py-3 pr-3 font-semibold whitespace-nowrap capitalize">
                  {formatMonthShort(m.month)}
                </td>
                <td className="py-3 pr-4">
                  <div className="flex items-center gap-3">
                    <div className="bg-muted hidden h-2 min-w-16 flex-1 overflow-hidden rounded-full sm:block">
                      <div
                        className={cn(
                          'h-full rounded-full',
                          negative ? 'bg-expense-vivid' : 'bg-income-vivid',
                        )}
                        style={{ width: `${width}%` }}
                      />
                    </div>
                    <Money
                      cents={m.leftoverCents}
                      className={cn(
                        'flex-1 text-right font-semibold sm:w-28 sm:flex-none',
                        negative ? 'text-expense' : 'text-income',
                      )}
                    />
                  </div>
                </td>
                <td className="py-3 text-right whitespace-nowrap">
                  <Money
                    cents={m.closingBalanceCents}
                    className={cn('font-bold', m.closingBalanceCents < 0 && 'text-expense')}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
