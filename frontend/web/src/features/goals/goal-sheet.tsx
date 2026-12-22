'use client';

/** UC-100 — criar e editar meta. */

import { useState } from 'react';
import type { Account, CreateGoalInput, Goal } from '@fina/contracts';
import { ApiError } from '@/lib/api-client';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import { useCreateGoal, useUpdateGoal } from './api';

interface Props {
  wsId: string;
  /** `null` cria; uma meta edita. */
  goal: Goal | null;
  accounts: Account[];
  onClose: () => void;
}

export function GoalSheet({ wsId, goal, accounts, onClose }: Props) {
  const create = useCreateGoal(wsId);
  const update = useUpdateGoal(wsId);
  const editing = goal !== null;
  const pending = create.isPending || update.isPending;

  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(goal?.name ?? '');
  const [targetCents, setTargetCents] = useState<number | null>(goal?.targetCents ?? null);
  const [deadline, setDeadline] = useState(goal?.deadline ?? '');
  const [priority, setPriority] = useState(String(goal?.priority ?? 0));
  const [accountId, setAccountId] = useState(goal?.accountId ?? '');

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const shared = {
      name,
      targetCents: targetCents ?? 0,
      deadline: deadline || null,
      priority: Number(priority),
      accountId: accountId || null,
    };

    try {
      if (editing) {
        await update.mutateAsync({ id: goal.id, input: shared });
      } else {
        await create.mutateAsync(shared as CreateGoalInput);
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não consegui salvar a meta.');
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={editing ? 'Editar meta' : 'Nova meta'}
      description="Algo que você quer juntar dinheiro para fazer."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button type="submit" form="goal-form" disabled={pending}>
            {pending ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <form id="goal-form" onSubmit={onSubmit} className="space-y-6">
        {error && <Alert tone="error">{error}</Alert>}

        <Input
          label="Nome"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Viagem, reserva de emergência, notebook…"
          required
          autoFocus
        />

        <MoneyInput
          label="Quanto quer juntar"
          valueCents={targetCents}
          onValueChange={setTargetCents}
          required
        />

        <Input
          label="Para quando (opcional)"
          type="date"
          value={deadline}
          onChange={(e) => setDeadline(e.target.value)}
          hint="Com prazo, o Fina calcula quanto precisa guardar por mês."
        />

        <Input
          label="Prioridade"
          type="number"
          min={0}
          max={100}
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
          hint="Menor vem primeiro quando a sobra do mês não cobre todas as metas."
        />

        <Select
          label="Conta onde o dinheiro fica (opcional)"
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
        >
          <option value="">Nenhuma em especial</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      </form>
    </Sheet>
  );
}
