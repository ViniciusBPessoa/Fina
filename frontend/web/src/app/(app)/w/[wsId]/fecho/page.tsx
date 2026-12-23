'use client';

/**
 * UC-139 — o fecho do mês (etapa 11).
 *
 * Esta é a única tela da etapa que não acrescenta informação nenhuma: tudo que
 * ela mostra já existia espalhado em cinco telas. O que ela acrescenta é
 * ORDEM, e é a que tem mais chance de mudar o uso da aplicação.
 *
 * O raciocínio: confirmar previstos, categorizar o que ficou solto, conferir
 * os pendentes e pagar a fatura são quatro tarefas que ninguém executa em
 * sequência por disciplina própria uma vez por mês — e a consequência é que
 * nenhuma delas é feita. O mês fecha com previsto pendente e lançamento sem
 * categoria, e os relatórios saem errados por isso, silenciosamente.
 *
 * DUAS DECISÕES.
 *
 *   1. O PASSO RESOLVIDO FICA NA LISTA, RISCADO. Esconder o que já está feito
 *      deixaria a tela sempre com o mesmo tamanho de problema, e é justamente
 *      ver o riscado que dá a sensação de ter terminado — que é o que faz
 *      alguém voltar no mês seguinte. Uma lista que só mostra pendência nunca
 *      termina.
 *
 *   2. O VEREDITO VEM DEPOIS DOS PASSOS, não antes. A tentação é abrir com "o
 *      mês foi bom/ruim", mas o veredito calculado antes de confirmar os
 *      previstos e categorizar o que falta é um veredito sobre dados
 *      incompletos. A ordem da tela é a ordem da confiança no número.
 */

import { parseAsString, useQueryStates } from 'nuqs';
import type { CloseStepDto, MonthCloseResponse } from '@fina/contracts';
import { useWorkspace } from '@/providers/workspace-provider';
import { useMonthClose } from '@/features/reports/api';
import { Alert } from '@/components/ui/alert';
import { Card, CardDescription } from '@/components/ui/card';
import { MonthNav } from '@/components/ui/month-nav';
import { LoadError } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { SkeletonRows } from '@/components/ui/skeleton';
import { Stat } from '@/components/ui/stat';
import { currentMonth, capitalize, formatMonthLong, plural } from '@/lib/format';
import { Money, PlannedMoney } from '@/components/ui/money';
import { cn } from '@/lib/utils';
import { TextAction } from '@/components/ui/text-action';
import { SectionTitle } from '@/components/ui/section-title';
import { Page } from '@/components/ui/page';

/**
 * O texto de cada passo e para onde ele leva.
 *
 * Mora no front porque rota de tela é conhecimento do front — a API devolve
 * `key` e `count` e nada mais (ver `closeStepSchema`). O `href` recebe o
 * `wsId` e, quando faz sentido, já leva o filtro: mandar a pessoa para a lista
 * inteira de lançamentos quando o problema são os sem categoria seria fazê-la
 * procurar o que o sistema já sabe onde está.
 */
const STEPS: Record<
  CloseStepDto['key'],
  {
    title: string;
    pending: (count: number) => string;
    done: string;
    href: (wsId: string, month: string, period: { from: string; to: string }) => string;
    action: string;
  }
> = {
  occurrences: {
    title: 'Previstos do mês',
    pending: (count) =>
      plural(count, 'previsto ainda não confirmado', 'previstos ainda não confirmados'),
    done: 'Todos os previstos do mês foram resolvidos',
    href: (wsId) => `/w/${wsId}/planejamento`,
    action: 'Confirmar',
  },
  uncategorized: {
    title: 'Lançamentos sem categoria',
    pending: (count) =>
      `${plural(count, 'lançamento fica', 'lançamentos ficam')} de fora dos relatórios`,
    done: 'Tudo categorizado',
    href: (wsId, _month, period) =>
      `/w/${wsId}/transacoes?uncategorized=1&from=${period.from}&to=${period.to}`,
    action: 'Categorizar',
  },
  pending: {
    title: 'Lançamentos pendentes',
    pending: (count) =>
      `${plural(count, 'lançamento venceu', 'lançamentos venceram')} e não caiu na conta`,
    done: 'Nenhum pendente vencido',
    href: (wsId, _month, period) =>
      `/w/${wsId}/transacoes?status=PENDING&from=${period.from}&to=${period.to}`,
    action: 'Conferir',
  },
  invoices: {
    title: 'Faturas do mês',
    pending: (count) => `${plural(count, 'fatura vence', 'faturas vencem')} neste mês`,
    done: 'Nenhuma fatura em aberto neste mês',
    href: (wsId) => `/w/${wsId}/cartoes`,
    action: 'Abrir cartões',
  },
};

