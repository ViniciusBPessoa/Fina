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
import { Check, Pencil, PiggyBank, Plus, Target, Trash2 } from 'lucide-react';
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
import { LoadError } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { Stat } from '@/components/ui/stat';
import { formatDate, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

import { Money } from '@/components/ui/money';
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
      <PageHeader
        title="Metas"
        description="O que você está juntando dinheiro para fazer."
        actions={
          ws.canEdit && (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden />
              Nova meta
            </Button>
          )
        }
      />

      {goals.data && goals.data.goals.length > 0 && (
        <Card>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <Stat
              label="Guardado no total"
              value={<Money cents={goals.data.totals.accumulatedCents} />}
              hint={
                <>
                  de <Money cents={goals.data.totals.targetCents} /> · somando{' '}
                  {plural(list.length, 'meta', 'metas')}
                </>
              }
            />
            <p className="numeral text-2xl font-semibold">
              {goals.data.totals.targetCents > 0
                ? `${Math.round((goals.data.totals.accumulatedCents * 100) / goals.data.totals.targetCents)}%`
                : '—'}
            </p>
          </div>
          {goals.data.totals.targetCents > 0 && (
            <Progress
              percent={(goals.data.totals.accumulatedCents * 100) / goals.data.totals.targetCents}
              className="mt-4"
              label="Progresso somado de todas as metas"
            />
          )}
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

      <LoadError queries={[goals]} what="as metas" />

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
                  <span className="font-semibold">
                    <Money cents={goal.accumulatedCents} />
                  </span>
                  <span className="text-muted-foreground block text-xs">
                    de <Money cents={goal.targetCents} />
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
                    className={cn(
                      'h-full rounded-full',
                      concluida ? 'bg-income-vivid' : 'bg-primary',
                    )}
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
