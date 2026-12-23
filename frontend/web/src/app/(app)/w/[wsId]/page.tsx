'use client';

/**
 * UC-117 e UC-141 — o Início.
 *
 * A tela inteira responde uma pergunta: quanto posso gastar até o fim do mês, e
 * por quê. O dinheiro corre pelo mês, cada parte se desprende no dia em que sai e
 * se abre no quadro dela, e o que chega ao fim é o livre (DESIGN.md).
 *
 * No computador o rio corre deitado (`RiverMap`); no celular ele desce pela margem
 * e as linhas são os dias (`BankRow`). Os quadros são os mesmos nos dois.
 *
 * O número é sempre sobre HOJE, e por isso não há troca de mês aqui: "quanto
 * posso gastar até o fim de março passado" não é uma pergunta. O resumo de
 * qualquer mês, as categorias e a comparação com o previsto ficam em Relatórios;
 * os próximos meses, na Previsão.
 */

import { useMemo } from 'react';
import Link from 'next/link';
import type { CreditCard, FreeUntilMonthEnd, SummaryResponse, Transaction } from '@fina/contracts';
import { today } from '@fina/utils';
import { LoadError, failedToLoad } from '@/components/ui/load-error';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { useAccounts, useBalanceHistories } from '@/features/accounts/api';
import { useCreditCards } from '@/features/credit-cards/api';
import { BillList, CardsPanel, Gone, NotCounted, SavingsPanel } from '@/features/home/entries';
import { FirstStep, NextSteps } from '@/features/home/first-step';
import { Nudges } from '@/features/home/nudges';
import { OverdueQuestions } from '@/features/home/overdue-questions';
import { Panel } from '@/features/home/panel';
import {
  bankRiver,
  blindRiver,
  buildRiver,
  sumHistories,
  type Part,
  type River,
} from '@/features/home/river';
import { BANK, BankRow } from '@/features/home/river-bank';
import { RiverMap, type Column, type DayMark } from '@/features/home/river-map';
import { ShortMonth } from '@/features/home/short-month';
import { useWide } from '@/features/home/use-river-size';
import { useSummary } from '@/features/reports/api';
import { useTransactions } from '@/features/transactions/api';
import { currentMonth, formatLongDay } from '@/lib/format';
import { usePrivacy } from '@/providers/privacy-provider';
import { useWorkspace } from '@/providers/workspace-provider';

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
    // verificou. As consultas que deram certo esperam junto, e o rio não aparece.
    return (
      <div className="border-danger border-2 px-5 py-6">
        <LoadError queries={queries} what="o seu Início" />
      </div>
    );
  }

  if (!free || !summary.data || !accounts.data) return <Loading />;

  if (accounts.data.accounts.length === 0 && ws.canEdit) {
    return <FirstStep wsId={ws.workspaceId} base={base} />;
  }

  return (
    <div className="space-y-10">
      <Month
        wsId={ws.workspaceId}
        base={base}
        canEdit={ws.canEdit}
        free={free}
        cards={cards.data?.cards}
        recent={recent.data?.data}
      />
      <Nudges wsId={ws.workspaceId} base={base} data={summary.data} />
    </div>
  );
}

interface MonthProps {
  wsId: string;
  base: string;
  canEdit: boolean;
  free: SummaryResponse['freeUntilMonthEnd'];
  cards?: CreditCard[];
  recent?: Transaction[];
}

