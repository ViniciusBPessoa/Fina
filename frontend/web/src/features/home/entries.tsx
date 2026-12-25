import Link from 'next/link';
import type { CreditCard, FreeEntry, FreeUntilMonthEnd, Transaction } from '@fina/contracts';
import { Money } from '@/components/ui/money';
import { TextAction } from '@/components/ui/text-action';
import { formatLongDay, formatNearDay, formatShortDate, today } from '@/lib/format';
import { GiveValue } from './give-value';
import { Entry, Panel } from './panel';

export function entryKey(entry: FreeEntry): string {
  return entry.transactionId ?? `${entry.plannedItemId}-${entry.plannedDate}`;
}

/** O que ainda vence até o fim do mês e já está descontado do livre. */
export function BillList({ entries }: { entries: FreeEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <ul className="mt-1">
      {entries.map((entry) => (
        <Entry
          key={entryKey(entry)}
          name={entry.name}
          cents={entry.amountCents ?? 0}
          signed="EXPENSE"
          estimated={entry.estimated}
          state={entry.estimated ? 'estimated' : 'planned'}
          note={`, ${formatShortDate(entry.date)}${entry.transactionId ? ', pendente' : ''}`}
        />
      ))}
    </ul>
  );
}

/** Quanto falta guardar neste mês. */
export function SavingsPanel({ free, base }: { free: FreeUntilMonthEnd; base: string }) {
  const { savingsRemainingCents } = free.components;
  const { savingsTargetCents } = free.details;
  return (
    <Panel part="savings" title="Guardar" cents={savingsRemainingCents}>
      <p className="text-sm">
        Até {formatLongDay(free.period.to)}. O plano do mês é{' '}
        <Money plain cents={savingsTargetCents} />, e{' '}
        <Money plain cents={savingsTargetCents - savingsRemainingCents} /> já{' '}
        {savingsTargetCents === savingsRemainingCents
          ? 'foram guardados'
          : 'estão guardados ou agendados'}
        .
      </p>
      <TextAction size="sm" href={`${base}/previsao#plano`} className="font-semibold">
        Ver o plano de poupança
      </TextAction>
    </Panel>
  );
}

/** O que já se deve no cartão, e quando sai da conta. */
export function CardsPanel({
  free,
  cards,
  base,
}: {
  free: FreeUntilMonthEnd;
  cards?: CreditCard[];
  base: string;
}) {
  const debts = free.details.cards.filter((card) => card.debtCents > 0);
  return (
    <Panel
      part="cards"
      title={debts.length > 1 ? 'Cartões' : 'Cartão'}
      cents={free.components.cardDebtCents}
    >
      {debts.map(({ accountId, name, debtCents }) => {
        const card = cards?.find((item) => item.accountId === accountId);
        const invoice = card?.currentInvoice;
        return (
          <div key={accountId} className="text-sm">
            {debts.length > 1 && (
              <p className="mt-2 flex justify-between gap-3 text-base font-semibold">
                {name} <Money plain cents={debtCents} />
              </p>
            )}
            <p>
              {invoice && (
                <>
                  Fecha em {formatNearDay(invoice.closingDate)}, sai da conta em{' '}
                  {formatNearDay(invoice.dueDate)}.{' '}
                </>
              )}
              {/* O limite é crédito, e crédito não é dinheiro: é aqui que se confunde. */}
              {card && card.limitCents > 0 && (
                <>
                  Limite livre: <Money plain cents={card.availableCents} />, que é crédito e não
                  entra aqui.
                </>
              )}
            </p>
            <TextAction
              size="sm"
              href={`${base}/cartoes/${accountId}/faturas`}
              className="font-semibold"
            >
              {debts.length > 1 ? `Ver a fatura do ${name}` : 'Ver a fatura'}
            </TextAction>
          </div>
        );
      })}
    </Panel>
  );
}

