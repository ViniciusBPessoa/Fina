'use client';

/**
 * UC-100 a UC-105 — as metas.
 *
 * A barra de progresso é a única coisa que precisa de cuidado aqui: quando a
 * pessoa guarda mais que o alvo, o número passa de 100% mas a barra não pode
 * transbordar. O número diz a verdade; a barra satura.
 */

import { useState } from 'react';
import { parseAsBoolean, useQueryStates } from 'nuqs';
import { Check, Pencil, PiggyBank, Target, Trash2 } from 'lucide-react';
import type { Goal } from '@fina/contracts';
import { useWorkspace } from '@/providers/workspace-provider';
import { useAccounts } from '@/features/accounts/api';
import { useDeleteGoal, useGoals } from '@/features/goals/api';
import { ContributionSheet } from '@/features/goals/contribution-sheet';
import { GoalSheet } from '@/features/goals/goal-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { formatCents, formatDate, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

export default function GoalsPage() {
  const ws = useWorkspace();
  const [{ concluidas }, setState] = useQueryStates(
    { concluidas: parseAsBoolean.withDefault(false) },
    { history: 'replace' },
  );

  const goals = useGoals(ws.workspaceId, concluidas);
  const accounts = useAccounts(ws.workspaceId);
  const remove = useDeleteGoal(ws.workspaceId);

  const [editing, setEditing] = useState<Goal | null>(null);
  const [creating, setCreating] = useState(false);
  const [contributing, setContributing] = useState<Goal | null>(null);
  const [deleting, setDeleting] = useState<Goal | null>(null);

  const list = goals.data?.goals ?? [];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Metas</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            O que você está juntando dinheiro para fazer.
          </p>
        </div>
        {ws.canEdit && <Button onClick={() => setCreating(true)}>Nova meta</Button>}
      </header>

      {goals.data && goals.data.goals.length > 0 && (
        <Card className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <CardTitle>Guardado no total</CardTitle>
            <CardDescription className="mt-1">
              Somando {plural(list.length, 'meta', 'metas')}.
            </CardDescription>
          </div>
          <p className="text-2xl font-semibold tabular-nums">
            {formatCents(goals.data.totals.accumulatedCents)}
            <span className="text-muted-foreground ml-2 text-base font-normal">
              de {formatCents(goals.data.totals.targetCents)}
            </span>
          </p>
        </Card>
      )}

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={concluidas}
          onChange={(e) => void setState({ concluidas: e.target.checked })}
          className="accent-primary size-4"
        />
        Mostrar metas concluídas
      </label>

      {goals.isPending && <p className="text-muted-foreground text-sm">Carregando…</p>}

      {goals.data && list.length === 0 && (
        <EmptyState
          icon={Target}
          title="Nenhuma meta ainda"
          description="Crie uma meta e a previsão passa a dizer quanto você precisa guardar por mês para alcançá-la."
        />
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {list.map((goal) => {
          const concluida = goal.completedAt !== null;
          const largura = Math.min(100, goal.progressPercent);

          return (
            <Card key={goal.id} className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    {goal.name}
                    {concluida && (
                      <Badge tone="income">
                        <Check className="mr-1 inline size-3" />
                        concluída
                      </Badge>
                    )}
                  </CardTitle>
                  <CardDescription className="mt-1">
                    {goal.deadline ? `Para ${formatDate(goal.deadline)}` : 'Sem prazo'}
                    {goal.priority > 0 && ` · prioridade ${goal.priority}`}
                  </CardDescription>
                </div>
                <p className="text-right tabular-nums">
                  <span className="font-semibold">{formatCents(goal.accumulatedCents)}</span>
                  <span className="text-muted-foreground block text-xs">
                    de {formatCents(goal.targetCents)}
                  </span>
                </p>
              </div>

              <div>
                <div
                  className="bg-muted h-2 w-full overflow-hidden rounded-full"
                  role="progressbar"
                  aria-valuenow={goal.progressPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Progresso de ${goal.name}`}
                >
                  <div
                    className={cn('h-full rounded-full', concluida ? 'bg-income' : 'bg-primary')}
                    style={{ width: `${largura}%` }}
                  />
                </div>
                <p className="text-muted-foreground mt-1 text-xs tabular-nums">
                  {goal.progressPercent}%
                </p>
              </div>

              {ws.canEdit && (
                <div className="flex flex-wrap gap-3 text-sm">
                  {!concluida && (
                    <button
                      type="button"
                      onClick={() => setContributing(goal)}
                      className="hover:text-primary flex items-center gap-1.5"
                    >
                      <PiggyBank className="size-4" />
                      Guardar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditing(goal)}
                    className="hover:text-primary flex items-center gap-1.5"
                  >
                    <Pencil className="size-4" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(goal)}
                    className="hover:text-expense flex items-center gap-1.5"
                  >
                    <Trash2 className="size-4" />
                    Apagar
                  </button>
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {(creating || editing) && (
        <GoalSheet
          wsId={ws.workspaceId}
          goal={editing}
          accounts={accounts.data?.accounts ?? []}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
        />
      )}

      {contributing && (
        <ContributionSheet
          wsId={ws.workspaceId}
          goal={contributing}
          onClose={() => setContributing(null)}
        />
      )}

      {/* Apagar uma meta some com o histórico de aportes da tela. Pedir
          confirmação é o mesmo que o planejamento faz para o previsto. */}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Apagar meta"
        message={
          <p>
            <strong>{deleting?.name}</strong> sai da lista, junto com o histórico de aportes dela.
            Os lançamentos que moveram o dinheiro continuam onde estão.
          </p>
        }
        confirmLabel="Apagar"
        pending={remove.isPending}
        onConfirm={async () => {
          if (!deleting) return;
          await remove.mutateAsync(deleting.id);
          setDeleting(null);
        }}
      />
    </div>
  );
}
