'use client';

import { useState } from 'react';
import type { FreeEntry } from '@fina/contracts';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { MoneyInput } from '@/components/ui/money-input';
import { useUpsertOverrides } from '@/features/planned/api';
import { ApiError } from '@/lib/api-client';
import { formatShortDate, plural } from '@/lib/format';
import { TextAction } from '@/components/ui/text-action';

/**
 * "1 conta ficou fora: Energia." O número grande não a contou, e dizer isso é a
 * diferença entre uma estimativa honesta e um número errado.
 *
 * O valor dado aqui vale só para esta vez. Para as próximas, a estimativa nasce
 * sozinha do que for confirmado.
 */
export function Unestimated({
  wsId,
  entries,
  canEdit,
}: {
  wsId: string;
  entries: FreeEntry[];
  canEdit: boolean;
}) {
  const save = useUpsertOverrides(wsId);
  const [giving, setGiving] = useState<string | null>(null);
  const [cents, setCents] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (entries.length === 0) return null;

  async function onSubmit(event: React.FormEvent, entry: FreeEntry) {
    event.preventDefault();
    if (!cents || !entry.plannedItemId || !entry.plannedDate) return;
    setError(null);
    try {
      await save.mutateAsync({
        id: entry.plannedItemId,
        input: {
          entries: [{ occurrenceDate: entry.plannedDate, status: 'ADJUSTED', amountCents: cents }],
        },
      });
      setGiving(null);
      setCents(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível guardar o valor.');
    }
  }

  return (
    <div className="text-muted-foreground mt-5">
      <p>
        {plural(entries.length, 'conta ficou fora', 'contas ficaram fora')}, ainda sem estimativa:
      </p>
      <ul>
        {entries.map((entry) => {
          const key = `${entry.plannedItemId}-${entry.plannedDate}`;
          return (
            <li key={key}>
              {giving === key ? (
                <form
                  onSubmit={(event) => void onSubmit(event, entry)}
                  className="text-foreground flex flex-wrap items-end gap-x-5 gap-y-2 py-2"
                >
                  <MoneyInput
                    label={`Quanto deve vir: ${entry.name}`}
                    valueCents={cents}
                    onValueChange={setCents}
                    autoFocus
                    className="w-44"
                  />
                  <Button type="submit" size="sm" disabled={!cents || save.isPending}>
                    Contar
                  </Button>
                </form>
              ) : (
                <span className="flex flex-wrap items-center gap-x-4">
                  <span>
                    <span className="text-foreground">{entry.name}</span>,{' '}
                    {formatShortDate(entry.date)}
                  </span>
                  {canEdit && (
                    <TextAction
                      className="text-foreground"
                      onClick={() => {
                        setCents(null);
                        setGiving(key);
                      }}
                    >
                      Dar um valor
                    </TextAction>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