/** Entrada que não caiu e conta sem estimativa: existem, e o livre não as contou. */
export function NotCounted({
  wsId,
  base,
  incomes,
  unknown,
  canEdit,
}: {
  wsId: string;
  base: string;
  incomes: FreeEntry[];
  unknown: FreeEntry[];
  canEdit: boolean;
}) {
  const entries = [
    ...incomes.map((entry) => ({ entry, income: true })),
    ...unknown.map((entry) => ({ entry, income: false })),
  ].sort((a, b) => a.entry.date.localeCompare(b.entry.date));
  if (entries.length === 0) return null;

  return (
    <section aria-labelledby="nao-conta">
      <h2 id="nao-conta" className="text-lg font-[650]">
        Ainda não conta
      </h2>
      <ul>
        {entries.map(({ entry, income }) => (
          <Entry
            key={entryKey(entry)}
            name={entry.name}
            // Entrada atrasada se confirma no Planejamento, ao lado das outras.
            href={
              income && entry.overdue && entry.plannedItemId ? `${base}/planejamento` : undefined
            }
            cents={entry.amountCents ?? 0}
            signed={income ? 'INCOME' : undefined}
            estimated={entry.estimated}
            state={
              income && entry.overdue
                ? 'overdue'
                : entry.amountCents === null
                  ? 'unestimated'
                  : entry.estimated
                    ? 'estimated'
                    : 'planned'
            }
            note={
              income
                ? entry.overdue
                  ? `, era para ${formatShortDate(entry.date)}, e não conta até cair`
                  : `, ${formatShortDate(entry.date)}, só conta quando cair`
                : `, ${formatShortDate(entry.date)}, fora do livre`
            }
            action={
              !income && canEdit && entry.plannedItemId && entry.plannedDate ? (
                <GiveValue
                  wsId={wsId}
                  plannedItemId={entry.plannedItemId}
                  date={entry.plannedDate}
                  name={entry.name}
                />
              ) : undefined
            }
          />
        ))}
      </ul>
    </section>
  );
}

/** O que já foi. Não muda mais, e por isso não tem corpo: só o contorno. */
export function Gone({
  transactions,
  cardIds,
  base,
}: {
  transactions: Transaction[];
  /** Quais contas são cartão: a compra nele não saiu do saldo. */
  cardIds: ReadonlySet<string>;
  base: string;
}) {
  return (
    <section aria-labelledby="ja-foi" className="border-input border-2 px-4 pt-3.5 pb-3 desk:px-5">
      <h2 id="ja-foi" className="text-lg font-[650]">
        Já foi
      </h2>
      {transactions.length === 0 ? (
        <p className="text-muted-foreground mt-1">
          Nada lançado ainda.{' '}
          <Link href={`${base}/lancar`} className="underline underline-offset-4">
            Lançar o primeiro gasto
          </Link>
        </p>
      ) : (
        <>
          <ul>
            {transactions.map((tx) => {
              const onCard = tx.type === 'EXPENSE' && cardIds.has(tx.accountId);
              return (
                <Entry
                  key={tx.id}
                  name={tx.description}
                  cents={tx.amountCents}
                  signed={tx.type === 'TRANSFER' ? undefined : tx.type}
                  note={
                    <>
                      {onCard && (
                        <span
                          aria-hidden
                          className="bg-credit mr-1.5 inline-block size-3 translate-y-px"
                        />
                      )}
                      {tx.date === today() ? 'hoje' : formatShortDate(tx.date)}
                      {tx.type === 'TRANSFER'
                        ? `, ${tx.accountName} para ${tx.toAccountName ?? 'outra conta'}`
                        : onCard
                          ? ', no cartão'
                          : ''}
                    </>
                  }
                />
              );
            })}
          </ul>
          <TextAction href={`${base}/transacoes`} className="font-semibold">
            Ver o extrato
          </TextAction>
        </>
      )}
    </section>
  );
}
