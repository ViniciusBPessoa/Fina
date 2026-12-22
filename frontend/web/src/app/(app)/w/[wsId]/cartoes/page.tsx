'use client';

/**
 * UC-065 e UC-072 — os cartões.
 *
 * A pergunta que esta tela responde primeiro é "quanto ainda posso gastar", e
 * por isso o limite disponível é o número grande, não o valor da fatura. Quem
 * abre a tela de cartão no meio do mês quer decidir se pode comprar — o total
 * da fatura é a resposta de outra pergunta, e ela vem logo abaixo.
 */

import Link from 'next/link';
import { CreditCard as CreditCardIcon } from 'lucide-react';
import type { CreditCard } from '@fina/contracts';
import { useWorkspace } from '@/providers/workspace-provider';
import { useCreditCards } from '@/features/credit-cards/api';
import { Badge } from '@/components/ui/badge';
import { Card, CardDescription, CardTitle, cardLinkClass } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { SITUATION_LABEL, SITUATION_TONE } from '@/features/credit-cards/labels';
import { formatDate, formatMonthLong } from '@/lib/format';
import { cn } from '@/lib/utils';

import { Money } from '@/components/ui/money';
export default function CardsPage() {
  const ws = useWorkspace();
  const cards = useCreditCards(ws.workspaceId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cartões"
        description="Quanto ainda dá para gastar, e o que já está na fatura."
      />

      <LoadError queries={[cards]} what="os cartões" />

      {cards.data && cards.data.cards.length === 0 && (
        <Card>
          <EmptyState
            icon={CreditCardIcon}
            title="Nenhum cartão cadastrado"
            description="Cadastre uma conta do tipo cartão de crédito, com dia de fechamento e vencimento, para acompanhar as faturas aqui."
          />
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {cards.data?.cards.map((card) => (
          <CardSummary key={card.accountId} card={card} wsId={ws.workspaceId} />
        ))}
      </div>
    </div>
  );
}

function CardSummary({ card, wsId }: { card: CreditCard; wsId: string }) {
  const invoice = card.currentInvoice;

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <CardTitle>{card.name}</CardTitle>
          <CardDescription className="mt-1">
            Fecha dia {card.closingDay} · vence dia {card.dueDay}
          </CardDescription>
        </div>
        <Link
          href={`/w/${wsId}/cartoes/${card.accountId}/faturas`}
          className={cn(cardLinkClass, 'shrink-0')}
        >
          Ver faturas
        </Link>
      </div>

      <div className="mt-5">
        <p className="text-muted-foreground text-xs">Disponível para gastar</p>
        <p
          className={cn(
            'text-3xl font-semibold tabular-nums',
            card.availableCents === 0 && card.limitCents > 0 && 'text-expense',
          )}
        >
          {card.limitCents > 0 ? <Money cents={card.availableCents} /> : '—'}
        </p>
        <p className="text-muted-foreground mt-1 text-xs">
          {card.limitCents > 0 ? (
            <>
              <Money cents={card.usedCents} /> usados de <Money cents={card.limitCents} />
            </>
          ) : (
            'Cadastre o limite do cartão para acompanhar quanto sobra.'
          )}
        </p>
      </div>

      {/* A barra só existe quando há limite: sem ele, `percentUsed` é `null` e
          desenhar uma barra vazia sugeriria que não há nada gasto. */}
      {card.percentUsed !== null && (
        <div
          className="bg-muted mt-3 h-2 w-full overflow-hidden rounded-full"
          role="progressbar"
          aria-valuenow={card.percentUsed}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Limite usado do ${card.name}`}
        >
          <div
            className={cn(
              'h-full rounded-full',
              card.percentUsed >= 100 ? 'bg-expense-vivid' : 'bg-primary',
            )}
            style={{ width: `${Math.min(100, card.percentUsed)}%` }}
          />
        </div>
      )}

      <dl className="border-border mt-4 space-y-2 border-t pt-4 text-sm">
        <div className="flex items-baseline justify-between">
          <dt className="text-muted-foreground">Faturas em aberto</dt>
          <dd className="tabular-nums">
            <Money cents={card.openInvoicesCents} />
          </dd>
        </div>
        <div className="flex items-baseline justify-between">
          <dt className="text-muted-foreground">Compras ainda não faturadas</dt>
          <dd className="tabular-nums">
            <Money cents={card.unbilledCents} />
          </dd>
        </div>
      </dl>

      {invoice && (
        <div className="border-border mt-4 border-t pt-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-medium">
              Fatura de {formatMonthLong(invoice.referenceMonth)}
            </span>
            <Badge tone={SITUATION_TONE[invoice.situation]}>
              {SITUATION_LABEL[invoice.situation]}
            </Badge>
          </div>
          <p className="mt-1 text-lg font-medium tabular-nums">
            <Money cents={invoice.totalDueCents} />
          </p>
          <p className="text-muted-foreground text-xs">
            Fecha em {formatDate(invoice.closingDate)} · vence em {formatDate(invoice.dueDate)}
          </p>
        </div>
      )}
    </Card>
  );
}
