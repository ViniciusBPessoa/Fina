'use client';

import Link from 'next/link';
import type { CreditCard, FreeEntry, FreeUntilMonthEnd, Transaction } from '@fina/contracts';
import { Line, MarginRow } from '@/components/ui/margin-row';
import { Money, PlannedMoney } from '@/components/ui/money';
import { formatMarginDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { entryKey } from './free-account';

interface Row {
  key: string;
  date: string;
  name: string;
  note?: string;
  cents: number;
  type: 'INCOME' | 'EXPENSE';
  estimated?: boolean;
  href?: string;
}

/**
 * O que vem até o fim do mês, por data, com a data na margem.
 *
 * O estado se lê na letra, e a legenda diz como: redondo é certo, itálico é
 * estimativa, negrito (na lista de baixo) já aconteceu. A fatura entra na data
 * em que vence, mesmo sendo no mês que vem: o dinheiro dela já está separado, e
 * quem lê precisa saber até quando.
 */
export function Coming({
  free,
  cards,
  base,
}: {
  free: FreeUntilMonthEnd;
  cards?: CreditCard[];
  base: string;
}) {
  const { details, components, period } = free;

  const rows: Row[] = [
    ...details.outflows.filter((e) => !e.overdue).map((e) => toRow(e, 'EXPENSE')),
    ...details.incomes.map((e) => ({
      ...toRow(e, 'INCOME'),
      // Entrada atrasada se confirma no Planejamento, ao lado das outras.
      href: e.overdue && e.plannedItemId ? `${base}/planejamento` : undefined,
    })),
  ];

  for (const { accountId, name, debtCents } of details.cards) {
    if (debtCents <= 0) continue;
    const invoice = cards?.find((card) => card.accountId === accountId)?.currentInvoice;
    if (!invoice) continue;
    rows.push({
      key: accountId,
      date: invoice.dueDate,
      name: `Fatura, ${name}`,
      note: 'já separada',
      cents: debtCents,
      type: 'EXPENSE',
      href: `${base}/cartoes/${accountId}/faturas`,
    });
  }

  if (components.savingsRemainingCents > 0) {
    rows.push({
      key: 'guardar',
      date: period.to,
      name: 'Guardar',
      note: 'o que falta do plano',
      cents: components.savingsRemainingCents,
      type: 'EXPENSE',
      href: `${base}/previsao#plano`,
    });
  }

  rows.sort((a, b) => a.date.localeCompare(b.date));

  return (
    <section aria-labelledby="o-que-vem">
      <MarginRow>
        <h2
          id="o-que-vem"
          className="font-title text-[1.4rem] leading-tight tracking-tight md:text-[1.6rem]"
        >
          O que vem
        </h2>
        {rows.length > 0 ? (
          <p className="text-muted-foreground mt-1 text-sm">
            Em <b>negrito</b>, o que já aconteceu. Em <i>itálico</i>, estimativa.
          </p>
        ) : (
          <p className="text-muted-foreground mt-1">
            Nada previsto até o fim do mês. O que você já sabe que vai pagar entra no{' '}
            <Link href={`${base}/planejamento`} className="underline underline-offset-4">
              Planejamento
            </Link>
            , e o livre passa a contar com isso.
          </p>
        )}
      </MarginRow>

      <ul className="mt-2">
        {rows.map((row, index) => (
          <li key={row.key}>
            <MarginRow
              compact
              margin={<DayMargin date={row.date} previous={rows[index - 1]?.date} />}
            >
              <Line
                className={cn('py-2', row.estimated && 'italic')}
                name={
                  row.href ? (
                    <Link
                      href={row.href}
                      className="-my-2.5 inline-block py-2.5 underline-offset-4 hover:underline"
                    >
                      {row.name}
                    </Link>
                  ) : (
                    row.name
                  )
                }
                note={row.note}
                value={
                  <>
                    {row.estimated && row.cents > 0 && '≈ '}
                    <PlannedMoney
                      plain
                      cents={row.cents}
                      signed={row.type === 'INCOME' ? 'INCOME' : undefined}
                    />
                  </>
                }
              />
            </MarginRow>
          </li>
        ))}
      </ul>
    </section>
  );
}

function toRow(entry: FreeEntry, type: Row['type']): Row {
  const late = type === 'INCOME' && entry.overdue;
  return {
    key: entryKey(entry),
    date: entry.date,
    name: entry.name,
    note:
      type === 'INCOME'
        ? late
          ? 'era para já ter caído, e não conta até cair'
          : 'só conta quando cair'
        : entry.transactionId
          ? 'pendente'
          : undefined,
    cents: entry.amountCents ?? 0,
    type,
    estimated: entry.estimated,
  };
}

/** O que já foi, em negrito: aconteceu, e não muda mais. */
export function Gone({ transactions, base }: { transactions: Transaction[]; base: string }) {
  return (
    <section aria-labelledby="o-que-ja-foi">
      <MarginRow>
        <h2
          id="o-que-ja-foi"
          className="font-title text-[1.4rem] leading-tight tracking-tight md:text-[1.6rem]"
        >
          O que já foi
        </h2>
        {transactions.length === 0 && (
          <p className="text-muted-foreground mt-1">
            Nada lançado ainda. Escreva o primeiro gasto na linha de baixo.
          </p>
        )}
      </MarginRow>

      <ul className="mt-2">
        {transactions.map((tx, index) => (
          <li key={tx.id}>
            <MarginRow
              compact
              margin={<DayMargin date={tx.date} previous={transactions[index - 1]?.date} />}
            >
              <Line
                className="py-2 font-bold"
                name={tx.description}
                note={
                  tx.type === 'TRANSFER'
                    ? `${tx.accountName} para ${tx.toAccountName ?? 'outra conta'}`
                    : undefined
                }
                value={
                  <Money
                    plain
                    cents={tx.amountCents}
                    signed={tx.type === 'INCOME' ? 'INCOME' : undefined}
                  />
                }
              />
            </MarginRow>
          </li>
        ))}
      </ul>

      {transactions.length > 0 && (
        <MarginRow compact>
          <Link href={`${base}/transacoes`} className="lk">
            Ver o extrato
          </Link>
        </MarginRow>
      )}
    </section>
  );
}

/** A data na margem. Repetida, fica só para quem ouve a tela. */
function DayMargin({ date, previous }: { date: string; previous?: string }) {
  const text = formatMarginDate(date);
  const [weekday, day] = text.includes(', ') ? text.split(', ') : [null, text];
  return (
    <span className={cn('block pt-2 md:pt-1.5', previous === date && 'sr-only')}>
      {weekday && <span className="hidden md:inline">{weekday}, </span>}
      {day}
    </span>
  );
}
