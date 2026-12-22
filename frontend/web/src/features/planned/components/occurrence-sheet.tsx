'use client';

/**
 * As ações de uma célula da grade: confirmar, ajustar, adiar, não vai acontecer
 * (UC-082 a UC-085).
 *
 * Um painel só para as quatro, e não quatro botões na célula, por dois motivos:
 * a célula é pequena demais para caber quatro alvos de toque no celular, e
 * confirmar exige um campo — o VALOR REAL, que é o ponto do UC-082. Uma
 * confirmação sem lugar para digitar o valor diferente do previsto seria uma
 * confirmação que mente.
 */

import { useState } from 'react';
import { Check, CalendarClock, Pencil, RotateCcw, X } from 'lucide-react';
import type { Occurrence } from '@fina/contracts';
import { ApiError } from '@/lib/api-client';
import { formatDate } from '@/lib/format';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { Sheet } from '@/components/ui/sheet';
import { useConfirmOccurrence, useUpsertOverrides } from '../api';

import { Money, PlannedMoney } from '@/components/ui/money';
type Mode = 'menu' | 'confirm' | 'adjust' | 'postpone';

interface OccurrenceSheetProps {
  wsId: string;
  occurrences: Occurrence[];
  onClose: () => void;
  canEdit: boolean;
}

