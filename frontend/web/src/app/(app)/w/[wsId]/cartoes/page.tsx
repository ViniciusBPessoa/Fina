'use client';

/**
 * UC-065 e UC-072 — os cartões.
 *
 * O número desta tela é o LIMITE livre, e o texto diz que é crédito: ele não é
 * saldo nem entra no "livre até o fim do mês". São as duas quantias mais fáceis
 * de confundir do app, e só uma delas é dinheiro que existe.
 */

import Link from 'next/link';
import type { CreditCard } from '@fina/contracts';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader, CardTitle, cardLinkClass } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError } from '@/components/ui/load-error';
import { Line } from '@/components/ui/margin-row';
import { Money } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { SkeletonRows } from '@/components/ui/skeleton';
import { useCreditCards } from '@/features/credit-cards/api';
import { SITUATION_LABEL, SITUATION_TONE } from '@/features/credit-cards/labels';
import { formatDayMonth, formatMonthLong } from '@/lib/format';
import { useWorkspace } from '@/providers/workspace-provider';

export default function CardsPage() {
  const ws = useWorkspace();
  const cards = useCreditCards(ws.workspaceId);

  return (
    <div className="mx-auto max-w-[44rem] space-y-10">
      <PageHeader
        title="Cartões"
        description="Limite é crédito, e não dinheiro: ele não entra no que está livre até o fim do mês. O que você já comprou, entra."
      />

      <LoadError queries={[cards]} what="os cartões" />
      {cards.isPending && <SkeletonRows rows={5} />}

      {cards.data?.cards.length === 0 && (
        <EmptyState
          title="Nenhum cartão cadastrado"
          description="Cadastre uma conta do tipo cartão de crédito, com dia de fechamento e vencimento, para acompanhar as faturas aqui."
          action={
            <Link href={`/w/${ws.workspaceId}/contas`} className="lk">
              Ir para Contas
            </Link>
          }
        />
      )}

      {cards.data?.cards.map((card) => (
        <CardSummary key={card.accountId} card={card} wsId={ws.workspaceId} />
      ))}
    </div>
  );
}

function CardSummary({ card, wsId }: { card: CreditCard; wsId: string }) {
  const invoice = card.currentInvoice;

  return (
    <Card>
      <CardHeader
        className="mb-2"
        action={
          <Link href={`/w/${wsId}/cartoes/${card.accountId}/faturas`} className={cardLinkClass}>
            Ver as faturas
          </Link>
        }
      >
        <CardTitle>{card.name}</CardTitle>
      </CardHeader>

      {card.limitCents > 0 ? (
        <p className="text-[1.2rem]">
          Limite livre: <Money cents={card.availableCents} className="proportional font-[650]" />{' '}
          <span className="text-muted-foreground">
            de <Money cents={card.limitCents} className="proportional" />
          </span>
        </p>
      ) : (
        <p className="text-muted-foreground">
          Cadastre o limite do cartão para acompanhar quanto sobra.
        </p>
      )}

      {/* A barra só existe quando há limite: sem ele, `percentUsed` é `null` e
          desenhar uma barra vazia sugeriria que não há nada gasto. */}
      {card.percentUsed !== null && (
        <Progress
          className="mt-3"
          percent={card.percentUsed}
          label={`Limite usado do ${card.name}`}
        />
      )}

      <div className="mt-4">
        {card.openInvoicesCents > 0 && (
          // Fatura fechada e não paga vem antes da atual: é o dinheiro que tem
          // data para sair, e é o que a pessoa veio pagar.
          <Line
            name={<span className="overdue">Faturas fechadas a pagar</span>}
            value={<Money cents={card.openInvoicesCents} className="font-bold" />}
          />
        )}
        {invoice && (
          <Line
            name={
              <>
                Fatura de {formatMonthLong(invoice.referenceMonth)}{' '}
                <Badge tone={SITUATION_TONE[invoice.situation]}>
                  {SITUATION_LABEL[invoice.situation]}
                </Badge>
              </>
            }
            note={`fecha em ${formatDayMonth(invoice.closingDate)}, vence em ${formatDayMonth(invoice.dueDate)}`}
            value={<Money cents={invoice.totalDueCents} />}
          />
        )}
        <Line name="Compras ainda não faturadas" value={<Money cents={card.unbilledCents} />} />
      </div>
    </Card>
  );
}
