'use client';

import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, buttonClass } from '@/components/ui/button';
import { MoneyInput } from '@/components/ui/money-input';
import { useUpsertOverrides } from '@/features/planned/api';
import { ApiError } from '@/lib/api-client';

/**
 * "Dar um valor" a um previsto sem estimativa. O livre não o contou, e dizer isso
 * é a diferença entre uma estimativa honesta e um número errado.
 *
 * O valor dado aqui vale só para esta vez. Para as próximas, a estimativa nasce
 * sozinha do que for confirmado.
 */
export function GiveValue({
  wsId,
  plannedItemId,
  date,
  name,
  primary = false,
}: {
  wsId: string;
  plannedItemId: string;
  /** A data original da ocorrência, que é a identidade dela. */
  date: string;
  name: string;
  /** A resposta que se espera de quem lê, e não uma opção ao lado. */
  primary?: boolean;
}) {
  const save = useUpsertOverrides(wsId);
  const [open, setOpen] = useState(false);
  const [cents, setCents] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!cents) return;
    setError(null);
    try {
      await save.mutateAsync({
        id: plannedItemId,
        input: { entries: [{ occurrenceDate: date, status: 'ADJUSTED', amountCents: cents }] },
      });
      setOpen(false);
      setCents(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível guardar o valor.');
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className={buttonClass({ variant: primary ? 'primary' : 'secondary', size: 'sm' })}
        onClick={() => {
          setCents(null);
          setOpen(true);
        }}
      >
        Dar um valor
      </button>
    );
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} className="w-full">
      <div className="flex flex-wrap items-end gap-2">
        <MoneyInput
          label={`Quanto deve vir: ${name}`}
          valueCents={cents}
          onValueChange={setCents}
          autoFocus
          className="w-44 max-w-full"
        />
        <Button type="submit" disabled={!cents || save.isPending}>
          Contar
        </Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}
