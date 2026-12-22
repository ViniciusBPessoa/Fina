'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { CreditCard, FreeEntry, FreeUntilMonthEnd } from '@fina/contracts';
import { Line } from '@/components/ui/margin-row';
import { Money, PlannedMoney } from '@/components/ui/money';
import { formatLongDay, formatMarginDate, formatMonthLong } from '@/lib/format';
import { cn } from '@/lib/utils';

type Part = 'saldo' | 'contas' | 'cartao' | 'guardar';

/**
 * "Livre até o fim do mês" (UC-141) escrito como uma conta em voz alta: quanto
 * há, quanto já tem dono, e o que sobra.
 *
 * Cada parcela é um verso que se abre no lugar e mostra do que é feita. Os
 * outros escurecem, e o número grande continua à vista: a explicação nunca tira
 * da tela o que ela explica.
 */
export function FreeHeadline({ free, className }: { free: FreeUntilMonthEnd; className?: string }) {
  const short = free.freeCents < 0;
  const month = monthName(free);

  return (
    <div className={className}>
      <h1 className="font-title text-[2.1rem] leading-[1.18] tracking-[-0.018em] md:text-[3.2rem]">
        {short ? (
          <>
            Faltam{' '}
            <mark className="marker-under">
              <Money plain cents={-free.freeCents} className="proportional" />
            </mark>{' '}
            para {month} fechar.
          </>
        ) : (
          <>
            Você tem{' '}
            <mark className="marker">
              <Money plain cents={free.freeCents} className="proportional" />
            </mark>{' '}
            livres até o fim do mês.
          </>
        )}
      </h1>
      {short && (
        <p className="text-muted-foreground mt-2.5">
          Livre até o fim do mês: <Money plain cents={free.freeCents} />
        </p>
      )}
    </div>
  );
}

export function FreeAccount({
  free,
  cards,
  base,
}: {
  free: FreeUntilMonthEnd;
  /** Só para dizer quando a fatura vence e quanto há de limite. */
  cards?: CreditCard[];
  base: string;
}) {
  const [open, setOpen] = useState<Part | null>(null);
  const { components, details } = free;
  const bills = components.pendingOutflowCents + components.plannedOutflowCents;
  const month = monthName(free);

  const amount = (cents: number, part: Part) => (
    <Money
      plain
      cents={cents}
      className={cn('proportional tappable', open === part && 'border-solid')}
    />
  );

  /** Os versos que têm valor, na ordem. O primeiro abre a frase; o último a fecha. */
  const parts: Array<{
    part: Part;
    text: (lead: string) => React.ReactNode;
    body: React.ReactNode;
  }> = [];

  if (bills > 0) {
    parts.push({
      part: 'contas',
      text: (lead) => (
        <>
          {lead}
          {amount(bills, 'contas')} para o que falta pagar
        </>
      ),
      body: details.outflows
        .filter((entry) => entry.amountCents !== null)
        .map((entry) => <BillLine key={entryKey(entry)} entry={entry} />),
    });
  }
  if (components.cardDebtCents > 0) {
    parts.push({
      part: 'cartao',
      text: (lead) => (
        <>
          {lead}
          {amount(components.cardDebtCents, 'cartao')} para o cartão
        </>
      ),
      body: details.cards
        .filter((card) => card.debtCents > 0)
        .map((card) => (
          <CardLine
            key={card.accountId}
            name={card.name}
            debtCents={card.debtCents}
            card={cards?.find((c) => c.accountId === card.accountId)}
            href={`${base}/cartoes/${card.accountId}/faturas`}
          />
        )),
    });
  }
  if (components.savingsRemainingCents > 0) {
    parts.push({
      part: 'guardar',
      text: (lead) => (
        <>
          {lead}
          {amount(components.savingsRemainingCents, 'guardar')} para guardar
        </>
      ),
      body: (
        <>
          <Line
            name={`Seu plano para ${month}`}
            value={<Money plain cents={details.savingsTargetCents} />}
          />
          <Line
            name="Já guardado ou agendado"
            value={
              <Money plain cents={details.savingsTargetCents - components.savingsRemainingCents} />
            }
          />
          <Link href={`${base}/previsao#plano`} className="lk">
            Ver o plano de poupança
          </Link>
        </>
      ),
    });
  }

  const verse = (part: Part, text: React.ReactNode, body: React.ReactNode) => (
    <div key={part}>
      <button
        type="button"
        aria-expanded={open === part}
        onClick={() => setOpen(open === part ? null : part)}
        className={cn(
          'block min-h-[46px] w-full py-1 text-left transition-colors',
          open !== null && open !== part && 'text-muted-foreground',
        )}
      >
        {text}
      </button>
      {open === part && (
        <div className="animate-open pt-0.5 pb-4 pl-4 text-base md:pl-6">{body}</div>
      )}
    </div>
  );

  return (
    <div className="mt-5 text-[1.2rem] leading-[1.35] md:mt-7 md:text-[1.35rem]">
      {verse(
        'saldo',
        <>Nas contas há {amount(components.balanceCents, 'saldo')}.</>,
        <>
          {details.accounts.map((account) => (
            <Line
              key={account.accountId}
              name={account.name}
              value={<Money plain cents={account.balanceCents} />}
            />
          ))}
          <p className="text-muted-foreground text-sm">
            A poupança e os investimentos ficam de fora.
          </p>
          <Link href={`${base}/contas`} className="lk">
            Ver as contas
          </Link>
        </>,
      )}

      {parts.length === 0 ? (
        <p className="py-1">Ainda não há nada separado.</p>
      ) : (
        parts.map(({ part, text, body }, index) => {
          const first = index === 0;
          const last = index === parts.length - 1;
          return verse(
            part,
            <>
              {text(first ? 'Separei ' : last ? 'e ' : '')}
              {last ? '.' : index === parts.length - 2 ? '' : ','}
            </>,
            body,
          );
        })
      )}
    </div>
  );
}

