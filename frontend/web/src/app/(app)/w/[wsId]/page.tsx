'use client';

/**
 * UC-117 e UC-141 — o Início.
 *
 * A tela inteira responde uma pergunta: quanto posso gastar até o fim do mês, e
 * por quê. A ordem é a da conversa:
 *
 *   1. quanto está livre, e a conta que chega nele
 *   2. o que falta para o mês fechar, quando não fecha
 *   3. o que passou da data e ainda segura dinheiro ("já pagou?")
 *   4. o que vem, por data
 *   5. o que já foi
 *   6. o que vale olhar em outra tela
 *
 * O número é sempre sobre HOJE, e por isso não há troca de mês aqui: "quanto
 * posso gastar até o fim de março passado" não é uma pergunta. O resumo de
 * qualquer mês, as categorias e a comparação com o previsto ficam em Relatórios;
 * os próximos meses, na Previsão.
 */

import { today } from '@fina/utils';
import { LoadError, failedToLoad } from '@/components/ui/load-error';
import { Column, MarginRow } from '@/components/ui/margin-row';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { useAccounts } from '@/features/accounts/api';
import { useCreditCards } from '@/features/credit-cards/api';
import { FirstStep, NextSteps } from '@/features/home/first-step';
import { FreeAccount, FreeHeadline } from '@/features/home/free-account';
import { Nudges } from '@/features/home/nudges';
import { OverdueQuestions } from '@/features/home/overdue-questions';
import { ShortMonth } from '@/features/home/short-month';
import { Coming, Gone } from '@/features/home/timeline';
import { Unestimated } from '@/features/home/unestimated';
import { useSummary } from '@/features/reports/api';
import { useTransactions } from '@/features/transactions/api';
import { currentMonth, formatLongDay } from '@/lib/format';
import { useWorkspace } from '@/providers/workspace-provider';
import type { FreeUntilMonthEnd } from '@fina/contracts';

export default function HomePage() {
  const ws = useWorkspace();
  const base = `/w/${ws.workspaceId}`;

  const summary = useSummary(ws.workspaceId, currentMonth());
  const accounts = useAccounts(ws.workspaceId);
  const cards = useCreditCards(ws.workspaceId);
  // Só até HOJE: sem o `to`, a lista abria com as parcelas futuras do cartão.
  const recent = useTransactions(ws.workspaceId, {
    to: today(),
    page: 1,
    pageSize: 5,
    sort: 'date:desc',
  });

  const free = summary.data?.freeUntilMonthEnd;
  const queries = [summary, accounts, recent];

  if (queries.some(failedToLoad)) {
    // Sem o resumo não há número, e "você tem 0,00" diria algo que ninguém
    // verificou. As consultas que deram certo esperam junto.
    return (
      <Column className="py-6">
        <MarginRow margin={`hoje, ${formatLongDay(today())}`}>
          <LoadError queries={queries} what="o seu Início" />
        </MarginRow>
      </Column>
    );
  }

  if (!free || !summary.data || !accounts.data) return <Loading />;

  if (accounts.data.accounts.length === 0 && ws.canEdit) {
    return (
      <Column className="md:pt-6">
        <FirstStep wsId={ws.workspaceId} base={base} />
      </Column>
    );
  }

  return (
    <Column className="space-y-12 md:space-y-14 md:pt-4">
      <MarginRow margin={`hoje, ${formatLongDay(today())}`}>
        <FreeHeadline free={free} />
        <FreeAccount free={free} cards={cards.data?.cards} base={base} />
        <Unestimated
          wsId={ws.workspaceId}
          entries={free.details.outflows.filter((entry) => entry.amountCents === null)}
          canEdit={ws.canEdit}
        />
        <Expected free={free} />
      </MarginRow>

      <ShortMonth free={free} base={base} />

      <OverdueQuestions
        wsId={ws.workspaceId}
        pending={free.details.outflows.filter((entry) => entry.overdue && entry.transactionId)}
        canEdit={ws.canEdit}
      />

      {ws.canEdit && <NextSteps free={free} base={base} />}

      <Coming free={free} cards={cards.data?.cards} base={base} />

      {recent.data && <Gone transactions={recent.data.data} base={base} />}

      <Nudges wsId={ws.workspaceId} base={base} data={summary.data} />
    </Column>
  );
}

/**
 * O que é esperado, ao lado do número e nunca somado a ele. Com o mês no
 * vermelho quem fala do próximo dinheiro é `ShortMonth`.
 */
function Expected({ free }: { free: FreeUntilMonthEnd }) {
  const incomes = free.details.incomes.filter((entry) => entry.amountCents !== null);
  const [only] = incomes;
  if (!only || free.freeCents < 0) return null;

  return (
    <p className="text-muted-foreground mt-5">
      {incomes.length === 1 ? (
        <>
          {only.name}, <Money plain cents={only.amountCents ?? 0} signed="INCOME" />,{' '}
          {only.overdue ? 'era esperado' : 'é esperado'} em {formatLongDay(only.date)}.
        </>
      ) : (
        <>
          Ainda são esperados <Money plain cents={free.expectedIncomeCents} signed="INCOME" /> até{' '}
          {formatLongDay(free.period.to)}.
        </>
      )}{' '}
      Ainda não conta.
    </p>
  );
}

function Loading() {
  return (
    <Column className="md:pt-4">
      <MarginRow margin={`hoje, ${formatLongDay(today())}`}>
        <p role="status" className="sr-only">
          Calculando quanto está livre…
        </p>
        <Skeleton className="h-11 w-full max-w-lg md:h-14" />
        <Skeleton className="mt-3 h-11 w-2/3 md:h-14" />
        <Skeleton className="mt-9 h-6 w-64" />
        <Skeleton className="mt-4 h-6 w-80 max-w-full" />
        <Skeleton className="mt-4 h-6 w-56" />
      </MarginRow>
    </Column>
  );
}
