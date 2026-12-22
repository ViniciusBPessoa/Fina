import Link from 'next/link';
import type { FreeUntilMonthEnd } from '@fina/contracts';
import { MarginRow } from '@/components/ui/margin-row';
import { Money } from '@/components/ui/money';
import { formatLongDay, formatMarginDate, plural } from '@/lib/format';

/**
 * O mês não fecha (UC-141, negativo). Informa sem alarme e diz o que fazer.
 *
 * A pergunta de quem lê "faltam 1.900" é "e agora, até quando?". Por isso o
 * texto não repete o buraco: ele diz o que vence antes de o próximo dinheiro
 * chegar, que é o que se decide hoje, e aponta as duas saídas que existem.
 */
export function ShortMonth({ free, base }: { free: FreeUntilMonthEnd; base: string }) {
  if (free.freeCents >= 0) return null;

  const { details, components } = free;
  const income = details.incomes.find((entry) => !entry.overdue && entry.amountCents !== null);
  const until = income?.date ?? free.period.to;
  const before = details.outflows.filter(
    (entry) => entry.overdue || (income ? entry.date < until : true),
  );
  const next = details.outflows.find((entry) => !entry.overdue && entry.date >= until);
  const beforeCents = before.reduce((total, entry) => total + (entry.amountCents ?? 0), 0);
  const savings = components.savingsRemainingCents;
  const short = -free.freeCents;

  return (
    <MarginRow margin={`até ${formatMarginDate(until)}`}>
      <h2 className="font-title text-[1.4rem] leading-tight tracking-tight md:text-[1.6rem]">
        {before.length === 0 ? (
          income ? (
            <>Nada vence antes de cair: {income.name}.</>
          ) : (
            <>Nada mais vence até o fim do mês.</>
          )
        ) : (
          <>
            {income ? 'Antes de cair o próximo dinheiro' : 'Até o fim do mês'}{' '}
            {before.length === 1 ? 'vence' : 'vencem'} {plural(before.length, 'conta', 'contas')},
            de <Money plain cents={beforeCents} className="proportional" />.
          </>
        )}
      </h2>

      <div className="text-muted-foreground mt-2 space-y-2">
        {income && (
          <p>
            {income.name}, <Money plain cents={income.amountCents ?? 0} signed="INCOME" />, é
            esperado em {formatLongDay(income.date)}.
            {before.length === 0 && next && (
              <>
                {' '}
                A primeira conta é {next.name}, em {formatLongDay(next.date)}.
              </>
            )}{' '}
            Até lá, o melhor é não assumir gasto novo.
          </p>
        )}
        {savings > 0 && (
          <p>
            {savings >= short ? (
              <>Deixando para guardar depois, o mês fecha.</>
            ) : (
              <>
                Deixando para guardar depois, faltariam <Money plain cents={short - savings} />.
              </>
            )}
          </p>
        )}
      </div>

      <div className="mt-1.5 flex flex-col items-start">
        <Link href={`${base}/planejamento`} className="lk font-[650] decoration-2">
          Ver o que dá para adiar
        </Link>
        {savings > 0 && (
          <Link href={`${base}/previsao#plano`} className="lk">
            Mudar o plano de poupança
          </Link>
        )}
      </div>
    </MarginRow>
  );
}
