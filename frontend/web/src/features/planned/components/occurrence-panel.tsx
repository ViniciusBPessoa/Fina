'use client';

/**
 * O que fazer com uma ocorrência da grade (UC-082 a UC-085, UC-142).
 *
 * Abre no lugar, logo abaixo da linha tocada, e não num painel por cima: quem
 * ajusta março quer continuar vendo fevereiro e abril. Um toque abre, no
 * computador e no celular; não há duplo clique nem ação escondida.
 *
 * As respostas possíveis para "o que houve com o aluguel de março?" são
 * diferentes entre si, e a tela não as reduz a um botão "editar": confirmar cria
 * lançamento, "já lancei" aponta um que existe, ajustar e adiar gravam uma
 * exceção, "não vai acontecer" a cancela.
 */

import { useState } from 'react';
import type { Occurrence, PlannedItem } from '@fina/contracts';
import { addDays } from '@fina/utils';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Money, PlannedMoney } from '@/components/ui/money';
import { MoneyInput } from '@/components/ui/money-input';
import { useTransactions } from '@/features/transactions/api';
import { ApiError } from '@/lib/api-client';
import { formatDate, formatLongDay, formatMarginDate, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  useConfirmOccurrence,
  useLinkOccurrence,
  useUnlinkOccurrence,
  useUpsertOverrides,
} from '../api';
import { occurrenceState } from './occurrence-state';

type Mode = 'menu' | 'confirm' | 'link' | 'adjust' | 'postpone';

