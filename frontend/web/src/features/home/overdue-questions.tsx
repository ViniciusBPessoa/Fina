'use client';

import { useState } from 'react';
import type {
  FreeEntry,
  OverdueOccurrence,
  Transaction,
  UpsertOverridesInput,
} from '@fina/contracts';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Money, PlannedMoney } from '@/components/ui/money';
import { StateMark } from '@/components/ui/state-mark';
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
import { TextAction } from '@/components/ui/text-action';
import { GiveValue } from './give-value';

/**
 * Uma pergunta aberta por vez. As outras esperam em linha, até um limite: mais do
 * que isso e o quadro vira um interrogatório.
 */
const IN_LINE = 3;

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
  const [chosen, setChosen] = useState<string | null>(null);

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

  const questions = [
    ...occurrences.map((o) => ({ key: `${o.plannedItemId}-${o.occurrenceDate}`, o, entry: null })),
    ...pending.map((entry) => ({ key: entry.transactionId!, o: null, entry })),
  ];
  const current = questions.find(({ key }) => key === chosen) ?? questions[0];
  const others = questions.filter((question) => question !== current);
  const shown = all ? others : others.slice(0, IN_LINE);
  const rest = others.length - shown.length;

  return (
    <div className="mt-3 space-y-1" aria-busy={busy}>
      {answer && (
        <div role="status" className="pb-2">
          <p>{answer.text}</p>
          <TextAction disabled={busy} onClick={() => void undo()} className="font-semibold">
            Desfazer
          </TextAction>
        </div>
      )}

      {error && <Alert tone="error">{error}</Alert>}

      {current?.o && (
        <Question
          late={plural(current.o.daysLate, 'dia', 'dias')}
          title={
            <>
              {current.o.itemName}
              {current.o.amountCents > 0 ? (
                <>
                  , <Money plain cents={current.o.amountCents} />. Já pagou?
                </>
              ) : (
                '. Quanto veio?'
              )}
            </>
          }
        >
          {canEdit && (
            <>
              {current.o.amountCents > 0 ? (
                <Button size="sm" disabled={busy} onClick={() => void pay(current.o!)}>
                  Paguei
                </Button>
              ) : (
                <GiveValue
                  key={current.key}
                  primary
                  wsId={wsId}
                  plannedItemId={current.o.plannedItemId}
                  date={current.o.occurrenceDate}
                  name={current.o.itemName}
                />
              )}
              {current.o.likelyTransactions.slice(0, 3).map((transaction) => (
                <Button
                  key={transaction.id}
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void point(current.o!, transaction)}
                  className="h-auto max-w-full py-2 text-left whitespace-normal"
                >
                  <span>
                    Já lancei: {transaction.description}, {formatMarginDate(transaction.date)},{' '}
                    <Money plain cents={transaction.amountCents} />
                  </span>
                </Button>
              ))}
              <TextAction disabled={busy} size="sm" onClick={() => void skip(current.o!)}>
                Não vai acontecer
              </TextAction>
            </>
          )}
        </Question>
      )}

      {current?.entry && (
        <Question
          late={null}
          title={
            <>
              {current.entry.name}, <Money plain cents={current.entry.amountCents ?? 0} />. Já saiu
              da conta?
            </>
          }
          note={`era para ${formatMarginDate(current.entry.date)}`}
        >
          {canEdit && (
            <Button size="sm" disabled={busy} onClick={() => void clear(current.entry!)}>
              Já saiu, efetivar
            </Button>
          )}
        </Question>
      )}

      {shown.length > 0 && (
        <ul className="space-y-1">
          {shown.map(({ key, o, entry }) => (
            <li key={key}>
              <button
                type="button"
                onClick={() => setChosen(key)}
                className="ground ground-wait grid min-h-target w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 rounded-control px-3.5 py-2.5 text-left"
              >
                <span className="sr-only">Responder: </span>
                <span>{o?.itemName ?? entry!.name}</span>
                <span className="font-semibold">
                  <PlannedMoney plain cents={o?.amountCents ?? entry!.amountCents ?? 0} />
                </span>
                <StateMark state="overdue" className="col-span-full">
                  {o ? (
                    <> há {plural(o.daysLate, 'dia', 'dias')}</>
                  ) : (
                    <>, era para {formatMarginDate(entry!.date)}</>
                  )}
                </StateMark>
              </button>
            </li>
          ))}
        </ul>
      )}

      {rest > 0 && (
        <TextAction onClick={() => setAll(true)}>
          Ver {plural(rest, 'outro atrasado', 'outros atrasados')}
        </TextAction>
      )}
    </div>
  );
}

/** A pergunta aberta. O amarelo quer dizer isto, e só isto: espera a sua resposta. */
function Question({
  late,
  title,
  note,
  children,
}: {
  late: string | null;
  title: React.ReactNode;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="ground ground-wait rounded-control p-3.5">
      <StateMark state="overdue">{late ? ` há ${late}` : `, ${note}`}</StateMark>
      <h3 className="mt-1.5 text-lg leading-snug font-[650]">{title}</h3>
      <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 empty:hidden">
        {children}
      </div>
    </section>
  );
}