export default function MonthClosePage() {
  const ws = useWorkspace();
  const [{ mes }, setState] = useQueryStates(
    { mes: parseAsString.withDefault(currentMonth()) },
    { history: 'replace' },
  );

  const close = useMonthClose(ws.workspaceId, mes);
  const data = close.data;

  return (
    <Page className="space-y-8">
      <PageHeader title="Fecho do mês" description="Quatro conferências e o veredito, em ordem." />
      <MonthNav month={mes} onChange={(month) => setState({ mes: month })} />

      <LoadError queries={[close]} what="o fecho do mês" />

      {close.isPending && !data ? (
        <div>
          <p className="text-muted-foreground" role="status">
            Conferindo {formatMonthLong(mes)}…
          </p>
          <SkeletonRows rows={4} className="mt-4" />
        </div>
      ) : (
        data && (
          <>
            {/* Fechar um mês em curso produz um veredito sobre um mês que
                ainda vai mudar. A tela não impede — olhar o andamento no dia
                20 é legítimo —, mas diz o que está olhando. */}
            {!data.closed && (
              <Alert tone="info">
                {capitalize(formatMonthLong(mes))} ainda não terminou: vai até{' '}
                {data.period.to.split('-').reverse().join('/')}. Os números abaixo são do que já
                aconteceu.
              </Alert>
            )}

            {data.pendingSteps === 0 ? (
              <Alert tone="success">
                Nada pendente em {formatMonthLong(mes)}. Os relatórios deste mês estão completos.
              </Alert>
            ) : (
              <p className="text-muted-foreground">
                {plural(data.pendingSteps, 'passo pendente', 'passos pendentes')} de{' '}
                {data.steps.length}.
              </p>
            )}

            <ol className="space-y-7">
              {data.steps.map((step, index) => (
                <StepRow
                  key={step.key}
                  step={step}
                  index={index}
                  wsId={ws.workspaceId}
                  month={mes}
                  period={data.period}
                  currency={ws.currency}
                />
              ))}
            </ol>

            <Verdict data={data} currency={ws.currency} />
          </>
        )
      )}
    </Page>
  );
}

function StepRow({
  step,
  index,
  wsId,
  month,
  period,
  currency,
}: {
  step: CloseStepDto;
  index: number;
  wsId: string;
  month: string;
  period: { from: string; to: string };
  currency: string;
}) {
  const spec = STEPS[step.key];
  const done = step.count === 0;

  return (
    // O número é informação: os passos têm ordem, e a ordem é a da confiança no
    // veredito que vem depois.
    <li className="grid grid-cols-[1.6rem_minmax(0,1fr)] gap-x-3">
      <span aria-hidden className={cn('type-lead', done && 'text-muted-foreground')}>
        {index + 1}
      </span>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <div className="min-w-0">
          <h2 className={cn('type-lead', done ? 'text-muted-foreground' : 'font-bold')}>
            {spec.title}
            {done && ': feito'}
          </h2>
          {/* O valor entra formatado AQUI, onde a moeda do espaço é conhecida. A
              API manda centavos — ver `closeStepSchema`. */}
          <p className="text-muted-foreground">
            {done ? spec.done : spec.pending(step.count)}
            {!done && step.amountCents !== null && (
              <>
                {', '}
                <PlannedMoney cents={step.amountCents} currency={currency} />
              </>
            )}
            .
          </p>
        </div>
        {!done && <TextAction href={spec.href(wsId, month, period)}>{spec.action}</TextAction>}
      </div>
    </li>
  );
}

/**
 * O veredito.
 *
 * `savingsPercent` nulo não vira "0%": mês sem renda nenhuma não é um mês em
 * que você poupou zero por cento, é um mês em que a taxa não existe — dividir
 * por zero não tem resposta e inventar uma é mentir. É a mesma regra do
 * relatório de taxa de poupança.
 */
function Verdict({ data, currency }: { data: MonthCloseResponse; currency: string }) {
  const { savingsPercent, savingsTargetCents, leftoverCents, previousLeftoverCents } = data;

  const compared = previousLeftoverCents === null ? null : leftoverCents - previousLeftoverCents;

  return (
    <Card className="border-foreground space-y-5 border-t-2 pt-6">
      <div>
        <SectionTitle>Como {formatMonthLong(data.month)} foi</SectionTitle>
        <CardDescription className="mt-0.5">
          {savingsTargetCents === null ? (
            'Sem plano de poupança definido, então não há meta para comparar.'
          ) : (
            <>
              O seu plano pedia <Money cents={savingsTargetCents} currency={currency} /> guardados
              neste mês.
            </>
          )}
        </CardDescription>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat
          label="Entrou"
          value={<Money cents={data.incomeCents} currency={currency} signed="INCOME" />}
        />
        <Stat
          label="Saiu"
          value={<Money cents={data.expenseCents} currency={currency} signed="EXPENSE" />}
        />
        <Stat
          label="Sobrou"
          value={<Money cents={leftoverCents} currency={currency} />}
          hint={
            compared === null ? undefined : compared === 0 ? (
              'igual ao mês anterior'
            ) : (
              <>
                <Money cents={Math.abs(compared)} currency={currency} />{' '}
                {compared > 0 ? 'mais' : 'menos'} que o mês anterior
              </>
            )
          }
        />
      </div>

      {savingsPercent !== null && (
        <Alert
          tone={
            savingsTargetCents !== null && leftoverCents < savingsTargetCents
              ? 'warning'
              : 'success'
          }
        >
          Você guardou {savingsPercent}% do que entrou
          {savingsTargetCents !== null && leftoverCents < savingsTargetCents && (
            <>
              {', '}
              <Money cents={savingsTargetCents - leftoverCents} currency={currency} /> abaixo do
              plano
            </>
          )}
          .
        </Alert>
      )}
    </Card>
  );
}