export function OccurrencePanel({
  wsId,
  item,
  occurrences,
  canEdit,
  onDone,
}: {
  wsId: string;
  item: PlannedItem;
  occurrences: Occurrence[];
  canEdit: boolean;
  onDone: () => void;
}) {
  // Item semanal tem várias ocorrências no mês: escolhe-se uma antes de agir.
  const [chosen, setChosen] = useState<string | null>(null);
  const selected =
    occurrences.length === 1
      ? occurrences[0]!
      : (occurrences.find((o) => o.occurrenceDate === chosen) ?? null);

  return (
    <div className="animate-open max-w-prose pt-1 pb-5">
      {occurrences.length > 1 && (
        <ul className="mb-3">
          {occurrences.map((occurrence) => {
            const state = occurrenceState(occurrence);
            return (
              <li key={occurrence.occurrenceDate}>
                <button
                  type="button"
                  aria-expanded={occurrence.occurrenceDate === chosen}
                  onClick={() =>
                    setChosen(
                      occurrence.occurrenceDate === chosen ? null : occurrence.occurrenceDate,
                    )
                  }
                  className="flex min-h-[44px] w-full items-center justify-between gap-6 text-left hover:underline hover:underline-offset-4"
                >
                  <span className={state.className}>{formatMarginDate(occurrence.date)}</span>
                  <span>
                    <span className="text-muted-foreground text-sm">{state.label}</span>{' '}
                    <PlannedMoney plain cents={occurrence.amountCents} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {selected && (
        <Detail
          key={selected.occurrenceDate}
          wsId={wsId}
          item={item}
          occurrence={selected}
          canEdit={canEdit}
          onDone={onDone}
        />
      )}
    </div>
  );
}

function Detail({
  wsId,
  item,
  occurrence,
  canEdit,
  onDone,
}: {
  wsId: string;
  item: PlannedItem;
  occurrence: Occurrence;
  canEdit: boolean;
  onDone: () => void;
}) {
  const confirm = useConfirmOccurrence(wsId);
  const overrides = useUpsertOverrides(wsId);
  const unlink = useUnlinkOccurrence(wsId);

  const pendingState = occurrence.status === 'PENDING';
  // Quem abre a conta de luz de março quase sempre veio digitar quanto deu: o
  // campo já vem aberto, e as outras respostas ficam embaixo.
  const varies = canEdit && pendingState && item.amountMode === 'VARIABLE';
  const [mode, setMode] = useState<Mode>(varies ? 'adjust' : 'menu');
  const [error, setError] = useState<string | null>(null);

  // Sem estimativa os campos começam vazios: "0,00" pareceria uma sugestão.
  const initialCents = occurrence.amountCents || null;
  const [realCents, setRealCents] = useState<number | null>(initialCents);
  const [paidDate, setPaidDate] = useState(occurrence.date);
  const [adjustCents, setAdjustCents] = useState<number | null>(initialCents);
  const [newDate, setNewDate] = useState(occurrence.date);

  const busy = confirm.isPending || overrides.isPending || unlink.isPending;
  const state = occurrenceState(occurrence);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não consegui salvar.');
    }
  }

  /** Toda exceção passa por aqui: é uma chamada só, com o status. */
  const saveOverride = (
    status: 'ADJUSTED' | 'POSTPONED' | 'SKIPPED',
    extra: { amountCents?: number | null; newDate?: string | null } = {},
  ) =>
    run(() =>
      overrides.mutateAsync({
        id: occurrence.plannedItemId,
        input: { entries: [{ occurrenceDate: occurrence.occurrenceDate, status, ...extra }] },
      }),
    );

  const submit = (action: () => void) => (event: React.FormEvent) => {
    event.preventDefault();
    action();
  };

  const word = (label: string, next: Mode) => (
    <button type="button" className="lk" onClick={() => setMode(next)}>
      {label}
    </button>
  );

  return (
    <div>
      <p>
        <strong>{occurrence.itemName}</strong>, {formatLongDay(occurrence.date)}: {state.label}
        {occurrence.realizedAmountCents !== null ? (
          <>
            {' '}
            em <Money plain cents={occurrence.realizedAmountCents} />
            {occurrence.realizedAmountCents !== occurrence.amountCents &&
              occurrence.amountCents > 0 && (
                <>
                  , e o previsto era <Money plain cents={occurrence.amountCents} />
                </>
              )}
          </>
        ) : (
          <>
            , <PlannedMoney plain cents={occurrence.amountCents} />
          </>
        )}
        .
        {occurrence.postponed && (
          <span className="text-muted-foreground">
            {' '}
            Era {formatDate(occurrence.occurrenceDate)}.
          </span>
        )}
        {occurrence.adjusted && (
          <span className="text-muted-foreground"> O valor foi ajustado só para esta vez.</span>
        )}
        {occurrence.note && <span className="text-muted-foreground"> {occurrence.note}</span>}
      </p>

      {error && <Alert tone="error">{error}</Alert>}

      {!canEdit && <p className="text-muted-foreground">Somente leitura neste espaço.</p>}

      {canEdit && occurrence.status === 'REALIZED' && (
        <>
          <p className="text-muted-foreground text-sm">
            Já virou lançamento. Para mudar o valor, edite o lançamento no Extrato.
          </p>
          {occurrence.transactionId && (
            <button
              type="button"
              className="lk"
              disabled={busy}
              onClick={() => void run(() => unlink.mutateAsync(occurrence.transactionId!))}
            >
              Desligar do lançamento, que continua no Extrato
            </button>
          )}
        </>
      )}

      {canEdit && occurrence.status === 'SKIPPED' && (
        <button
          type="button"
          className="lk"
          disabled={busy}
          onClick={() => void saveOverride('ADJUSTED', { amountCents: null })}
        >
          Desfazer, vai acontecer sim
        </button>
      )}

      {canEdit && mode === 'adjust' && (
        <form
          className="mt-2 flex flex-wrap items-end gap-x-5 gap-y-2"
          onSubmit={submit(() => void saveOverride('ADJUSTED', { amountCents: adjustCents }))}
        >
          <MoneyInput
            label="Valor só desta vez"
            valueCents={adjustCents}
            onValueChange={setAdjustCents}
            autoFocus
            className="w-44"
          />
          {/* Vazio é uma resposta: apaga o ajuste e volta ao valor do item. */}
          <Button
            type="submit"
            size="sm"
            disabled={busy || (adjustCents === null && !occurrence.adjusted)}
          >
            {adjustCents === null && occurrence.adjusted ? 'Voltar ao normal' : 'Guardar'}
          </Button>
          {!varies && word('Voltar', 'menu')}
        </form>
      )}

      {canEdit && pendingState && (mode === 'menu' || (varies && mode === 'adjust')) && (
        <div className="mt-1 flex flex-col items-start">
          <button
            type="button"
            className="lk font-[650] decoration-2"
            onClick={() => setMode('confirm')}
          >
            Confirmar que aconteceu
          </button>
          {word('Já lancei', 'link')}
          {!varies && word('Ajustar só desta vez', 'adjust')}
          {word('Adiar', 'postpone')}
          <button
            type="button"
            className="lk"
            disabled={busy}
            onClick={() => void saveOverride('SKIPPED')}
          >
            Não vai acontecer
          </button>
        </div>
      )}

      {canEdit && mode === 'confirm' && (
        <form
          className="mt-2 flex flex-wrap items-end gap-x-5 gap-y-3"
          onSubmit={submit(
            () =>
              void run(() =>
                confirm.mutateAsync({
                  plannedItemId: occurrence.plannedItemId,
                  // A data ORIGINAL é a identidade; `paidDate` é onde o dinheiro
                  // andou. Mandar a data adiada aqui quebraria a idempotência
                  // (UC-084).
                  date: occurrence.occurrenceDate,
                  amountCents: realCents ?? 0,
                  paidDate,
                }),
              ),
          )}
        >
          <MoneyInput
            label="Quanto foi de verdade"
            valueCents={realCents}
            onValueChange={setRealCents}
            autoFocus
            className="w-44"
          />
          <Input
            label="Quando caiu"
            type="date"
            value={paidDate}
            onChange={(e) => setPaidDate(e.target.value)}
            className="w-44"
          />
          <Button type="submit" size="sm" disabled={busy || realCents === null || realCents <= 0}>
            {busy ? 'Confirmando…' : 'Confirmar'}
          </Button>
          {word('Voltar', varies ? 'adjust' : 'menu')}
        </form>
      )}

      {canEdit && mode === 'postpone' && (
        <form
          className="mt-2 flex flex-wrap items-end gap-x-5 gap-y-3"
          onSubmit={submit(
            () =>
              void saveOverride('POSTPONED', {
                newDate,
                // O valor ajustado para esta vez acompanha a nova data.
                ...(occurrence.adjusted ? { amountCents: occurrence.amountCents } : {}),
              }),
          )}
        >
          <Input
            label="Nova data"
            type="date"
            value={newDate}
            onChange={(e) => setNewDate(e.target.value)}
            autoFocus
            className="w-44"
          />
          <Button
            type="submit"
            size="sm"
            disabled={busy || !newDate || newDate === occurrence.occurrenceDate}
          >
            Adiar
          </Button>
          {word('Voltar', varies ? 'adjust' : 'menu')}
        </form>
      )}

      {canEdit && mode === 'link' && (
        <LinkList
          wsId={wsId}
          occurrence={occurrence}
          onDone={onDone}
          onBack={() => setMode(varies ? 'adjust' : 'menu')}
        />
      )}
    </div>
  );
}

/** Dias para cada lado em que um lançamento ainda pode ser esta ocorrência. */
const WINDOW_DAYS = 20;

/**
 * "Já lancei" (UC-142): os lançamentos do mesmo tipo perto da data, do valor mais
 * parecido para o menos. A pessoa aponta; nada é ligado sozinho.
 */
function LinkList({
  wsId,
  occurrence,
  onDone,
  onBack,
}: {
  wsId: string;
  occurrence: Occurrence;
  onDone: () => void;
  onBack: () => void;
}) {
  const link = useLinkOccurrence(wsId);
  const [error, setError] = useState<string | null>(null);
  const near = useTransactions(wsId, {
    type: occurrence.type,
    from: addDays(occurrence.date, -WINDOW_DAYS),
    to: addDays(occurrence.date, WINDOW_DAYS),
    page: 1,
    pageSize: 100,
    sort: 'date:desc',
  });

  const distance = (cents: number) => Math.abs(cents - occurrence.amountCents);
  const options = (near.data?.data ?? [])
    .filter((tx) => tx.plannedItemId === null)
    .sort((a, b) => distance(a.amountCents) - distance(b.amountCents))
    .slice(0, 6);

  return (
    <div className={cn('mt-2', near.isFetching && 'opacity-60')}>
      <p className="text-muted-foreground">
        {near.isPending
          ? 'Procurando…'
          : options.length === 0
            ? `Nenhum lançamento solto a menos de ${WINDOW_DAYS} dias desta data.`
            : `Qual destes é? ${plural(options.length, 'lançamento parecido', 'lançamentos parecidos')}.`}
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      <ul>
        {options.map((tx) => (
          <li key={tx.id}>
            <button
              type="button"
              className="lk"
              disabled={link.isPending}
              onClick={async () => {
                setError(null);
                try {
                  await link.mutateAsync({
                    plannedItemId: occurrence.plannedItemId,
                    date: occurrence.occurrenceDate,
                    transactionId: tx.id,
                  });
                  onDone();
                } catch (err) {
                  setError(err instanceof ApiError ? err.message : 'Não consegui ligar os dois.');
                }
              }}
            >
              <span>
                {tx.description}, {formatMarginDate(tx.date)},{' '}
                <Money plain cents={tx.amountCents} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="lk text-muted-foreground" onClick={onBack}>
        Voltar
      </button>
    </div>
  );
}
