'use client';

/**
 * Formulário de conta (UC-030, UC-031, UC-032).
 *
 * O campo que costuma ser ignorado e é o mais importante aqui é a **data do
 * saldo inicial**: ela é o corte do §8.6. Por isso ele vem com explicação na
 * tela, e não só um rótulo.
 */

import { useState } from 'react';
import type { Account, AccountType, CreateAccountInput } from '@fina/contracts';
import { today } from '@fina/utils';
import { ApiError } from '@/lib/api-client';
import { ACCOUNT_TYPE_LABEL } from '@/lib/format';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import { useCreateAccount, useUpdateAccount } from '../api';

const TYPES: AccountType[] = ['CHECKING', 'SAVINGS', 'CASH', 'INVESTMENT', 'CREDIT_CARD'];

interface AccountSheetProps {
  wsId: string;
  open: boolean;
  onClose: () => void;
  /** `null` cria; uma conta edita. */
  account: Account | null;
  accounts: Account[];
}

export function AccountSheet({ wsId, open, onClose, account, accounts }: AccountSheetProps) {
  const create = useCreateAccount(wsId);
  const update = useUpdateAccount(wsId);
  const editing = account !== null;

  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState<AccountType>(account?.type ?? 'CHECKING');
  const [initialBalanceCents, setInitialBalanceCents] = useState<number | null>(
    account?.initialBalanceCents ?? 0,
  );
  const [initialBalanceDate, setInitialBalanceDate] = useState(
    account?.initialBalanceDate ?? today(),
  );
  const [includeInTotal, setIncludeInTotal] = useState(account?.includeInTotal ?? true);
  const [closingDay, setClosingDay] = useState(String(account?.creditCard?.closingDay ?? 1));
  const [dueDay, setDueDay] = useState(String(account?.creditCard?.dueDay ?? 10));
  const [limitCents, setLimitCents] = useState<number | null>(account?.creditCard?.limitCents ?? 0);
  const [paymentAccountId, setPaymentAccountId] = useState(
    account?.creditCard?.paymentAccountId ?? '',
  );

  const isCard = type === 'CREDIT_CARD';
  const pending = create.isPending || update.isPending;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const creditCard = isCard
      ? {
          closingDay: Number(closingDay),
          dueDay: Number(dueDay),
          limitCents: limitCents ?? 0,
          paymentAccountId: paymentAccountId || null,
        }
      : undefined;

    try {
      if (editing) {
        await update.mutateAsync({
          id: account.id,
          input: {
            name,
            initialBalanceCents: initialBalanceCents ?? 0,
            initialBalanceDate,
            includeInTotal,
            ...(creditCard ? { creditCard } : {}),
          },
        });
      } else {
        await create.mutateAsync({
          name,
          type,
          initialBalanceCents: initialBalanceCents ?? 0,
          initialBalanceDate,
          currency: 'BRL',
          includeInTotal,
          ...(creditCard ? { creditCard } : {}),
        } as CreateAccountInput);
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar a conta.');
    }
  }

  // Cartão é pago por uma conta comum, nunca por outro cartão
  const payable = accounts.filter((a) => a.type !== 'CREDIT_CARD' && a.id !== account?.id);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing ? 'Editar conta' : 'Nova conta'}
      description={editing ? account.name : 'Onde o seu dinheiro fica'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} type="button">
            Cancelar
          </Button>
          <Button type="submit" form="account-form" disabled={pending || !name}>
            Salvar
          </Button>
        </div>
      }
    >
      <form id="account-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}

        <Input
          label="Nome"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Conta corrente, Carteira, Nubank…"
        />

        <Select
          label="Tipo"
          value={type}
          disabled={editing}
          onChange={(e) => setType(e.target.value as AccountType)}
          hint={
            editing
              ? 'O tipo não muda depois de criada: faturas e lançamentos já dependem dele.'
              : undefined
          }
        >
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {ACCOUNT_TYPE_LABEL[t]}
            </option>
          ))}
        </Select>
        {editing && (
          <p className="text-muted-foreground -mt-2 text-xs">
            O tipo não muda depois de criada. Se errou, crie outra conta e arquive esta.
          </p>
        )}

        <MoneyInput
          label="Saldo inicial"
          valueCents={initialBalanceCents}
          onValueChange={setInitialBalanceCents}
        />

        <Input
          label="Data desse saldo"
          type="date"
          value={initialBalanceDate}
          onChange={(e) => setInitialBalanceDate(e.target.value)}
        />
        <p className="text-muted-foreground -mt-2 text-xs">
          Lançamento anterior a esta data entra nos relatórios, mas não soma ao saldo — o saldo
          inicial já contém esse dinheiro.
        </p>

        {isCard && (
          <div className="border-border space-y-4 rounded-md border p-4">
            <p className="text-sm font-medium">Fatura</p>

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Fecha no dia"
                type="number"
                min={1}
                max={31}
                value={closingDay}
                onChange={(e) => setClosingDay(e.target.value)}
              />
              <Input
                label="Vence no dia"
                type="number"
                min={1}
                max={31}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
              />
            </div>
            <p className="text-muted-foreground -mt-2 text-xs">
              Dia 29, 30 ou 31 pode: em mês curto a data é ajustada para o último dia.
            </p>

            <MoneyInput label="Limite" valueCents={limitCents} onValueChange={setLimitCents} />

            <Select
              label="Costuma ser pago por"
              value={paymentAccountId}
              onChange={(e) => setPaymentAccountId(e.target.value)}
            >
              <option value="">Nenhuma em especial</option>
              {payable.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>

            <Alert tone="info">
              O cartão pode ser cadastrado agora, mas lançar compras nele chega na etapa 8, junto
              com a fatura.
            </Alert>
          </div>
        )}

        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={includeInTotal}
            onChange={(e) => setIncludeInTotal(e.target.checked)}
          />
          <span>
            Entra no patrimônio consolidado
            <span className="text-muted-foreground block text-xs">
              Desmarque para contas que você acompanha mas não são suas, como a conta de um
              familiar.
            </span>
          </span>
        </label>
      </form>
    </Sheet>
  );
}
