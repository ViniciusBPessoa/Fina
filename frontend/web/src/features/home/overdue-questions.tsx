'use client';

import { useState } from 'react';
import type {
  FreeEntry,
  OverdueOccurrence,
  Transaction,
  UpsertOverridesInput,
} from '@fina/contracts';
import { Alert } from '@/components/ui/alert';
import { MarginRow } from '@/components/ui/margin-row';
import { Money } from '@/components/ui/money';
import {
  useConfirmOccurrence,
  useLinkOccurrence,
  useOverdueOccurrences,
  useUnlinkOccurrence,
  useUpsertOverrides,
} from '@/features/planned/api';
import { useDeleteTransaction, useUpdateTransaction } from '@/features/transactions/api';
import { ApiError } from '@/lib/api-client';
import { formatMarginDate, plural } from '@/lib/format';

/** Quantas perguntas cabem antes de a tela virar um interrogatório. */
const AT_ONCE = 2;

interface Answer {
  text: React.ReactNode;
  undo: () => Promise<unknown>;
}

/**
 * "Já pagou o condomínio?" (UC-142, UC-143).
 *
 * O dinheiro de um previsto que passou da data continua separado, porque o Fina
 * não sabe se ele saiu. A pergunta tem três respostas, e cada uma mexe no livre
 * de um jeito: pagar não muda (já estava separado); apontar um lançamento que já
 * existe devolve o valor, que estava contado duas vezes; "não vai acontecer"
 * também devolve. O recado depois da resposta diz qual das três foi, e desfaz.
 */
