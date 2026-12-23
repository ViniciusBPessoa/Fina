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
import { useParams } from 'next/navigation';
import { parseAsString, useQueryState } from 'nuqs';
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
import { BackLink } from '@/components/ui/back-link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription } from '@/components/ui/card';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { LoadError } from '@/components/ui/load-error';
import { Line } from '@/components/ui/margin-row';
import { Money } from '@/components/ui/money';
import { MoneyInput } from '@/components/ui/money-input';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { SkeletonRows } from '@/components/ui/skeleton';
import { formatDate, formatDayMonth, formatMonthLong, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { TextAction } from '@/components/ui/text-action';
import { SectionTitle } from '@/components/ui/section-title';
import { Page } from '@/components/ui/page';
import { InState } from '@/components/ui/state';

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
    <Page width="wide" className="space-y-8">
      <div>
        <BackLink href={`/w/${ws.workspaceId}/cartoes`} label="Cartões" />
        <PageHeader
          title={card.data?.name ?? 'Faturas'}
          description={
            card.data && (
              <>
                Fecha no dia {card.data.closingDay} e vence no dia {card.data.dueDay}.
                {card.data.limitCents > 0 && (
                  <>
                    {' '}
                    Limite livre: <Money cents={card.data.availableCents} />.
                  </>
                )}
              </>
            )
          }
        />
      </div>

      <LoadError queries={[card, invoices, detail]} what="as faturas" />

      {invoices.data && invoices.data.invoices.length === 0 && (
        <EmptyState
          title="Nenhuma fatura ainda"
          description="A primeira fatura nasce junto com a primeira compra lançada neste cartão."
        />
      )}

      {invoices.data && invoices.data.invoices.length > 0 && (
        <div className="grid gap-x-14 gap-y-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <InvoicePicker
            invoices={invoices.data.invoices}
            current={current}
            onSelect={(id) => void setSelected(id)}
          />

          <div className="min-w-0">
            {detail.data && <InvoiceDetailView invoice={detail.data} cardId={cardId} />}
            {detail.isPending && <SkeletonRows rows={6} />}
          </div>
        </div>
      )}
    </Page>
  );
}

/**
 * Escolher a fatura. No computador é uma lista ao lado; no celular, um seletor:
 * com a lista por cima, a fatura aberta ficava abaixo de doze outras.
 */
function InvoicePicker({
  invoices,
  current,
  onSelect,
}: {
  invoices: InvoiceSummary[];
  current: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <>
      <Select
        label="Fatura"
        className="lg:hidden"
        value={current ?? ''}
        onChange={(event) => onSelect(event.target.value)}
      >
        {invoices.map((invoice) => (
          <option key={invoice.id} value={invoice.id}>
            {formatMonthLong(invoice.referenceMonth)} ({SITUATION_LABEL[invoice.situation]})
          </option>
        ))}
      </Select>

      <nav aria-label="Faturas" className="hidden lg:block">
        {invoices.map((invoice) => (
          <button
            key={invoice.id}
            type="button"
            onClick={() => onSelect(invoice.id)}
            aria-current={invoice.id === current ? 'true' : undefined}
            className="group block min-h-target w-full py-2 text-left"
          >
            <span
              className={cn(
                'block decoration-1 underline-offset-4 group-hover:underline',
                invoice.id === current && 'font-bold',
              )}
            >
              {formatMonthLong(invoice.referenceMonth)}
            </span>
            <span className="text-muted-foreground flex justify-between gap-3 text-sm">
              <Badge tone={SITUATION_TONE[invoice.situation]} className="text-sm">
                {SITUATION_LABEL[invoice.situation]}
              </Badge>
              <Money cents={invoice.totalDueCents} />
            </span>
          </button>
        ))}
      </nav>
    </>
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
    <div className="space-y-12">
      <Card>
        <SectionTitle>
          Fatura de {formatMonthLong(invoice.referenceMonth)}{' '}
          <Badge tone={SITUATION_TONE[invoice.situation]} className="text-base tracking-normal">
            {SITUATION_LABEL[invoice.situation]}
          </Badge>
        </SectionTitle>
        <CardDescription className="mt-1">
          {/* O tempo do verbo segue o `status`, não a data: uma fatura que ainda
              não fechou mas cuja data já passou (o cron roda 00:10) não pode dizer
              "fechou". */}
          {invoice.status === 'CLOSED' ? 'Fechou' : 'Fecha'} em {formatDate(invoice.closingDate)} e
          vence em {formatDate(invoice.dueDate)}.
        </CardDescription>

        <div className="mt-5">
          {invoice.previousBalanceCents > 0 && (
            <Line
              name="Saldo da fatura anterior"
              value={<Money cents={invoice.previousBalanceCents} />}
            />
          )}
          <Line name="Compras do período" value={<Money cents={invoice.purchasesCents} />} />
          {invoice.paymentsCents > 0 && (
            <>
              <Line name="Total devido" value={<Money cents={invoice.totalDueCents} />} />
              <Line
                name="Já pago"
                value={
                  <>
                    − <Money cents={invoice.paymentsCents} />
                  </>
                }
              />
            </>
          )}
          <Line
            className="border-foreground mt-2 border-t-2 pt-3 type-lead font-bold"
            name={paid ? 'Nada a pagar' : 'Falta pagar'}
            value={<Money cents={invoice.remainingCents} />}
          />
        </div>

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

      <Card>
        <SectionTitle>Lançamentos</SectionTitle>
        <CardDescription className="mt-1 mb-3">
          {plural(invoice.transactions.length, 'lançamento', 'lançamentos')} nesta fatura.
        </CardDescription>

        <ul>
          {invoice.transactions.map((t) => (
            <li key={t.id} className="grid grid-cols-[3.6rem_minmax(0,1fr)] gap-x-3">
              <span className="text-muted-foreground pt-[0.55rem] text-sm">
                {formatDayMonth(t.date)}
              </span>
              <Line
                name={<InState state="confirmed">{t.description}</InState>}
                note={t.categoryName}
                value={
                  <InState state="confirmed">
                    {/* Estorno abate a fatura. Não é entrada, e não usa a cor dela. */}
                    {t.type === 'INCOME' && '− '}
                    <Money cents={t.amountCents} />
                  </InState>
                }
              />
            </li>
          ))}
        </ul>
      </Card>

      {invoice.payments.length > 0 && (
        <Card>
          <SectionTitle>Pagamentos</SectionTitle>
          <CardDescription className="mt-1 mb-3">
            Remover um pagamento reabre a fatura.
          </CardDescription>

          <ul>
            {invoice.payments.map((payment) => (
              <li key={payment.id} className="grid grid-cols-[3.6rem_minmax(0,1fr)] gap-x-3">
                <span className="text-muted-foreground pt-[0.55rem] text-sm">
                  {formatDayMonth(payment.date)}
                </span>
                <div>
                  <Line
                    name={
                      <InState state={payment.status === 'PENDING' ? 'planned' : 'confirmed'}>
                        {payment.accountName}
                      </InState>
                    }
                    note={payment.status === 'PENDING' ? 'agendado' : undefined}
                    value={<Money cents={payment.amountCents} />}
                  />
                  {ws.canEdit && (
                    <TextAction
                      aria-label={`Remover o pagamento de ${formatDayMonth(payment.date)}`}
                      onClick={() => setRemoving(payment)}
                      tone="danger"
                      size="sm"
                    >
                      Remover
                    </TextAction>
                  )}
                </div>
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

      <p className="text-muted-foreground text-sm">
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
