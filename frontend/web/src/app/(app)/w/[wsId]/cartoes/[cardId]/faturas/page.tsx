'use client';

/**
 * UC-066 a UC-071 — a fatura.
 *
 * A fatura aberta fica na URL (`?fatura=`), como todo recorte do Fina: o link
 * da fatura de outubro é compartilhável e sobrevive ao reload.
 *
 * A ordem dos números na tela é a ordem da conta: saldo anterior, compras,
 * total devido, pagamentos, o que falta. É como a fatura de papel é lida, e é
 * o que permite conferir linha a linha com a do banco.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { parseAsString, useQueryState } from 'nuqs';
import { ArrowLeft, Receipt, Trash2 } from 'lucide-react';
import type { InvoiceSummary, Transaction } from '@fina/contracts';
import { today } from '@fina/utils';
import { useWorkspace } from '@/providers/workspace-provider';
import {
  useCreditCard,
  useInvoice,
  useInvoices,
  usePayInvoice,
  useRemovePayment,
} from '@/features/credit-cards/api';
import { SITUATION_LABEL, SITUATION_TONE } from '@/features/credit-cards/labels';
import { ApiError } from '@/lib/api-client';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { LoadError } from '@/components/ui/load-error';
import { MoneyInput } from '@/components/ui/money-input';
import { formatCents, formatDate, formatDayMonth, formatMonthLong, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

import { Money } from '@/components/ui/money';
export default function InvoicesPage() {
  const ws = useWorkspace();
  const params = useParams<{ cardId: string }>();
  const cardId = params.cardId;

  const card = useCreditCard(ws.workspaceId, cardId);
  const invoices = useInvoices(ws.workspaceId, cardId);

  const [selected, setSelected] = useQueryState('fatura', parseAsString);
  const list = invoices.data?.invoices ?? [];

  /**
   * Sem escolha na URL, abre a ATUAL: a fatura em que uma compra de hoje cairia,
   * que quem sabe é a API.
   *
   * Abria a primeira da lista, e a lista vem da mais distante para a mais
   * antiga. Com uma compra parcelada em doze vezes, era a fatura de daqui a um
   * ano. Se a atual ainda não nasceu (nenhuma compra no ciclo), vale a última
   * que já fechou, e, num cartão que só tem futuro, a mais próxima.
   */
  const fallback = list.find((invoice) => invoice.closingDate <= today()) ?? list.at(-1);
  const current =
    selected ?? (card.isPending ? null : (card.data?.currentInvoice?.id ?? fallback?.id ?? null));
  const detail = useInvoice(ws.workspaceId, current);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href={`/w/${ws.workspaceId}/cartoes`}
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Cartões
          </Link>
          <h1 className="mt-1 text-[1.375rem] leading-8 font-semibold tracking-tight">
            {card.data?.name ?? 'Faturas'}
          </h1>
          {card.data && (
            <p className="text-muted-foreground mt-1 text-sm">
              Fecha dia {card.data.closingDay} · vence dia {card.data.dueDay}
              {card.data.limitCents > 0 && (
                <>
                  {' · '}
                  <Money cents={card.data.availableCents} /> disponíveis
                </>
              )}
            </p>
          )}
        </div>
      </header>

      <LoadError queries={[card, invoices, detail]} what="as faturas" />

      {invoices.data && invoices.data.invoices.length === 0 && (
        <EmptyState
          icon={Receipt}
          title="Nenhuma fatura ainda"
          description="A primeira fatura nasce junto com a primeira compra lançada neste cartão."
        />
      )}

      {invoices.data && invoices.data.invoices.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
          <nav aria-label="Faturas" className="space-y-1">
            {invoices.data.invoices.map((invoice) => (
              <InvoiceRow
                key={invoice.id}
                invoice={invoice}
                active={invoice.id === current}
                onSelect={() => void setSelected(invoice.id)}
              />
            ))}
          </nav>

          <div className="min-w-0">
            {detail.data && <InvoiceDetailView invoice={detail.data} cardId={cardId} />}
            {detail.isPending && <p className="text-muted-foreground text-sm">Carregando…</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function InvoiceRow({
  invoice,
  active,
  onSelect,
}: {
  invoice: InvoiceSummary;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'border-border w-full rounded-md border px-3 py-2 text-left transition',
        active ? 'border-primary bg-accent' : 'hover:bg-accent',
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{formatMonthLong(invoice.referenceMonth)}</span>
        <Badge tone={SITUATION_TONE[invoice.situation]}>{SITUATION_LABEL[invoice.situation]}</Badge>
      </div>
      <p className="mt-0.5 text-sm tabular-nums">
        <Money cents={invoice.totalDueCents} />
      </p>
    </button>
  );
}

function InvoiceDetailView({
  invoice,
  cardId,
}: {
  invoice: ReturnType<typeof useInvoice>['data'] & object;
  cardId: string;
}) {
  const ws = useWorkspace();
  const [paying, setPaying] = useState(false);
  const [removing, setRemoving] = useState<Transaction | null>(null);
  const removePayment = useRemovePayment(ws.workspaceId);

  const paid = invoice.situation === 'PAID';

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Fatura de {formatMonthLong(invoice.referenceMonth)}</CardTitle>
            <CardDescription className="mt-1">
              {/* O tempo do verbo segue o `status`, não a data: uma fatura que
                  ainda não fechou mas cuja data já passou (o cron roda 00:10)
                  não pode dizer "fechou". */}
              {invoice.status === 'CLOSED' ? 'Fechou' : 'Fecha'} em{' '}
              {formatDate(invoice.closingDate)} · vence em {formatDate(invoice.dueDate)}
            </CardDescription>
          </div>
          <Badge tone={SITUATION_TONE[invoice.situation]}>
            {SITUATION_LABEL[invoice.situation]}
          </Badge>
        </div>

        <dl className="mt-5 space-y-2 text-sm">
          {invoice.previousBalanceCents > 0 && (
            <div className="flex items-baseline justify-between">
              <dt className="text-muted-foreground">Saldo da fatura anterior</dt>
              <dd className="tabular-nums">
                <Money cents={invoice.previousBalanceCents} />
              </dd>
            </div>
          )}
          <div className="flex items-baseline justify-between">
            <dt className="text-muted-foreground">Compras do período</dt>
            <dd className="tabular-nums">
              <Money cents={invoice.purchasesCents} />
            </dd>
          </div>
          <div className="border-border flex items-baseline justify-between border-t pt-2 font-medium">
            <dt>Total devido</dt>
            <dd className="tabular-nums">
              <Money cents={invoice.totalDueCents} />
            </dd>
          </div>
          {invoice.paymentsCents > 0 && (
            <div className="flex items-baseline justify-between">
              <dt className="text-muted-foreground">Já pago</dt>
              <dd className="text-income tabular-nums">
                − <Money cents={invoice.paymentsCents} />
              </dd>
            </div>
          )}
          <div className="border-border flex items-baseline justify-between border-t pt-2">
            <dt className="font-medium">{paid ? 'Nada a pagar' : 'Falta pagar'}</dt>
            <dd className={cn('text-lg font-semibold tabular-nums', !paid && 'text-expense')}>
              <Money cents={invoice.remainingCents} />
            </dd>
          </div>
        </dl>

        {/* O que sobra é carregado para a fatura seguinte — dito na tela, e não
            só no domínio: sem isso, quem paga metade acha que a outra metade
            sumiu. */}
        {invoice.situation === 'PARTIAL' && (
          <Alert tone="info" className="mt-4">
            Os <Money cents={invoice.remainingCents} /> que faltam entram como saldo anterior da
            próxima fatura. Nada se perde.
          </Alert>
        )}

        {ws.canEdit && invoice.remainingCents > 0 && (
          <div className="mt-4">
            <Button onClick={() => setPaying(true)}>Pagar fatura</Button>
          </div>
        )}
      </Card>

      <Card flush>
        <div className="p-6 pb-3">
          <CardTitle>Lançamentos</CardTitle>
          <CardDescription className="mt-1">
            {plural(invoice.transactions.length, 'lançamento', 'lançamentos')} nesta fatura.
          </CardDescription>
        </div>

        {invoice.transactions.length === 0 ? (
          <p className="text-muted-foreground px-6 pb-6 text-sm">Nenhuma compra neste período.</p>
        ) : (
          <ul className="text-sm">
            {invoice.transactions.map((t) => (
              <li
                key={t.id}
                className="border-border flex items-baseline justify-between gap-3 border-t px-6 py-2.5"
              >
                <span className="min-w-0">
                  <span className="text-muted-foreground mr-2 tabular-nums">
                    {formatDayMonth(t.date)}
                  </span>
                  <span className="truncate">{t.description}</span>
                  {t.categoryName && (
                    <span className="text-muted-foreground ml-2 text-xs">{t.categoryName}</span>
                  )}
                </span>
                <span className={cn('shrink-0 tabular-nums', t.type === 'INCOME' && 'text-income')}>
                  {t.type === 'INCOME' ? '− ' : ''}
                  <Money cents={t.amountCents} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {invoice.payments.length > 0 && (
        <Card flush>
          <div className="p-6 pb-3">
            <CardTitle>Pagamentos</CardTitle>
            <CardDescription className="mt-1">
              Remover um pagamento reabre a fatura — nada é recalculado à mão.
            </CardDescription>
          </div>

          <ul className="text-sm">
            {invoice.payments.map((payment) => (
              <li
                key={payment.id}
                className="border-border flex items-center justify-between gap-3 border-t px-6 py-2.5"
              >
                <span>
                  <span className="text-muted-foreground mr-2 tabular-nums">
                    {formatDayMonth(payment.date)}
                  </span>
                  {payment.accountName}
                  {payment.status === 'PENDING' && (
                    <Badge tone="muted" className="ml-2">
                      Agendado
                    </Badge>
                  )}
                </span>
                <span className="flex items-center gap-3">
                  <span className="tabular-nums">
                    <Money cents={payment.amountCents} />
                  </span>
                  {ws.canEdit && (
                    <button
                      type="button"
                      aria-label={`Remover o pagamento de ${formatCents(payment.amountCents)}`}
                      onClick={() => setRemoving(payment)}
                      className="text-muted-foreground hover:text-expense"
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <PayDialog
        open={paying}
        onClose={() => setPaying(false)}
        invoiceId={invoice.id}
        remainingCents={invoice.remainingCents}
        cardId={cardId}
      />

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          removePayment.mutate(
            { invoiceId: invoice.id, txId: removing.id },
            { onSuccess: () => setRemoving(null) },
          );
        }}
        title="Remover o pagamento?"
        message={
          <>
            A fatura volta a constar como não paga e o valor some do extrato da conta de origem.
            Nada mais é alterado: o total e a situação são recalculados na leitura.
          </>
        }
        confirmLabel="Remover"
        pending={removePayment.isPending}
      />
    </div>
  );
}

function PayDialog({
  open,
  onClose,
  invoiceId,
  remainingCents,
  cardId,
}: {
  open: boolean;
  onClose: () => void;
  invoiceId: string;
  remainingCents: number;
  cardId: string;
}) {
  const ws = useWorkspace();
  const card = useCreditCard(ws.workspaceId, cardId);
  const pay = usePayInvoice(ws.workspaceId);

  const [amountCents, setAmountCents] = useState<number | null>(remainingCents);
  const [date, setDate] = useState(today());
  const [error, setError] = useState<string | null>(null);

  const partial = amountCents !== null && amountCents > 0 && amountCents < remainingCents;

  async function submit() {
    setError(null);
    try {
      await pay.mutateAsync({
        invoiceId,
        input: { amountCents: amountCents ?? 0, date, status: 'CLEARED' },
      });
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível registrar o pagamento.');
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Pagar a fatura"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            onClick={() => void submit()}
            disabled={pay.isPending || amountCents === null || amountCents <= 0}
          >
            Registrar pagamento
          </Button>
        </>
      }
    >
      {error && <Alert tone="error">{error}</Alert>}

      <MoneyInput label="Valor" valueCents={amountCents} onValueChange={setAmountCents} autoFocus />
      <Input label="Data" type="date" value={date} onChange={(e) => setDate(e.target.value)} />

      <p className="text-muted-foreground text-xs">
        Sai de {card.data?.paymentAccountName ?? 'a conta de pagamento do cartão'}. O pagamento é
        uma transferência, não uma despesa: a compra já foi contada no mês em que aconteceu.
      </p>

      {partial && (
        <Alert tone="info">
          Pagamento parcial. Os <Money cents={remainingCents - (amountCents ?? 0)} /> restantes
          entram como saldo anterior da próxima fatura.
        </Alert>
      )}
    </Dialog>
  );
}
