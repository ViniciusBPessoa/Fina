'use client';

/**
 * UC-092 — quanto quero guardar por mês.
 *
 * O formulário troca de campo conforme o modo: valor fixo pede um valor,
 * percentual pede um percentual. Mostrar os dois sempre faria a pessoa
 * preencher o que o plano ignora, e o servidor recusaria depois.
 */

import { useState } from 'react';
import type { SavingsPlan, SavingsPlanMode } from '@fina/contracts';
import { ApiError } from '@/lib/api-client';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import { useUpsertSavingsPlan } from './api';

interface Props {
  wsId: string;
  plan: SavingsPlan | null;
  defaultMonth: string;
  onClose: () => void;
}

export function SavingsPlanSheet({ wsId, plan, defaultMonth, onClose }: Props) {
  const upsert = useUpsertSavingsPlan(wsId);

  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<SavingsPlanMode>(plan?.mode ?? 'FIXED');
  const [amountCents, setAmountCents] = useState<number | null>(plan?.amountCents ?? null);
  const [percent, setPercent] = useState(String(plan?.percent ?? 20));
  const [startMonth, setStartMonth] = useState(plan?.startMonth ?? defaultMonth);
  const [active, setActive] = useState(plan?.active ?? true);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    try {
      await upsert.mutateAsync({
        mode,
        amountCents: mode === 'FIXED' ? amountCents : null,
        percent: mode === 'PERCENT_OF_INCOME' ? Number(percent) : null,
        startMonth,
        active,
      });
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não consegui salvar o plano.');
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={plan ? 'Editar plano de poupança' : 'Definir quanto guardar'}
      description="A previsão passa a dizer se a sobra de cada mês cobre esse valor."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={upsert.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="savings-plan-form" disabled={upsert.isPending}>
            {upsert.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <form id="savings-plan-form" onSubmit={onSubmit} className="space-y-6">
        {error && <Alert tone="error">{error}</Alert>}

        <Select
          label="Como você pensa em guardar?"
          value={mode}
          onChange={(e) => setMode(e.target.value as SavingsPlanMode)}
        >
          <option value="FIXED">Um valor fixo por mês</option>
          <option value="PERCENT_OF_INCOME">Um percentual do que entra</option>
        </Select>

        {mode === 'FIXED' ? (
          <MoneyInput
            label="Quanto por mês"
            valueCents={amountCents}
            onValueChange={setAmountCents}
            required
            autoFocus
          />
        ) : (
          <Input
            label="Percentual da renda"
            type="number"
            min={1}
            max={100}
            value={percent}
            onChange={(e) => setPercent(e.target.value)}
            hint="Calculado sobre a receita prevista de cada mês, então acompanha um mês melhor."
            required
            autoFocus
          />
        )}

        <Input
          label="A partir de"
          type="month"
          value={startMonth}
          onChange={(e) => setStartMonth(e.target.value)}
          required
        />

        <label className="tappable flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            className="shrink-0"
          />
          Plano ativo
        </label>
      </form>
    </Sheet>
  );
}
