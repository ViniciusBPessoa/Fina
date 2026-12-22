'use client';

/**
 * O formulário de lançamento (UC-046 a UC-050).
 *
 * O primeiro controle é o TIPO, e isso é deliberado: ele decide o resto da
 * tela. Transferência troca "categoria" por "conta de destino", porque
 * transferência não é receita nem despesa — é dinheiro mudando de lugar
 * (UC-048). Deixar os dois campos visíveis ao mesmo tempo sugeriria uma
 * combinação que o banco recusa.
 */

import { useState } from 'react';
import type {
  Account,
  Category,
  Tag,
  Transaction,
  TransactionStatus,
  TransactionType,
} from '@fina/contracts';
import { today } from '@fina/utils';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useCreateInstallments } from '@/features/credit-cards/api';
import { useCreateTransaction, useUpdateTransaction } from '../api';
import { Attachments } from './attachments';

import { Money } from '@/components/ui/money';
const TYPES: Array<{ value: TransactionType; label: string }> = [
  { value: 'EXPENSE', label: 'Despesa' },
  { value: 'INCOME', label: 'Receita' },
  { value: 'TRANSFER', label: 'Transferência' },
];

interface TransactionSheetProps {
  wsId: string;
  open: boolean;
  onClose: () => void;
  transaction: Transaction | null;
  accounts: Account[];
  categories: Category[];
  tags: Tag[];
  /** Tipo inicial de um lançamento novo, para o botão "Nova despesa". */
  defaultType?: TransactionType;
  /**
   * Um lançamento novo já preenchido — vem de "Colar notificação" (etapa 12).
   * É só o ponto de partida: a pessoa confere e salva pelo caminho de sempre.
   */
  draft?: Partial<
    Pick<Transaction, 'type' | 'date' | 'amountCents' | 'description' | 'accountId' | 'categoryId'>
  >;
}

