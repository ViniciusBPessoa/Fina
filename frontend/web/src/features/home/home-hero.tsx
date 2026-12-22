'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { formatMonthLong } from '@/lib/format';

/**
 * O topo do Início: o saldo, antes de qualquer outra coisa.
 *
 * É a pergunta que faz a pessoa abrir o app — "quanto eu tenho?" —, e a
 * resposta é o **saldo em contas**: o dinheiro que está nas contas hoje, sem a
 * dívida do cartão. Não o patrimônio. O patrimônio desconta parcelas que só
 * vencem daqui a dois anos, e era mostrado ao lado de uma previsão de CAIXA:
 * o "saldo final do mês" saía maior que o patrimônio com a sobra negativa, e a
 * tela parecia errada. Agora o número grande e a previsão estão na mesma base,
 * e o patrimônio aparece como o que é — um detalhe, com nome.
 *
 * No celular o bloco é a continuação do cabeçalho (mesma cor, sem borda), como
 * no Nubank; no desktop ele vira um cartão com as três somas do mês ao lado.
 */
export function HomeHero({
  greeting,
  accountsHref,
  failed = false,
  data,
}: {
  greeting: string;
  accountsHref: string;
  /** A busca falhou: o saldo é desconhecido, e não "carregando". */
  failed?: boolean;
  data?: {
    month: string;
    cashCents: number;
    monthEndCashCents: number | null;
    netWorthCents: number;
    incomeCents: number;
    expenseCents: number;
    leftoverCents: number;
  };
}) {
  return (
    <section
      aria-label="Saldo"
      className="bg-hero-gradient text-hero-foreground on-hero -mx-4 px-5 pt-2 pb-7 md:mx-0 md:rounded-3xl md:px-8 md:pt-7 md:pb-8"
    >
      <p className="text-[0.9375rem] font-bold">{greeting}</p>

      <div className="mt-5 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <Link href={accountsHref} className="group block min-w-0 rounded-xl outline-offset-4">
          <span className="text-hero-muted flex items-center gap-1 text-sm font-medium">
            Saldo em contas
            <ChevronRight
              className="size-4 transition-transform group-hover:translate-x-0.5"
              aria-hidden
            />
          </span>
          {data ? (
            <>
              <p className="numeral mt-1 text-[2.25rem] leading-tight font-extrabold md:text-[2.75rem]">
                <Money cents={data.cashCents} />
              </p>
              <p className="text-hero-muted mt-1.5 text-[0.8125rem]">
                {data.monthEndCashCents !== null && (
                  <>
                    Previsto para o fim do mês <Money cents={data.monthEndCashCents} />
                    <span aria-hidden> · </span>
                  </>
                )}
                Patrimônio <Money cents={data.netWorthCents} />
              </p>
            </>
          ) : failed ? (
            <p className="mt-1 text-lg font-bold">Não deu para carregar</p>
          ) : (
            <>
              <Skeleton className="bg-hero-foreground/15 mt-2 h-10 w-56" />
              <Skeleton className="bg-hero-foreground/15 mt-2 h-4 w-64" />
            </>
          )}
        </Link>

        {data && (
          <dl
            className="grid grid-cols-3 gap-3 md:flex md:gap-10"
            aria-label={`Resumo de ${formatMonthLong(data.month)}`}
          >
            <HeroStat label="Entrou" cents={data.incomeCents} />
            <HeroStat label="Saiu" cents={data.expenseCents} />
            <HeroStat label="Sobrou" cents={data.leftoverCents} />
          </dl>
        )}
      </div>
    </section>
  );
}

function HeroStat({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="min-w-0">
      <dt className="text-hero-muted text-xs font-medium md:text-[0.8125rem]">{label}</dt>
      <dd className="numeral mt-0.5 truncate text-[0.9375rem] font-bold md:text-xl">
        <Money cents={cents} />
      </dd>
    </div>
  );
}
