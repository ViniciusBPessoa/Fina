'use client';

/**
 * UC-101 e UC-102 — guardar dinheiro para a meta, e ver se vai dar.
 *
 * O aporte e a projeção dividem o mesmo painel porque a pergunta é uma só:
 * "quanto ponho agora, e isso resolve?". Separar em duas telas faria a pessoa
 * decidir o valor sem ver o efeito dele.
 */

import { useState } from 'react';
import { today } from '@fina/utils';
import type { Goal } from '@fina/contracts';
import { ApiError } from '@/lib/api-client';
import { formatMonthLong } from '@/lib/format';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Line } from '@/components/ui/margin-row';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LoadError } from '@/components/ui/load-error';
import { MoneyInput } from '@/components/ui/money-input';
import { Sheet } from '@/components/ui/sheet';
import { useAddContribution, useGoalProjection } from './api';
import { Money } from '@/components/ui/money';

interface Props {
  wsId: string;
  goal: Goal;
  onClose: () => void;
}

export function ContributionSheet({ wsId, goal, onClose }: Props) {
  const add = useAddContribution(wsId);
  const projection = useGoalProjection(wsId, goal.id);

  const [error, setError] = useState<string | null>(null);
  const [amountCents, setAmountCents] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [celebration, setCelebration] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    try {
      const result = await add.mutateAsync({
        id: goal.id,
        input: { amountCents: amountCents ?? 0, date, note: note || null },
      });

      // UC-103: a comemoração fica, o painel não fecha sozinho. Fechar aqui
      // engoliria a única vez em que a meta é concluída.
      if (result.completedNow) {
        setCelebration(true);
        setAmountCents(null);
        return;
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não consegui registrar o aporte.');
    }
  }

  const p = projection.data;

  return (
    <Sheet
      open
      onClose={onClose}
      title={goal.name}
      description={
        <>
          <Money cents={goal.accumulatedCents} /> de <Money cents={goal.targetCents} /> ·{' '}
          {goal.progressPercent}%
        </>
      }
      footer={
        celebration ? (
          <Button onClick={onClose}>Fechar</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={add.isPending}>
              Cancelar
            </Button>
            <Button type="submit" form="contribution-form" disabled={add.isPending}>
              {add.isPending ? 'Guardando…' : 'Guardar'}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-5">
        {celebration && (
          <Alert tone="success">
            <strong>Meta atingida.</strong> {goal.name} chegou em <Money cents={goal.targetCents} />
            .
          </Alert>
        )}

        <LoadError queries={[projection]} what="o ritmo desta meta" />

        {p && (
          <section>
            <h3 className="font-title text-[1.2rem]">Como está indo</h3>
            <Line
              name="Ritmo atual"
              value={
                <>
                  <Money plain cents={p.monthlyPaceCents} /> por mês
                </>
              }
            />
            {p.requiredMonthlyCents !== null && (
              <Line
                name="Precisaria guardar"
                value={
                  <>
                    <Money plain cents={p.requiredMonthlyCents} /> por mês
                  </>
                }
              />
            )}
            <Line
              name={p.reached ? 'Alcançada em' : 'No ritmo atual, fecha em'}
              value={
                p.estimatedCompletionMonth
                  ? formatMonthLong(p.estimatedCompletionMonth)
                  : 'sem ritmo para estimar'
              }
            />
            {!p.reached && (
              <Badge tone={p.onTrack ? 'strong' : 'warning'} className="text-sm">
                {p.onTrack ? 'no ritmo' : 'abaixo do necessário'}
              </Badge>
            )}
          </section>
        )}

        {!celebration && (
          <form id="contribution-form" onSubmit={onSubmit} className="space-y-6">
            {error && <Alert tone="error">{error}</Alert>}

            <MoneyInput
              label="Quanto guardar agora"
              valueCents={amountCents}
              onValueChange={setAmountCents}
              required
              autoFocus
            />

            <Input
              label="Quando"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />

            <Input
              label="Observação (opcional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="De onde veio, por exemplo"
            />
          </form>
        )}
      </div>
    </Sheet>
  );
}
