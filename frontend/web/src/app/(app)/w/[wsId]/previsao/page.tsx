'use client';

/**
 * UC-089 a UC-093, UC-105 — a previsão e o plano de poupança.
 *
 * A tela responde duas perguntas em ordem: "quanto vai sobrar" (o gráfico e a
 * tabela) e "quanto preciso guardar" (o plano). A segunda depende da primeira,
 * por isso ela vem depois e não numa aba separada — separar faria a pessoa
 * conferir a sobra numa tela e a cobrança em outra.
 *
 * ETAPA 11: entra uma terceira pergunta no meio — "e se eu fizer isto?" (o
 * simulador). Ela mora AQUI, e não numa tela própria, porque simular sem ter
 * a previsão atual à vista não significa nada: o valor da simulação está na
 * COMPARAÇÃO, e a base da comparação é o que está logo acima na tela.
 *
 * A ordem das três é a ordem em que a dúvida aparece: quanto vai sobrar, o
 * que acontece se eu mexer, e quanto eu devia estar guardando.
 */

import { useState } from 'react';
import { parseAsInteger, useQueryStates } from 'nuqs';
import { AlertTriangle, PiggyBank, TrendingDown } from 'lucide-react';
import type { SavingsPlanMode } from '@fina/contracts';
import { useWorkspace } from '@/providers/workspace-provider';
import { useForecastComparison, useSavingsPlan, useSavingsStatus } from '@/features/forecast/api';
import { ForecastChart } from '@/features/forecast/forecast-chart';
import { Simulator } from '@/features/forecast/simulator';
import { SavingsPlanSheet } from '@/features/forecast/savings-plan-sheet';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { Segmented } from '@/components/ui/segmented';
import { currentMonth, formatMonthLong, formatMonthShort, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

import { Money } from '@/components/ui/money';
const RANGES = [3, 6, 12, 24];

const MODE_LABEL: Record<SavingsPlanMode, string> = {
  FIXED: 'Valor fixo por mês',
  PERCENT_OF_INCOME: 'Percentual da renda',
};

export default function ForecastPage() {
  const ws = useWorkspace();
  const [{ months }, setState] = useQueryStates(
    { months: parseAsInteger.withDefault(6) },
    { history: 'replace' },
  );
  const [planOpen, setPlanOpen] = useState(false);

  const comparison = useForecastComparison(ws.workspaceId, months);
  const plan = useSavingsPlan(ws.workspaceId);
  const status = useSavingsStatus(ws.workspaceId, months);

  const expected = comparison.data?.expected;
  const negativeMonth = expected?.firstNegativeMonth ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Previsão"
        description="Quanto vai sobrar, e quanto dá para guardar."
        actions={
          ws.canEdit && (
            <Button onClick={() => setPlanOpen(true)} variant="outline">
              <PiggyBank aria-hidden />
              {plan.data ? 'Editar plano de poupança' : 'Definir quanto guardar'}
            </Button>
          )
        }
      />

      <Segmented
        label="Janela da previsão"
        value={String(months)}
        onChange={(value) => void setState({ months: Number(value) })}
        options={RANGES.map((n) => ({ value: String(n), label: plural(n, 'mês', 'meses') }))}
      />

      {negativeMonth && (
        <Alert tone="error" icon={false}>
          <span className="flex items-start gap-2.5">
            <TrendingDown className="mt-0.5 size-4 shrink-0" aria-hidden />
            {/* O texto precisa de um `span` só para ele: sem este, cada trecho
                vira um item do flex e a frase sai picotada com espaço entre as
                partes. */}
            <span>
              No cenário esperado, o saldo fica negativo em{' '}
              <strong>{formatMonthLong(negativeMonth)}</strong>. No conservador,{' '}
              {comparison.data?.conservative.firstNegativeMonth
                ? `já em ${formatMonthLong(comparison.data.conservative.firstNegativeMonth)}`
                : 'isso não acontece na janela'}
              .
            </span>
          </span>
        </Alert>
      )}

      <LoadError queries={[comparison, plan, status]} what="a previsão" />

      {comparison.isPending && <p className="text-muted-foreground text-sm">Calculando…</p>}

      {comparison.data && expected && (
        <>
          <Card>
            <CardTitle>Saldo previsto</CardTitle>
            <CardDescription className="mt-1">
              A linha é o esperado; a faixa mostra entre o pior e o melhor caso.
            </CardDescription>
            <div className="mt-4">
              <ForecastChart data={comparison.data} />
            </div>
          </Card>

          <Card className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[46rem] text-sm">
                <caption className="sr-only">
                  Previsão mês a mês no cenário esperado, com o saldo final de cada cenário
                </caption>
                <thead className="border-border text-muted-foreground border-b text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">Mês</th>
                    <th className="px-4 py-3 text-right font-medium">Entra</th>
                    <th className="px-4 py-3 text-right font-medium">Sai</th>
                    <th className="px-4 py-3 text-right font-medium">Sobra</th>
                    <th className="px-4 py-3 text-right font-medium">Saldo final</th>
                    <th className="px-4 py-3 text-right font-medium">Pior caso</th>
                  </tr>
                </thead>
                <tbody>
                  {expected.months.map((m, i) => {
                    const pior = comparison.data!.conservative.months[i]!;
                    const isNegative = m.closingBalanceCents < 0;

                    return (
                      <tr
                        key={m.month}
                        className={cn(
                          'border-border border-b last:border-0',
                          m.month === negativeMonth && 'bg-expense-soft/60',
                        )}
                      >
                        <td className="px-4 py-2.5">
                          <span className="font-medium">{formatMonthShort(m.month)}</span>
                          {m.month === negativeMonth && (
                            <Badge tone="expense" className="ml-2">
                              vira negativo
                            </Badge>
                          )}
                        </td>
                        <td className="text-income px-4 py-2.5 text-right tabular-nums">
                          <Money cents={m.incomeCents} />
                        </td>
                        <td className="text-expense px-4 py-2.5 text-right tabular-nums">
                          <Money cents={m.expenseCents} />
                        </td>
                        <td
                          className={cn(
                            'px-4 py-2.5 text-right tabular-nums',
                            m.leftoverCents < 0 && 'text-expense',
                          )}
                        >
                          <Money cents={m.leftoverCents} />
                        </td>
                        <td
                          className={cn(
                            'px-4 py-2.5 text-right font-medium tabular-nums',
                            isNegative && 'text-expense',
                          )}
                        >
                          <Money cents={m.closingBalanceCents} />
                        </td>
                        <td
                          className={cn(
                            'text-muted-foreground px-4 py-2.5 text-right tabular-nums',
                            pior.closingBalanceCents < 0 && 'text-expense',
                          )}
                        >
                          <Money cents={pior.closingBalanceCents} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* ---------------------------------------------------- simulador */}

      <Simulator
        wsId={ws.workspaceId}
        currency={ws.currency}
        months={months}
        goalNames={new Map((status.data?.goals ?? []).map((goal) => [goal.goalId, goal.goalName]))}
      />

      {/* ------------------------------------------------ plano de poupança */}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Plano de poupança</h2>

        {/* `null` é "não há plano". Carregando ou com erro, o dado é
            `undefined`, e dizer "nenhum plano definido" seria inventar. */}
        {plan.data === null && (
          <EmptyState
            icon={PiggyBank}
            title="Nenhum plano definido"
            description="Diga quanto quer guardar por mês e a previsão passa a dizer se isso cabe na sobra."
          />
        )}

        {plan.data && status.data && (
          <>
            <Card className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <CardTitle>{MODE_LABEL[plan.data.mode]}</CardTitle>
                <CardDescription className="mt-1">
                  {plan.data.mode === 'FIXED' ? (
                    <>
                      <Money cents={plan.data.amountCents ?? 0} /> por mês
                    </>
                  ) : (
                    `${plan.data.percent}% do que entra`
                  )}{' '}
                  · a partir de {formatMonthLong(plan.data.startMonth)}
                  {!plan.data.active && ' · pausado'}
                </CardDescription>
              </div>
              {!plan.data.active && <Badge tone="muted">pausado</Badge>}
            </Card>

            <Card className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[34rem] text-sm">
                  <caption className="sr-only">
                    Mês a mês: quanto deveria guardar, quanto a sobra cobre e quanto falta
                  </caption>
                  <thead className="border-border text-muted-foreground border-b text-left">
                    <tr>
                      <th className="px-4 py-3 font-medium">Mês</th>
                      <th className="px-4 py-3 text-right font-medium">Deveria guardar</th>
                      <th className="px-4 py-3 text-right font-medium">A sobra cobre</th>
                      <th className="px-4 py-3 text-right font-medium">Falta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {status.data.months.map((m) => (
                      <tr key={m.month} className="border-border border-b last:border-0">
                        <td className="px-4 py-2.5 font-medium">{formatMonthShort(m.month)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          <Money cents={m.targetCents} />
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          <Money cents={m.coveredCents} />
                        </td>
                        <td
                          className={cn(
                            'px-4 py-2.5 text-right tabular-nums',
                            m.shortfallCents > 0 ? 'text-expense' : 'text-muted-foreground',
                          )}
                        >
                          {m.shortfallCents > 0 ? <Money cents={m.shortfallCents} /> : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        )}

        {status.data && status.data.goals.length > 0 && (
          <Card>
            <CardTitle>Para onde a sobra deste mês vai</CardTitle>
            {/* Sem esta frase, o valor do plano (o que você DECIDIU guardar) e
                o aporte por meta (o que cada uma PRECISARIA) ficam lado a lado
                sem explicação, e um parece contradizer o outro. */}
            <CardDescription className="mt-1">
              O que cada meta precisaria por mês para fechar no prazo — independente do valor do
              plano acima. Quando a sobra não dá para todas, quem tem prioridade menor recebe
              primeiro.
            </CardDescription>

            <ul className="mt-4 space-y-3">
              {status.data.goals.map((g) => (
                <li key={g.goalId} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="flex items-center gap-2">
                    {!g.covered && <AlertTriangle className="text-warning size-4 shrink-0" />}
                    <span className="font-medium">{g.goalName}</span>
                    {!g.covered && <Badge tone="warning">descoberta</Badge>}
                  </span>
                  {/* Coberta, os dois números são o mesmo: repetir "1.875 de
                      1.875" é ruído. O "de" só aparece quando falta algo. */}
                  <span className="text-muted-foreground text-sm tabular-nums">
                    <Money cents={g.allocatedCents} />
                    {!g.covered && (
                      <>
                        {' de '}
                        <Money cents={g.requiredMonthlyCents} />
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>

            {status.data.uncoveredGoalIds.length > 0 && (
              <p className="text-muted-foreground mt-4 text-sm">
                {plural(status.data.uncoveredGoalIds.length, 'meta fica', 'metas ficam')} sem o
                aporte necessário neste mês.
              </p>
            )}
          </Card>
        )}
      </section>

      {planOpen && (
        <SavingsPlanSheet
          wsId={ws.workspaceId}
          plan={plan.data ?? null}
          defaultMonth={currentMonth()}
          onClose={() => setPlanOpen(false)}
        />
      )}
    </div>
  );
}
