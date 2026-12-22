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
import type { Goal } from '@fina/contracts';
import { useWorkspace } from '@/providers/workspace-provider';
import { useAccounts } from '@/features/accounts/api';
import { useDeleteGoal, useGoals } from '@/features/goals/api';
import { ContributionSheet } from '@/features/goals/contribution-sheet';
import { GoalSheet } from '@/features/goals/goal-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { SkeletonRows } from '@/components/ui/skeleton';
import { formatDate } from '@/lib/format';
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
    <div className="mx-auto max-w-[46rem] space-y-10">
      <PageHeader
        title="Metas"
        description="O que você está juntando dinheiro para fazer."
        actions={ws.canEdit && <Button onClick={() => setCreating(true)}>Nova meta</Button>}
      />

      {goals.data && list.length > 1 && (
        <p className="text-[1.2rem] md:text-[1.35rem]">
          Somando as {list.length}, você guardou{' '}
          <Money
            plain
            cents={goals.data.totals.accumulatedCents}
            className="proportional font-[650]"
          />{' '}
          de <Money plain cents={goals.data.totals.targetCents} className="proportional" />.
        </p>
      )}

      <LoadError queries={[goals]} what="as metas" />

      {goals.isPending && <SkeletonRows rows={4} />}

      {goals.data && list.length === 0 && (
        <EmptyState
          title="Nenhuma meta ainda"
          description="Crie uma meta e a previsão passa a dizer quanto você precisa guardar por mês para alcançá-la."
        />
      )}

      <ul className="space-y-10">
        {list.map((goal) => {
          const concluida = goal.completedAt !== null;

          return (
            <li key={goal.id}>
              <h2 className="font-title text-[1.4rem] leading-tight tracking-tight">
                {goal.name}{' '}
                {concluida && (
                  <Badge tone="strong" className="text-base tracking-normal">
                    concluída
                  </Badge>
                )}
              </h2>
              <p className="text-muted-foreground mt-1">
                Guardou{' '}
                <Money plain cents={goal.accumulatedCents} className="text-foreground font-bold" />{' '}
                de <Money plain cents={goal.targetCents} />, {goal.progressPercent}%.{' '}
                {goal.deadline ? `Para ${formatDate(goal.deadline)}.` : 'Sem prazo.'}
                {goal.priority > 0 && ` Prioridade ${goal.priority}.`}
              </p>
              <Progress
                percent={goal.progressPercent}
                className="mt-3"
                label={`Progresso de ${goal.name}`}
              />

              {ws.canEdit && (
                <div className="mt-1 flex flex-wrap gap-x-6">
                  {!concluida && (
                    <button
                      type="button"
                      onClick={() => setContributing(goal)}
                      className="lk font-[650] decoration-2"
                    >
                      Guardar
                    </button>
                  )}
                  <button type="button" onClick={() => setEditing(goal)} className="lk">
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(goal)}
                    className="lk text-danger"
                  >
                    Apagar
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <label className="text-muted-foreground flex min-h-[44px] w-fit cursor-pointer items-center gap-2.5">
        <input
          type="checkbox"
          checked={concluidas}
          onChange={(e) => void setState({ concluidas: e.target.checked })}
        />
        Mostrar metas concluídas
      </label>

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
