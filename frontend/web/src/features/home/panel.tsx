import Link from 'next/link';
import { Money, PlannedMoney } from '@/components/ui/money';
import type { State } from '@/components/ui/state';
import { StateMark } from '@/components/ui/state-mark';
import { cn } from '@/lib/utils';
import type { Part } from './river';

/** O chão de cada parte: de quem é este dinheiro. */
export const GROUND: Record<Part, string> = {
  bills: 'ground ground-due',
  savings: 'ground ground-saved',
  cards: 'ground ground-credit',
};

/** A mesma cor, para o rio que chega até o quadro. */
export const FILL: Record<Part, string> = {
  bills: 'fill-due',
  savings: 'fill-saved',
  cards: 'fill-credit',
};

/** O quadro onde uma parte se abre: quanto é, e do que ela é feita. */
export function Panel({
  part,
  title,
  cents,
  className,
  children,
}: {
  part: Part;
  title: string;
  cents: number;
  className?: string;
  children?: React.ReactNode;
}) {
  const id = `parte-${part}`;
  return (
    <section
      aria-labelledby={id}
      className={cn('px-4 pt-3.5 pb-4 desk:px-5', GROUND[part], className)}
    >
      <h2 id={id} className="flex flex-wrap justify-between gap-x-3 text-lg font-[650]">
        {title}
        {cents > 0 && <Money plain cents={cents} />}
      </h2>
      {children}
    </section>
  );
}

/** Uma linha do quadro: o que é, quanto é, e em que pé está. */
export function Entry({
  name,
  href,
  cents,
  signed,
  state,
  note,
  estimated,
  action,
}: {
  name: string;
  href?: string;
  cents: number;
  signed?: 'INCOME' | 'EXPENSE';
  state?: State;
  /** Depois da palavra do estado, ou sozinha quando não há estado. */
  note?: React.ReactNode;
  estimated?: boolean;
  /** No lugar do valor que ainda não existe. */
  action?: React.ReactNode;
}) {
  return (
    <li className="border-border grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3.5 border-b py-2 last:border-b-0">
      <span className="break-words">
        {href ? (
          <Link href={href} className="-my-2 inline-block py-2 underline-offset-4 hover:underline">
            {name}
          </Link>
        ) : (
          name
        )}
      </span>
      {action ?? (
        <span className="font-semibold">
          {estimated && cents > 0 && '≈ '}
          <PlannedMoney plain cents={cents} signed={signed} />
        </span>
      )}
      <span className="col-span-full">
        {state ? (
          <StateMark state={state}>{note}</StateMark>
        ) : (
          note && <span className="text-muted-foreground text-sm">{note}</span>
        )}
      </span>
    </li>
  );
}
