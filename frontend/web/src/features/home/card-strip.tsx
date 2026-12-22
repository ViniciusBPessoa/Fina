'use client';

import Link from 'next/link';
import { ChevronRight, CreditCard } from 'lucide-react';
import { useCreditCards } from '@/features/credit-cards/api';
import { Card } from '@/components/ui/card';
import { LoadError } from '@/components/ui/load-error';
import { Money } from '@/components/ui/money';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDayMonth } from '@/lib/format';

/**
 * O cartão de crédito como um bloco próprio, como no Nubank: a fatura atual em
 * destaque, quando fecha e quando vence, e quanto do limite ainda sobra.
 *
 * Sem cartão cadastrado, o bloco não aparece — um "cadastre um cartão" fixo no
 * Início seria propaganda de uma função que nem todo mundo quer usar.
 */
export function CardStrip({ wsId, base }: { wsId: string; base: string }) {
  const cards = useCreditCards(wsId);

  if (cards.isPending) {
    return (
      <Card>
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-3 h-7 w-40" />
        <Skeleton className="mt-4 h-2 w-full" />
      </Card>
    );
  }

  if (!cards.data) return <LoadError queries={[cards]} what="os cartões" />;

  const list = cards.data.cards;
  if (list.length === 0) return null;

  return (
    <div className="space-y-3">
      {list.map((card) => {
        const invoice = card.currentInvoice;
        return (
          <Link
            key={card.accountId}
            href={`${base}/cartoes/${card.accountId}/faturas`}
            className="group block"
          >
            <Card className="transition-shadow group-hover:shadow-raised">
              <div className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2.5 font-bold">
                  <span className="bg-primary-soft text-primary-ink grid size-9 shrink-0 place-items-center rounded-full">
                    <CreditCard className="size-[1.125rem]" aria-hidden />
                  </span>
                  <span className="truncate">{card.name}</span>
                </span>
                <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
              </div>

              {card.openInvoicesCents > 0 && (
                // Fatura fechada e não paga vem antes da atual: é o dinheiro
                // que tem data para sair, e é o que a pessoa veio pagar.
                <p className="bg-warning-soft text-foreground mt-4 flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-[0.8125rem]">
                  <span className="font-semibold">Fatura fechada a pagar</span>
                  <Money cents={card.openInvoicesCents} className="font-bold" />
                </p>
              )}

              <p className="text-muted-foreground mt-4 text-[0.8125rem] font-medium">
                {invoice
                  ? `Fatura atual · fecha ${formatDayMonth(invoice.closingDate)} · vence ${formatDayMonth(invoice.dueDate)}`
                  : 'Nenhuma fatura aberta'}
              </p>
              <p className="numeral mt-0.5 text-2xl font-extrabold">
                <Money cents={invoice?.remainingCents ?? 0} />
              </p>

              {card.limitCents > 0 && (
                <>
                  <Progress
                    className="mt-4"
                    percent={card.percentUsed ?? 0}
                    tone={(card.percentUsed ?? 0) >= 90 ? 'expense' : 'primary'}
                    label={`Limite usado do ${card.name}`}
                  />
                  <p className="text-muted-foreground mt-2 text-[0.8125rem]">
                    Limite disponível{' '}
                    <Money cents={card.availableCents} className="text-foreground font-semibold" />
                  </p>
                </>
              )}
            </Card>
          </Link>
        );
      })}
    </div>
  );
}
