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
import type { ForecastComparison } from '@fina/contracts';
import { useWorkspace } from '@/providers/workspace-provider';
import { useForecastComparison, useSavingsPlan, useSavingsStatus } from '@/features/forecast/api';
import { ForecastChart } from '@/features/forecast/forecast-chart';
import { Simulator } from '@/features/forecast/simulator';
import { SavingsPlanSheet } from '@/features/forecast/savings-plan-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError } from '@/components/ui/load-error';
import { Line } from '@/components/ui/margin-row';
import { PageHeader } from '@/components/ui/page-header';
import { Segmented } from '@/components/ui/segmented';
import { SkeletonRows } from '@/components/ui/skeleton';
import { currentMonth, formatMonthLong, formatMonthShort, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Money } from '@/components/ui/money';
import { TextAction } from '@/components/ui/text-action';
import { SectionTitle } from '@/components/ui/section-title';
import { Page } from '@/components/ui/page';
import { InState } from '@/components/ui/state';

const RANGES = [3, 6, 12, 24];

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
  // Seis linhas iguais dizendo "cabe" escondem a única que interessa: só os
  // meses em que falta entram na lista.
  const planMonths = status.data?.months ?? [];
  const tightMonths = planMonths.filter((m) => m.shortfallCents > 0);

  const expected = comparison.data?.expected;
  // Sem conta e sem previsto não há o que prever, e a tela viraria uma parede
  // de zeros que parece resposta.
  const nothingYet =
    expected?.months.every(
      (m) => m.incomeCents === 0 && m.expenseCents === 0 && m.closingBalanceCents === 0,
    ) ?? false;
  const negativeMonth = expected?.firstNegativeMonth ?? null;

  return (
    <Page width="chart" className="space-y-10">
      <PageHeader
        title="Previsão"
        description="Quanto vai sobrar, e quanto dá para guardar."
        actions={
          ws.canEdit && (
            <Button onClick={() => setPlanOpen(true)} variant="outline">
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
        <p className="max-w-prose type-lead">
          O saldo esperado fica negativo em <strong>{formatMonthLong(negativeMonth)}</strong>.{' '}
          <span className="text-muted-foreground">
            No pior caso,{' '}
            {comparison.data?.conservative.firstNegativeMonth
              ? `em ${formatMonthLong(comparison.data.conservative.firstNegativeMonth)}`
              : 'isso não acontece na janela'}
            .
          </span>
        </p>
      )}

      <LoadError queries={[comparison, plan, status]} what="a previsão" />

      {comparison.isPending && <SkeletonRows rows={7} />}

      {nothingYet && (
        <EmptyState
          title="Ainda não há o que prever"
          description="A previsão nasce do saldo das suas contas e do que você já sabe que vai entrar e sair."
          action={
            <div className="flex flex-wrap gap-x-6">
              <TextAction href={`/w/${ws.workspaceId}/contas`}>Cadastrar uma conta</TextAction>
              <TextAction href={`/w/${ws.workspaceId}/planejamento`}>Anotar o que vem</TextAction>
            </div>
          }
        />
      )}

      {comparison.data && expected && !nothingYet && (
        <>
          <Card>
            <SectionTitle>Saldo previsto</SectionTitle>
            <CardDescription className="mt-1">
              A linha é o esperado; a faixa mostra entre o pior e o melhor caso.
            </CardDescription>
            <div className="mt-4">
              <ForecastChart data={comparison.data} />
            </div>
          </Card>

          <MonthTable data={comparison.data} negativeMonth={negativeMonth} />
        </>
      )}

      {/* ---------------------------------------------------- simulador */}

      {!nothingYet && (
        <Simulator
          wsId={ws.workspaceId}
          currency={ws.currency}
          months={months}
          goalNames={
            new Map((status.data?.goals ?? []).map((goal) => [goal.goalId, goal.goalName]))
          }
        />
      )}

      {/* ------------------------------------------------ plano de poupança */}

      <section id="plano" className="scroll-mt-6 space-y-5">
        <SectionTitle>Plano de poupança</SectionTitle>

        {/* `null` é "não há plano". Carregando ou com erro, o dado é
            `undefined`, e dizer "nenhum plano definido" seria inventar. */}
        {plan.data === null && (
          <p className="text-muted-foreground max-w-prose">
            Nenhum plano definido. Diga quanto quer guardar por mês, e o Fina separa esse dinheiro
            do que está livre e diz se ele cabe na sobra.
          </p>
        )}

        {plan.data && status.data && (
          <>
            <p className="type-lead">
              Guardar{' '}
              {plan.data.mode === 'FIXED' ? (
                <>
                  <Money
                    plain
                    cents={plan.data.amountCents ?? 0}
                    className="proportional font-[650]"
                  />{' '}
                  por mês
                </>
              ) : (
                <>
                  <strong className="font-[650]">{plan.data.percent}%</strong> do que entra
                </>
              )}
              , desde {formatMonthLong(plan.data.startMonth)}.{' '}
              {!plan.data.active && <Badge className="text-base">pausado</Badge>}
            </p>

            {planMonths.length > 0 && tightMonths.length === 0 && (
              <p className="text-muted-foreground">
                A sobra prevista cobre isso em todos os meses desta janela.
              </p>
            )}
            <ul className="max-w-2xl">
              {tightMonths.map((m) => (
                <li key={m.month}>
                  <Line
                    name={formatMonthLong(m.month)}
                    note={
                      <>
                        a sobra cobre <Money plain cents={m.coveredCents} /> de{' '}
                        <Money plain cents={m.targetCents} />
                      </>
                    }
                    value={
                      <span className="text-warning">
                        faltam <Money plain cents={m.shortfallCents} />
                      </span>
                    }
                  />
                </li>
              ))}
            </ul>
          </>
        )}

        {status.data && status.data.goals.length > 0 && (
          <Card className="pt-5">
            <SectionTitle>Para onde a sobra deste mês vai</SectionTitle>
            {/* Sem esta frase, o valor do plano (o que você DECIDIU guardar) e o
                aporte por meta (o que cada uma PRECISARIA) ficam lado a lado sem
                explicação, e um parece contradizer o outro. */}
            <CardDescription className="mt-1">
              O que cada meta precisaria por mês para fechar no prazo, seja qual for o valor do
              plano. Quando a sobra não dá para todas, quem tem prioridade menor recebe primeiro.
            </CardDescription>

            <ul className="mt-4 max-w-2xl">
              {status.data.goals.map((g) => (
                <li key={g.goalId}>
                  {/* Coberta, os dois números são o mesmo: o "de" só aparece
                      quando falta algo. */}
                  <Line
                    name={<InState state={g.covered ? 'planned' : 'overdue'}>{g.goalName}</InState>}
                    note={!g.covered && 'a sobra não chega nela'}
                    value={
                      <>
                        <Money plain cents={g.allocatedCents} />
                        {!g.covered && (
                          <span className="text-muted-foreground">
                            {' '}
                            de <Money plain cents={g.requiredMonthlyCents} />
                          </span>
                        )}
                      </>
                    }
                  />
                </li>
              ))}
            </ul>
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
    </Page>
  );
}

/**
 * Mês a mês no cenário esperado. No celular a tabela de seis colunas vira uma
 * lista: o que importa em cada mês é com quanto ele termina, e o resto explica.
 */
function MonthTable({
  data,
  negativeMonth,
}: {
  data: ForecastComparison;
  negativeMonth: string | null;
}) {
  const worst = (index: number) => data.conservative.months[index]?.closingBalanceCents ?? 0;
  const cell = 'py-2 pl-5 text-right';

  return (
    <>
      <table className="hidden w-full md:table">
        <caption className="sr-only">
          Previsão mês a mês no cenário esperado, com o saldo final do pior caso
        </caption>
        <thead>
          <tr className="border-foreground border-b-2 font-[650]">
            <th className="py-2 text-left">Mês</th>
            {['Entra', 'Sai', 'Sobra', 'Termina com', 'No pior caso'].map((label) => (
              <th key={label} className={cell}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.expected.months.map((m, i) => (
            <tr key={m.month}>
              <th scope="row" className="py-2 text-left font-normal whitespace-nowrap">
                {formatMonthShort(m.month)}{' '}
                {m.month === negativeMonth && <Badge tone="warning">fica negativo</Badge>}
              </th>
              <td className={cell}>
                <Money plain cents={m.incomeCents} signed="INCOME" />
              </td>
              <td className={cell}>
                <Money plain cents={m.expenseCents} signed="EXPENSE" />
              </td>
              <td className={cell}>
                <Money plain cents={m.leftoverCents} />
              </td>
              <td className={cn(cell, 'font-bold')}>
                <Money plain cents={m.closingBalanceCents} />
              </td>
              <td className={cn(cell, 'text-muted-foreground')}>
                <Money plain cents={worst(i)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="md:hidden">
        {data.expected.months.map((m, i) => (
          <li key={m.month}>
            <Line
              className="py-2.5"
              name={formatMonthLong(m.month)}
              note={
                <>
                  <Money plain cents={m.incomeCents} signed="INCOME" /> e{' '}
                  <Money plain cents={m.expenseCents} signed="EXPENSE" />
                  <br />
                  no pior caso, <Money plain cents={worst(i)} />
                </>
              }
              value={<Money plain cents={m.closingBalanceCents} className="font-bold" />}
            />
          </li>
        ))}
      </ul>
    </>
  );
}