function BillLine({ entry }: { entry: FreeEntry }) {
  return (
    <Line
      name={
        <span className={cn(entry.overdue && 'overdue', entry.estimated && 'italic')}>
          {entry.name}
        </span>
      }
      note={
        entry.overdue
          ? `venceu ${formatMarginDate(entry.date)}`
          : `${formatMarginDate(entry.date)}${entry.estimated ? ', estimativa' : ''}`
      }
      value={
        <span className={cn(entry.estimated && 'italic')}>
          {entry.estimated && '≈ '}
          <PlannedMoney plain cents={entry.amountCents ?? 0} />
        </span>
      }
    />
  );
}

/** O limite é crédito, e crédito não é dinheiro: o texto diz, porque é aqui que se confunde. */
function CardLine({
  name,
  debtCents,
  card,
  href,
}: {
  name: string;
  debtCents: number;
  card?: CreditCard;
  href: string;
}) {
  const invoice = card?.currentInvoice;
  return (
    <div className="pb-1">
      <Line name={name} value={<Money plain cents={debtCents} />} />
      <p className="text-muted-foreground text-sm">
        {invoice && (
          <>
            A fatura fecha em {formatLongDay(invoice.closingDate)} e vence em{' '}
            {formatLongDay(invoice.dueDate)}.{' '}
          </>
        )}
        {card && card.limitCents > 0 && (
          <>
            Limite livre: <Money plain cents={card.availableCents} />, que é crédito e não entra
            aqui.
          </>
        )}
      </p>
      <Link href={href} className="lk">
        Ver a fatura
      </Link>
    </div>
  );
}

export function entryKey(entry: FreeEntry): string {
  return entry.transactionId ?? `${entry.plannedItemId}-${entry.plannedDate}`;
}

/** O mês do período. Com `monthStartDay` no meio do mês, é o do fim dele. */
export function monthName(free: FreeUntilMonthEnd): string {
  return formatMonthLong(free.period.to.slice(0, 7)).split(' ')[0]!;
}