export function TransactionSheet({
  wsId,
  open,
  onClose,
  transaction,
  accounts,
  categories,
  tags,
  defaultType = 'EXPENSE',
  draft,
}: TransactionSheetProps) {
  const create = useCreateTransaction(wsId);
  const update = useUpdateTransaction(wsId);
  const installments = useCreateInstallments(wsId);
  const editing = transaction !== null;

  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<TransactionType>(
    transaction?.type ?? draft?.type ?? defaultType,
  );
  const [status, setStatus] = useState<TransactionStatus>(transaction?.status ?? 'CLEARED');
  const [date, setDate] = useState(transaction?.date ?? draft?.date ?? today());
  const [amountCents, setAmountCents] = useState<number | null>(
    transaction?.amountCents ?? draft?.amountCents ?? null,
  );
  const [description, setDescription] = useState(
    transaction?.description ?? draft?.description ?? '',
  );
  const [notes, setNotes] = useState(transaction?.notes ?? '');
  const [accountId, setAccountId] = useState(transaction?.accountId ?? draft?.accountId ?? '');
  const [toAccountId, setToAccountId] = useState(transaction?.toAccountId ?? '');
  const [categoryId, setCategoryId] = useState(transaction?.categoryId ?? draft?.categoryId ?? '');
  const [tagIds, setTagIds] = useState<string[]>(transaction?.tags.map((t) => t.id) ?? []);
  const [installmentCount, setInstallmentCount] = useState(1);

  const active = accounts.filter((a) => !a.archivedAt);
  /**
   * Transferência não sai de cartão (é saque em cartão de crédito, fora do
   * MVP), mas ENTRA nele — é assim que a fatura é paga. Por isso o filtro é
   * diferente nas duas pontas, em vez de esconder o cartão de todas.
   */
  const sourceAccounts =
    type === 'TRANSFER' ? active.filter((a) => a.type !== 'CREDIT_CARD') : active;
  const availableCategories = categories.filter((c) => c.type === type);
  const pending = create.isPending || update.isPending || installments.isPending;

  const selectedAccount = accounts.find((a) => a.id === accountId);
  /**
   * Parcelar só aparece onde existe: despesa nova, em cartão.
   *
   * Na EDIÇÃO não aparece porque transformar um lançamento em carnê não é
   * editar — são N transações novas, cada uma numa fatura diferente. Quem
   * errou apaga e lança de novo.
   */
  const canSplit = !editing && type === 'EXPENSE' && selectedAccount?.type === 'CREDIT_CARD';
  const splitting = canSplit && installmentCount > 1;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const payload = {
      type,
      status,
      date,
      amountCents: amountCents ?? 0,
      description,
      notes: notes || null,
      accountId,
      toAccountId: type === 'TRANSFER' ? toAccountId : null,
      categoryId: type === 'TRANSFER' ? null : categoryId || null,
      tagIds,
    };

    try {
      if (editing) {
        await update.mutateAsync({ id: transaction.id, input: payload });
      } else if (splitting) {
        // O valor digitado é o TOTAL da compra, não o da parcela: é o número
        // que está no cupom, e é ele que a pessoa tem em mãos.
        await installments.mutateAsync({
          totalCents: amountCents ?? 0,
          count: installmentCount,
          date,
          description,
          notes: notes || null,
          accountId,
          categoryId: categoryId || null,
          status,
          tagIds,
        });
      } else {
        await create.mutateAsync(payload);
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar o lançamento.');
    }
  }

  const valid =
    accountId &&
    description.trim() &&
    amountCents !== null &&
    amountCents > 0 &&
    (type !== 'TRANSFER' || (toAccountId && toAccountId !== accountId));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing ? 'Editar lançamento' : 'Novo lançamento'}
      description={editing ? transaction.description : undefined}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="transaction-form" disabled={pending || !valid}>
            Salvar
          </Button>
        </div>
      }
    >
      <form id="transaction-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}

        <div
          className="border-border grid grid-cols-3 gap-1 rounded-md border p-1"
          role="radiogroup"
          aria-label="Tipo do lançamento"
        >
          {TYPES.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={type === option.value}
              onClick={() => setType(option.value)}
              className={cn(
                'rounded px-2 py-1.5 text-sm transition',
                type === option.value
                  ? option.value === 'INCOME'
                    ? 'bg-income-soft text-income font-semibold'
                    : option.value === 'EXPENSE'
                      ? 'bg-expense-soft text-expense font-semibold'
                      : 'bg-accent font-medium'
                  : 'text-muted-foreground hover:bg-accent',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>

        <MoneyInput
          label="Valor"
          valueCents={amountCents}
          onValueChange={setAmountCents}
          error={
            amountCents !== null && amountCents <= 0
              ? 'O valor precisa ser maior que zero — quem dá a direção é o tipo acima'
              : undefined
          }
          autoFocus
        />

        <Input
          label="Descrição"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={type === 'TRANSFER' ? 'Guardar para a viagem' : 'Mercado do mês'}
        />

        <Input label="Data" type="date" value={date} onChange={(e) => setDate(e.target.value)} />

        <Select
          label={type === 'TRANSFER' ? 'Sai de' : 'Conta'}
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
        >
          <option value="">Escolha a conta</option>
          {sourceAccounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
              {account.type === 'CREDIT_CARD' ? ' (cartão)' : ''}
            </option>
          ))}
        </Select>

        {canSplit && (
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="installment-count">
              Parcelar em
            </label>
            <select
              id="installment-count"
              value={installmentCount}
              onChange={(e) => setInstallmentCount(Number(e.target.value))}
              className="border-border bg-card h-10 w-full rounded-md border px-3 text-sm"
            >
              <option value={1}>À vista</option>
              {Array.from({ length: 23 }, (_, i) => i + 2).map((n) => (
                <option key={n} value={n}>
                  {n}×
                </option>
              ))}
            </select>
            {splitting && amountCents !== null && amountCents > 0 && (
              <p className="text-muted-foreground text-xs">
                {installmentCount}× de <Money cents={Math.floor(amountCents / installmentCount)} />
                {amountCents % installmentCount !== 0 && (
                  <>
                    , com a primeira de{' '}
                    <Money
                      cents={
                        Math.floor(amountCents / installmentCount) +
                        (amountCents % installmentCount)
                      }
                    />
                  </>
                )}
                . Cada parcela entra na fatura do próprio mês.
              </p>
            )}
          </div>
        )}

        {type === 'TRANSFER' ? (
          <Select
            label="Entra em"
            value={toAccountId}
            onChange={(e) => setToAccountId(e.target.value)}
            hint="Transferência é um registro só, que sai de uma conta e entra na outra."
          >
            <option value="">Escolha a conta de destino</option>
            {active
              .filter((account) => account.id !== accountId)
              .map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
          </Select>
        ) : (
          <Select
            label="Categoria"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            <option value="">Sem categoria</option>
            {availableCategories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.parentId ? '— ' : ''}
                {category.name}
              </option>
            ))}
          </Select>
        )}

        <div className="space-y-1.5">
          <span className="text-sm font-medium">Já caiu na conta?</span>
          <div className="border-border grid grid-cols-2 gap-1 rounded-md border p-1">
            {(
              [
                { value: 'CLEARED', label: 'Sim, já efetivado' },
                { value: 'PENDING', label: 'Ainda pendente' },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setStatus(option.value)}
                className={cn(
                  'rounded px-2 py-1.5 text-sm transition',
                  status === option.value
                    ? 'bg-accent font-medium'
                    : 'text-muted-foreground hover:bg-accent',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="text-muted-foreground text-xs">
            Pendente não entra no saldo real — só no projetado.
          </p>
        </div>

        {tags.length > 0 && (
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Etiquetas</legend>
            <div className="flex flex-wrap gap-2">
              {tags.map((tag) => {
                const checked = tagIds.includes(tag.id);
                return (
                  <label
                    key={tag.id}
                    className={cn(
                      'cursor-pointer rounded-full border px-2.5 py-1 text-xs transition',
                      checked ? 'border-primary bg-accent' : 'border-border text-muted-foreground',
                    )}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={checked}
                      onChange={() =>
                        setTagIds((current) =>
                          checked ? current.filter((id) => id !== tag.id) : [...current, tag.id],
                        )
                      }
                    />
                    {tag.name}
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        <Textarea
          label="Observações"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Opcional"
        />

        {/* Só na edição: o anexo pertence a uma transação, e num lançamento
            ainda não salvo não há a que pertencer (UC-056). */}
        {editing && <Attachments wsId={wsId} transactionId={transaction.id} canEdit />}
      </form>
    </Sheet>
  );
}
