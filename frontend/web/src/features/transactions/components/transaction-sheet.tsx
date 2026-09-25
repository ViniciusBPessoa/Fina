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
import { useCreateTransaction, useUpdateTransaction } from '../api';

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
}: TransactionSheetProps) {
  const create = useCreateTransaction(wsId);
  const update = useUpdateTransaction(wsId);
  const editing = transaction !== null;

  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<TransactionType>(transaction?.type ?? defaultType);
  const [status, setStatus] = useState<TransactionStatus>(transaction?.status ?? 'CLEARED');
  const [date, setDate] = useState(transaction?.date ?? today());
  const [amountCents, setAmountCents] = useState<number | null>(transaction?.amountCents ?? null);
  const [description, setDescription] = useState(transaction?.description ?? '');
  const [notes, setNotes] = useState(transaction?.notes ?? '');
  const [accountId, setAccountId] = useState(transaction?.accountId ?? '');
  const [toAccountId, setToAccountId] = useState(transaction?.toAccountId ?? '');
  const [categoryId, setCategoryId] = useState(transaction?.categoryId ?? '');
  const [tagIds, setTagIds] = useState<string[]>(transaction?.tags.map((t) => t.id) ?? []);

  // Cartão só recebe lançamento na etapa 8 (pendência declarada), então ele
  // nem aparece no seletor: melhor não oferecer do que oferecer e recusar.
  const postable = accounts.filter((a) => a.type !== 'CREDIT_CARD' && !a.archivedAt);
  const availableCategories = categories.filter((c) => c.type === type);
  const pending = create.isPending || update.isPending;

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
                    ? 'bg-income/15 text-income font-medium'
                    : option.value === 'EXPENSE'
                      ? 'bg-expense/15 text-expense font-medium'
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
          {postable.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </Select>

        {type === 'TRANSFER' ? (
          <Select
            label="Entra em"
            value={toAccountId}
            onChange={(e) => setToAccountId(e.target.value)}
            hint="Transferência é um registro só, que sai de uma conta e entra na outra."
          >
            <option value="">Escolha a conta de destino</option>
            {postable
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
      </form>
    </Sheet>
  );
}