function Month({ wsId, base, canEdit, free, cards, recent }: MonthProps) {
  const { hidden } = usePrivacy();
  const wide = useWide();
  const now = today();
  const { details, components, period } = free;

  const histories = useBalanceHistories(
    wsId,
    details.accounts.map(({ accountId }) => accountId),
    { from: period.from, to: now },
  );
  // Só o computador mostra o passado do rio, mas a maior entrada é do mesmo desenho.
  const salary = useTransactions(wsId, {
    type: 'INCOME',
    from: period.from,
    to: now,
    page: 1,
    pageSize: 1,
    sort: 'amount:desc',
  }).data?.data[0];

  const known = histories.every((query) => query.data);
  const past = known ? sumHistories(histories.map((query) => query.data!)) : null;
  const river = buildRiver(free, cards, past, now);
  const drawn = hidden ? blindRiver(river) : river;

  const cardIds = useMemo(() => new Set(cards?.map((card) => card.accountId)), [cards]);
  const short = free.freeCents < 0;

  const late = details.outflows.filter((entry) => entry.overdue);
  const ahead = details.outflows.filter((entry) => !entry.overdue && entry.amountCents !== null);
  const unknown = details.outflows.filter((entry) => !entry.overdue && entry.amountCents === null);
  const billsCents = components.pendingOutflowCents + components.plannedOutflowCents;
  // Com o mês no vermelho, quem fala da próxima entrada é `ShortMonth`.
  const next = short
    ? details.incomes.find((entry) => !entry.overdue && entry.amountCents !== null)
    : undefined;

  const parts: Partial<Record<Part, React.ReactNode>> = {
    bills:
      late.length + ahead.length > 0 ? (
        <Panel part="bills" title="Falta pagar" cents={billsCents}>
          <OverdueQuestions
            wsId={wsId}
            pending={late.filter((entry) => entry.transactionId)}
            canEdit={canEdit}
          />
          <BillList entries={ahead} />
        </Panel>
      ) : undefined,
    savings:
      components.savingsRemainingCents > 0 ? <SavingsPanel free={free} base={base} /> : undefined,
    cards:
      components.cardDebtCents > 0 ? (
        <CardsPanel free={free} cards={cards} base={base} />
      ) : undefined,
  };
  // Na ordem em que saem da conta.
  const leaving = [...new Set(river.streams.map((stream) => stream.part))].filter(
    (part) => part !== 'bills' && parts[part],
  );

  const aside = (
    <div className="space-y-6 empty:hidden">
      <ShortMonth free={free} base={base} />
      {!parts.bills && !short && (
        <p className="text-muted-foreground">
          Nada a pagar até {formatLongDay(period.to)}. O que você já sabe que vai pagar entra no{' '}
          <Link
            href={`${base}/planejamento`}
            className="text-foreground underline underline-offset-4"
          >
            Planejamento
          </Link>
          , e o livre passa a contar com isso.
        </p>
      )}
      <NotCounted
        wsId={wsId}
        base={base}
        incomes={details.incomes.filter((entry) => entry !== next)}
        unknown={unknown}
        canEdit={canEdit}
      />
      {canEdit && <NextSteps free={free} base={base} />}
    </div>
  );

  if (!wide) {
    const bank = bankRiver(drawn, BANK);
    const flow = (['bills', ...leaving] as Part[]).filter((part) => parts[part]);
    const after = (part: Part) => flow.slice(flow.indexOf(part) + 1);
    return (
      <div>
        <FreeBlock free={free} river={river} base={base} />
        {parts.bills && (
          <BankRow bank={bank} leaving="bills" flowing={after('bills')}>
            {parts.bills}
          </BankRow>
        )}
        <BankRow bank={bank} flowing={leaving} className="pt-1! pb-3">
          <div className="pt-3 pl-3">{aside}</div>
        </BankRow>
        {leaving.map((part) => (
          <BankRow key={part} bank={bank} leaving={part} flowing={after(part)}>
            {parts[part]}
          </BankRow>
        ))}
        {!short && (
          <BankRow bank={bank} flowing={[]}>
            <p className="flex min-h-14 items-end pb-1 pl-3 font-[650]">O que chega aqui é seu.</p>
          </BankRow>
        )}
        {recent && (
          <div className="mt-3.5">
            <Gone transactions={recent} cardIds={cardIds} base={base} />
          </div>
        )}
      </div>
    );
  }

  const columns: Column[] = [];
  if (recent) {
    columns.push({
      key: 'gone',
      share: 1,
      node: <Gone transactions={recent} cardIds={cardIds} base={base} />,
    });
  }
  if (parts.bills) columns.push({ key: 'bills', share: 1.3, node: parts.bills });
  for (const part of leaving) {
    columns.push({ key: part, share: part === 'cards' ? 0.88 : 0.72, node: parts[part] });
  }

  return (
    <RiverMap
      river={river}
      drawn={drawn}
      marks={dayMarks(free, river)}
      columns={columns}
      aside={aside}
      accountsHref={`${base}/contas`}
      salary={salary && { name: salary.description, date: salary.date, cents: salary.amountCents }}
      pastNotice={
        histories.some(failedToLoad) ? (
          <LoadError queries={histories} what="o caminho até hoje" />
        ) : known ? undefined : (
          <p role="status" className="text-muted-foreground text-sm">
            Buscando o que já passou…
          </p>
        )
      }
    />
  );
}

/** O bloco do livre no celular. No computador o número mora dentro do rio. */
function FreeBlock({ free, river, base }: { free: FreeUntilMonthEnd; river: River; base: string }) {
  const short = free.freeCents < 0;
  const until = formatLongDay(free.period.to);
  return (
    <section
      className={
        short
          ? 'border-danger text-danger border-2 border-dashed px-4 pt-4 pb-1.5'
          : 'ground ground-free px-4 pt-4 pb-1.5'
      }
    >
      <h1>
        <Money plain cents={free.freeCents} className="type-free block" />
        <span className="mt-2 block text-lg leading-tight font-normal">
          {short ? `é o que falta até ${until}` : `livres até ${until}`}
        </span>
      </h1>
      <Link
        href={`${base}/contas`}
        className={`mt-3 flex min-h-target items-center border-t underline-offset-4 hover:underline ${short ? 'border-danger' : 'border-border'}`}
      >
        <span>
          Hoje há <Money plain cents={river.balanceCents} className="font-semibold" /> nas contas.
        </span>
      </Link>
    </section>
  );
}

/** O que marcar na régua dos dias. */
function dayMarks(free: FreeUntilMonthEnd, river: River): DayMark[] {
  const { outflows, incomes } = free.details;
  return [
    ...(river.past ?? [])
      .filter(({ date }) => date > river.from && date < river.today)
      .map(({ date }) => ({ date, state: 'confirmed' as const })),
    ...outflows
      .filter((entry) => entry.date >= river.from)
      .map((entry) => ({
        date: entry.date,
        state: entry.overdue
          ? ('overdue' as const)
          : entry.estimated
            ? ('estimated' as const)
            : ('planned' as const),
      })),
    ...incomes
      .filter((entry) => !entry.overdue)
      .map((entry) => ({
        date: entry.date,
        state: entry.estimated ? ('estimated' as const) : ('planned' as const),
      })),
    ...river.streams
      .filter((stream) => stream.part !== 'bills' && stream.date > river.today)
      .map(({ date }) => ({ date, state: 'planned' as const })),
  ];
}

function Loading() {
  return (
    <div>
      <p role="status" className="sr-only">
        Calculando quanto está livre…
      </p>
      <Skeleton className="h-40 w-full desk:h-72" />
      <div className="mt-2 grid gap-2 desk:mt-20 desk:grid-cols-3 desk:gap-3.5">
        <Skeleton className="h-56" />
        <Skeleton className="h-56" />
        <Skeleton className="hidden h-56 desk:block" />
      </div>
    </div>
  );
}