export function OccurrenceSheet({ wsId, occurrences, onClose, canEdit }: OccurrenceSheetProps) {
  const [selected, setSelected] = useState<Occurrence | null>(
    occurrences.length === 1 ? (occurrences[0] ?? null) : null,
  );

  const title = occurrences[0]?.itemName ?? 'Ocorrência';

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      description={
        occurrences.length > 1 && !selected
          ? `${occurrences.length} ocorrências neste mês. Escolha uma.`
          : undefined
      }
    >
      {occurrences.length > 1 && !selected && (
        <ul className="space-y-2">
          {occurrences.map((occurrence) => (
            <li key={occurrence.occurrenceDate}>
              <button
                type="button"
                onClick={() => setSelected(occurrence)}
                className="border-border hover:bg-accent flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-sm"
              >
                <span>{formatDate(occurrence.date)}</span>
                <span className="flex items-center gap-2">
                  <StatusBadge occurrence={occurrence} />
                  <span className="tabular-nums">
                    <PlannedMoney cents={occurrence.amountCents} />
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <OccurrenceDetail
          wsId={wsId}
          occurrence={selected}
          canEdit={canEdit}
          onDone={onClose}
          onBack={occurrences.length > 1 ? () => setSelected(null) : undefined}
        />
      )}
    </Sheet>
  );
}

export function StatusBadge({ occurrence }: { occurrence: Occurrence }) {
  if (occurrence.status === 'REALIZED') return <Badge tone="income">Confirmada</Badge>;
  if (occurrence.status === 'SKIPPED') return <Badge tone="muted">Não vai acontecer</Badge>;
  if (occurrence.postponed) return <Badge tone="warning">Adiada</Badge>;
  return <Badge tone="neutral">Prevista</Badge>;
}

function OccurrenceDetail({
  wsId,
  occurrence,
  canEdit,
  onDone,
  onBack,
}: {
  wsId: string;
  occurrence: Occurrence;
  canEdit: boolean;
  onDone: () => void;
  onBack?: () => void;
}) {
  const confirm = useConfirmOccurrence(wsId);
  const overrides = useUpsertOverrides(wsId);

  const [mode, setMode] = useState<Mode>('menu');
  const [error, setError] = useState<string | null>(null);
  // Sem estimativa os campos começam vazios: "0,00" pareceria uma sugestão.
  const initialCents = occurrence.amountCents || null;
  const [realCents, setRealCents] = useState<number | null>(initialCents);
  const [paidDate, setPaidDate] = useState(occurrence.date);
  const [adjustCents, setAdjustCents] = useState<number | null>(initialCents);
  const [newDate, setNewDate] = useState(occurrence.date);

  const pending = confirm.isPending || overrides.isPending;
  const report = (err: unknown) =>
    setError(err instanceof ApiError ? err.message : 'Não consegui salvar.');

  /** Toda ação de exceção passa por aqui: é uma chamada só, com o status. */
  async function saveOverride(
    status: 'ADJUSTED' | 'POSTPONED' | 'SKIPPED',
    extra: { amountCents?: number | null; newDate?: string | null } = {},
  ) {
    setError(null);
    try {
      await overrides.mutateAsync({
        id: occurrence.plannedItemId,
        input: {
          entries: [
            {
              occurrenceDate: occurrence.occurrenceDate,
              status,
              ...extra,
            },
          ],
        },
      });
      onDone();
    } catch (err) {
      report(err);
    }
  }

  return (
    <div className="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}

      <dl className="text-sm">
        <div className="flex items-center justify-between gap-3 py-1">
          <dt className="text-muted-foreground">Situação</dt>
          <dd>
            <StatusBadge occurrence={occurrence} />
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-1">
          <dt className="text-muted-foreground">Previsto</dt>
          <dd className="tabular-nums">
            <PlannedMoney cents={occurrence.amountCents} />
            {occurrence.estimated && occurrence.amountCents > 0 && (
              <span className="text-muted-foreground ml-1 text-xs">estimado</span>
            )}
            {occurrence.adjusted && (
              <span className="text-muted-foreground ml-1 text-xs">ajustado</span>
            )}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-1">
          <dt className="text-muted-foreground">Data</dt>
          <dd>
            {formatDate(occurrence.date)}
            {occurrence.postponed && (
              <span className="text-muted-foreground ml-1 text-xs">
                era {formatDate(occurrence.occurrenceDate)}
              </span>
            )}
          </dd>
        </div>
        {occurrence.realizedAmountCents !== null && (
          <div className="flex items-center justify-between gap-3 py-1">
            <dt className="text-muted-foreground">Realizado</dt>
            <dd className="tabular-nums font-medium">
              <Money cents={occurrence.realizedAmountCents} />
              {occurrence.realizedAmountCents !== occurrence.amountCents && (
                <span className="text-muted-foreground ml-1 text-xs">
                  {occurrence.realizedAmountCents > occurrence.amountCents ? '+' : '−'}
                  <Money
                    cents={Math.abs(occurrence.realizedAmountCents - occurrence.amountCents)}
                  />
                </span>
              )}
            </dd>
          </div>
        )}
        {occurrence.note && (
          <div className="flex items-center justify-between gap-3 py-1">
            <dt className="text-muted-foreground">Observação</dt>
            <dd>{occurrence.note}</dd>
          </div>
        )}
      </dl>

      {occurrence.status === 'REALIZED' && (
        <Alert tone="info">
          Esta ocorrência já virou lançamento. Para mudá-la, edite ou apague o lançamento na tela de
          lançamentos — a ocorrência volta a ficar pendente.
        </Alert>
      )}

      {!canEdit && <Alert tone="info">Somente leitura neste espaço.</Alert>}

      {canEdit && occurrence.status === 'SKIPPED' && (
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => saveOverride('ADJUSTED', { amountCents: null })}
        >
          <RotateCcw className="size-4" />
          Desfazer &quot;não vai acontecer&quot;
        </Button>
      )}

      {canEdit && occurrence.status === 'PENDING' && mode === 'menu' && (
        <div className="grid gap-2">
          <Button onClick={() => setMode('confirm')}>
            <Check className="size-4" />
            Confirmar que aconteceu
          </Button>
          <Button variant="outline" onClick={() => setMode('adjust')}>
            <Pencil className="size-4" />
            Ajustar o valor deste mês
          </Button>
          <Button variant="outline" onClick={() => setMode('postpone')}>
            <CalendarClock className="size-4" />
            Adiar
          </Button>
          <Button variant="outline" disabled={pending} onClick={() => saveOverride('SKIPPED')}>
            <X className="size-4" />
            Não vai acontecer
          </Button>
        </div>
      )}

      {canEdit && mode === 'confirm' && (
        <div className="space-y-3">
          <MoneyInput
            label="Quanto foi de verdade"
            valueCents={realCents}
            onValueChange={setRealCents}
            hint="Pode ser diferente do previsto — é este valor que vai para o lançamento."
            autoFocus
          />
          <Input
            label="Quando caiu"
            type="date"
            value={paidDate}
            onChange={(e) => setPaidDate(e.target.value)}
          />
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setMode('menu')} disabled={pending}>
              Voltar
            </Button>
            <Button
              disabled={pending || realCents === null || realCents <= 0}
              onClick={async () => {
                setError(null);
                try {
                  await confirm.mutateAsync({
                    plannedItemId: occurrence.plannedItemId,
                    // A data ORIGINAL é a identidade; `paidDate` é onde o
                    // dinheiro andou. Mandar a data adiada aqui quebraria a
                    // idempotência (UC-084).
                    date: occurrence.occurrenceDate,
                    amountCents: realCents ?? 0,
                    paidDate,
                  });
                  onDone();
                } catch (err) {
                  report(err);
                }
              }}
            >
              {pending ? 'Confirmando…' : 'Confirmar'}
            </Button>
          </div>
        </div>
      )}

      {canEdit && mode === 'adjust' && (
        <div className="space-y-3">
          <MoneyInput
            label="Valor previsto só neste mês"
            valueCents={adjustCents}
            onValueChange={setAdjustCents}
            hint="O item original não muda."
            autoFocus
          />
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setMode('menu')} disabled={pending}>
              Voltar
            </Button>
            <Button
              disabled={pending || adjustCents === null}
              onClick={() => saveOverride('ADJUSTED', { amountCents: adjustCents })}
            >
              Salvar
            </Button>
          </div>
        </div>
      )}

      {canEdit && mode === 'postpone' && (
        <div className="space-y-3">
          <Input
            label="Nova data"
            type="date"
            value={newDate}
            onChange={(e) => setNewDate(e.target.value)}
            hint="A ocorrência aparece na data nova, mas continua sendo a mesma ocorrência."
            autoFocus
          />
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setMode('menu')} disabled={pending}>
              Voltar
            </Button>
            <Button
              disabled={pending || newDate === occurrence.occurrenceDate}
              onClick={() => saveOverride('POSTPONED', { newDate })}
            >
              Adiar
            </Button>
          </div>
        </div>
      )}

      {onBack && mode === 'menu' && (
        <Button variant="ghost" size="sm" onClick={onBack}>
          ← Ver as outras deste mês
        </Button>
      )}
    </div>
  );
}