export function OverdueQuestions({
  wsId,
  pending,
  canEdit,
}: {
  wsId: string;
  /** Lançamentos pendentes que passaram da data: a pergunta deles é outra. */
  pending: FreeEntry[];
  canEdit: boolean;
}) {
  const overdue = useOverdueOccurrences(wsId);
  const confirm = useConfirmOccurrence(wsId);
  const link = useLinkOccurrence(wsId);
  const unlink = useUnlinkOccurrence(wsId);
  const overrides = useUpsertOverrides(wsId);
  const remove = useDeleteTransaction(wsId);
  const update = useUpdateTransaction(wsId);

  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);

  const occurrences = overdue.data?.occurrences ?? [];
  const total = occurrences.length + pending.length;
  if (total === 0 && !answer) return null;

  async function run(action: () => Promise<Answer>) {
    setBusy(true);
    setError(null);
    try {
      setAnswer(await action());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não deu certo. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (!answer) return;
    setBusy(true);
    setError(null);
    try {
      await answer.undo();
      setAnswer(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível desfazer.');
    } finally {
      setBusy(false);
    }
  }

  const pay = (o: OverdueOccurrence) =>
    run(async () => {
      const transaction = await confirm.mutateAsync({
        plannedItemId: o.plannedItemId,
        date: o.occurrenceDate,
        amountCents: o.amountCents,
        paidDate: o.date,
      });
      return {
        text: (
          <>
            {o.itemName}: pagamento anotado em {formatMarginDate(o.date)}. O livre não mudou, porque
            os <Money plain cents={o.amountCents} /> já estavam separados.
          </>
        ),
        undo: () => remove.mutateAsync(transaction.id),
      };
    });

  const point = (o: OverdueOccurrence, transaction: Transaction) =>
    run(async () => {
      await link.mutateAsync({
        plannedItemId: o.plannedItemId,
        date: o.occurrenceDate,
        transactionId: transaction.id,
      });
      return {
        text: (
          <>
            {o.itemName} é o lançamento “{transaction.description}”. Os{' '}
            <Money plain cents={o.amountCents} /> estavam separados à toa e voltaram para o livre.
          </>
        ),
        undo: () => unlink.mutateAsync(transaction.id),
      };
    });

  const skip = (o: OverdueOccurrence) =>
    run(async () => {
      const { occurrenceDate } = o;
      const save = (exception: UpsertOverridesInput['entries'][number]) =>
        overrides.mutateAsync({ id: o.plannedItemId, input: { entries: [exception] } });
      // Pular troca a exceção que já existia, e o desfazer precisa devolvê-la: o
      // adiamento e o valor ajustado para esta vez. Sem nenhum dos dois,
      // `ADJUSTED` sem valor apaga a exceção.
      const amountCents = o.adjusted ? o.amountCents : null;
      const restore = () =>
        save(
          o.postponed
            ? { occurrenceDate, status: 'POSTPONED', newDate: o.date, amountCents }
            : { occurrenceDate, status: 'ADJUSTED', amountCents },
        );
      await save({ occurrenceDate, status: 'SKIPPED' });
      return {
        text: (
          <>
            {o.itemName} não vai acontecer desta vez. Os <Money plain cents={o.amountCents} />{' '}
            voltaram para o livre.
          </>
        ),
        undo: restore,
      };
    });

  const clear = (entry: FreeEntry) =>
    run(async () => {
      const id = entry.transactionId!;
      await update.mutateAsync({ id, input: { status: 'CLEARED' } });
      return {
        text: <>{entry.name}: já saiu da conta. O livre não mudou.</>,
        undo: () => update.mutateAsync({ id, input: { status: 'PENDING' } }),
      };
    });

  const shown = all ? occurrences : occurrences.slice(0, AT_ONCE);
  const shownPending = all ? pending : pending.slice(0, Math.max(0, AT_ONCE - shown.length));
  const rest = total - shown.length - shownPending.length;

  return (
    <div className="space-y-10" aria-busy={busy}>
      {answer && (
        <MarginRow margin="agora">
          <div role="status">
            <p>{answer.text}</p>
            <button type="button" className="lk" disabled={busy} onClick={() => void undo()}>
              Desfazer
            </button>
          </div>
        </MarginRow>
      )}

      {error && (
        <MarginRow>
          <Alert tone="error">{error}</Alert>
        </MarginRow>
      )}

      {shown.map((o) => (
        <MarginRow
          key={`${o.plannedItemId}-${o.occurrenceDate}`}
          late
          margin={
            <>
              venceu {formatMarginDate(o.date)}
              <br className="hidden md:block" />
              <span className="md:hidden">, </span>
              há {plural(o.daysLate, 'dia', 'dias')}
            </>
          }
        >
          <h2 className="font-title text-[1.4rem] leading-tight tracking-tight md:text-[1.6rem]">
            {o.itemName}
            {o.amountCents > 0 && (
              <>
                , <Money plain cents={o.amountCents} className="proportional" />
              </>
            )}
            . Já pagou?
          </h2>
          {canEdit && (
            <div className="mt-1.5 flex flex-col items-start">
              {o.amountCents > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  className="lk font-[650] decoration-2"
                  onClick={() => void pay(o)}
                >
                  Paguei, confirmar
                </button>
              )}
              {o.likelyTransactions.slice(0, 3).map((transaction) => (
                <button
                  key={transaction.id}
                  type="button"
                  disabled={busy}
                  className="lk"
                  onClick={() => void point(o, transaction)}
                >
                  <span>
                    Já lancei: {transaction.description}, {formatMarginDate(transaction.date)},{' '}
                    <Money plain cents={transaction.amountCents} />
                  </span>
                </button>
              ))}
              <button type="button" disabled={busy} className="lk" onClick={() => void skip(o)}>
                Não vai acontecer
              </button>
            </div>
          )}
        </MarginRow>
      ))}

      {shownPending.map((entry) => (
        <MarginRow
          key={entry.transactionId}
          late
          margin={<>era para {formatMarginDate(entry.date)}</>}
        >
          <h2 className="font-title text-[1.4rem] leading-tight tracking-tight md:text-[1.6rem]">
            {entry.name}, <Money plain cents={entry.amountCents ?? 0} className="proportional" />.
            Já saiu da conta?
          </h2>
          {canEdit && (
            <button
              type="button"
              disabled={busy}
              className="lk mt-1.5 font-[650] decoration-2"
              onClick={() => void clear(entry)}
            >
              Já saiu, efetivar
            </button>
          )}
        </MarginRow>
      ))}

      {rest > 0 && (
        <MarginRow>
          <button type="button" className="lk text-warning" onClick={() => setAll(true)}>
            Ver {plural(rest, 'outro atrasado', 'outros atrasados')}
          </button>
        </MarginRow>
      )}
    </div>
  );
}
