'use client';

/**
 * Escrever o que gastou ou recebeu (UC-046, UC-141).
 *
 * Uma frase no lugar de um formulário: "86,40 no Hortifruti, no cartão". Embaixo
 * a tela diz o que entendeu, com cada trecho trocável no lugar, e o que o livre
 * passa a ser, ANTES de salvar. É essa segunda parte que faz lançar valer a
 * pena: o número que interessa muda na frente de quem decide.
 *
 * "Guardei 300 na poupança" é transferência, e não gasto: as duas contas aparecem
 * no lugar da categoria.
 *
 * O formulário inteiro (etiquetas, observações, pendente)
 * continua existindo e abre daqui já preenchido.
 */

import Link from 'next/link';
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import type { Account } from '@fina/contracts';
import { parseNotification, parseSentence } from '@fina/parsers';
import { today } from '@fina/utils';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError, failedToLoad } from '@/components/ui/load-error';
import { Column, MarginRow } from '@/components/ui/margin-row';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { useAccounts } from '@/features/accounts/api';
import { useCategories, useTags } from '@/features/categories/api';
import { useCreateInstallments, useCancelInstallments } from '@/features/credit-cards/api';
import { useConfirmOccurrence } from '@/features/planned/api';
import { useSummary } from '@/features/reports/api';
import {
  useCreateTransaction,
  useDeleteTransaction,
  useTransactions,
} from '@/features/transactions/api';
import { TransactionSheet } from '@/features/transactions/components/transaction-sheet';
import {
  freeAfter,
  freeAfterTransfer,
  plannedLookalike,
} from '@/features/transactions/free-effect';
import { ApiError } from '@/lib/api-client';
import { currentMonth, formatLongDay, formatMonthLong } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/providers/workspace-provider';

type EntryType = 'INCOME' | 'EXPENSE' | 'TRANSFER';

/** O que a pessoa trocou à mão. Vale mais que a frase até a próxima anotação. */
interface Override {
  type?: EntryType;
  accountId?: string;
  toAccountId?: string;
  categoryId?: string;
  date?: string;
}

interface Saved {
  text: string;
  cents: number;
  undo: () => Promise<unknown>;
}

/** Texto comprido com "R$" é notificação colada, e o banco escreve de outro jeito. */
function read(text: string, accounts: Account[]) {
  const pasted = text.length > 40 && /R\$/.test(text) ? parseNotification(text, today()) : null;
  if (!pasted) return parseSentence(text, today(), accounts);

  const wanted = pasted.channel === 'CARD' ? 'CREDIT_CARD' : 'CHECKING';
  return {
    amountCents: pasted.amountCents,
    type: pasted.type,
    description: pasted.description,
    date: pasted.date,
    accountId: accounts.find((account) => account.type === wanted)?.id ?? null,
    installments: 1,
  };
}

export default function WritePage() {
  const ws = useWorkspace();
  const base = `/w/${ws.workspaceId}`;
  const accounts = useAccounts(ws.workspaceId);
  const categories = useCategories(ws.workspaceId);

  if (failedToLoad(accounts) || failedToLoad(categories)) {
    return (
      <Column className="py-6">
        <MarginRow>
          <LoadError queries={[accounts, categories]} what="as suas contas" />
        </MarginRow>
      </Column>
    );
  }
  if (!accounts.data || !categories.data) {
    return (
      <Column className="pt-6">
        <MarginRow margin={`hoje, ${formatLongDay(today())}`}>
          <Skeleton className="h-12 w-full" />
        </MarginRow>
      </Column>
    );
  }

  const active = accounts.data.accounts.filter((account) => !account.archivedAt);
  if (active.length === 0 || !ws.canEdit) {
    return (
      <Column className="pt-6">
        <MarginRow>
          <h1 className="sr-only">Anotar um gasto ou um recebimento</h1>
          <EmptyState
            title={ws.canEdit ? 'Falta uma conta' : 'Você só pode ver este espaço'}
            description={
              ws.canEdit
                ? 'Todo gasto sai de algum lugar. Diga quanto há na conta que você mais usa e volte aqui.'
                : 'Quem convidou você pode mudar o seu papel para editar.'
            }
            action={
              <Link href={base} className="lk">
                Ir para o Início
              </Link>
            }
          />
        </MarginRow>
      </Column>
    );
  }

  return <Writer accounts={active} />;
}

function Writer({ accounts }: { accounts: Account[] }) {
  const ws = useWorkspace();
  const base = `/w/${ws.workspaceId}`;
  const input = useRef<HTMLInputElement>(null);

  const categories = useCategories(ws.workspaceId).data ?? [];
  const tags = useTags(ws.workspaceId);
  const summary = useSummary(ws.workspaceId, currentMonth());
  const create = useCreateTransaction(ws.workspaceId);
  const installments = useCreateInstallments(ws.workspaceId);
  const confirm = useConfirmOccurrence(ws.workspaceId);
  const remove = useDeleteTransaction(ws.workspaceId);
  const removeInstallments = useCancelInstallments(ws.workspaceId);

  const [text, setText] = useState('');
  const [override, setOverride] = useState<Override>({});
  const [saved, setSaved] = useState<Saved | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  /** "Não, é outro gasto": não pergunta de novo pela mesma frase. */
  const [notPlanned, setNotPlanned] = useState(false);

  const parsed = useMemo(() => read(text, accounts), [text, accounts]);
  const type = override.type ?? parsed.type;
  const date = override.date || parsed.date;
  const description = parsed.description;
  const amountCents = parsed.amountCents;

  /**
   * O histórico responde duas coisas que a frase não disse: a categoria (a mesma
   * da última vez neste lugar) e a conta (a da última vez, ou a do último
   * lançamento, quando o lugar é novo).
   */
  const search = useDeferredValue(description);
  const similar = useTransactions(
    ws.workspaceId,
    { q: search, page: 1, pageSize: 10, sort: 'date:desc' },
    { enabled: search.length >= 3 },
  );
  const latest = useTransactions(ws.workspaceId, {
    to: today(),
    page: 1,
    pageSize: 5,
    sort: 'date:desc',
  });

  const past = search.length >= 3 ? similar.data?.data.filter((tx) => tx.type === type) : undefined;
  const usable = (id: string | null | undefined) => accounts.find((account) => account.id === id);
  /** Cartão não é ponta de transferência: mandar dinheiro para ele é pagar fatura. */
  const own = accounts.filter((a) => a.type !== 'CREDIT_CARD');
  const moving = type === 'TRANSFER';
  const target = moving
    ? own.find((a) => a.id === (override.toAccountId ?? parsed.toAccountId))
    : undefined;
  const source = moving
    ? (own.find((a) => a.id === (override.accountId ?? parsed.accountId)) ??
      own.find((a) => a.type === 'CHECKING' && a.id !== target?.id) ??
      own.find((a) => a.id !== target?.id))
    : undefined;

  const account =
    source ??
    usable(override.accountId) ??
    usable(parsed.accountId) ??
    usable(past?.[0]?.accountId) ??
    usable(latest.data?.data.find((tx) => tx.type === type)?.accountId) ??
    accounts.find((a) => a.type === 'CHECKING') ??
    accounts[0]!;

  const options = categories.filter((category) => category.type === type);
  const remembered = past?.find((tx) => tx.categoryId)?.categoryId;
  const guessed = options.find((c) => c.id === remembered) ?? null;
  const category =
    override.categoryId === undefined
      ? guessed
      : (options.find((c) => c.id === override.categoryId) ?? null);

  const count = account.type === 'CREDIT_CARD' && type === 'EXPENSE' ? parsed.installments : 1;
  const free = summary.data?.freeUntilMonthEnd;
  const planned =
    free && amountCents && !notPlanned && count === 1 && type !== 'TRANSFER'
      ? plannedLookalike(free, { type, amountCents, description })
      : null;

  const pending =
    create.isPending || installments.isPending || confirm.isPending || remove.isPending;
  const ready =
    amountCents !== null &&
    (moving ? target !== undefined && target.id !== account.id : description !== '');
  /** "Paguei a fatura" como gasto contaria de novo o que o cartão já contou. */
  const invoiceCard =
    type === 'EXPENSE' && /(?<!\p{L})fatura(?!\p{L})/iu.test(text)
      ? accounts.find((a) => a.type === 'CREDIT_CARD')
      : undefined;

  function reset() {
    setText('');
    setOverride({});
    setNotPlanned(false);
    input.current?.focus();
  }

  async function save(asPlanned: boolean) {
    if (!ready || pending) return;
    setError(null);
    const name = description || (target ? `Transferência para ${target.name}` : '');
    try {
      let undo: () => Promise<unknown>;

      if (asPlanned && planned?.plannedItemId && planned.plannedDate) {
        const tx = await confirm.mutateAsync({
          plannedItemId: planned.plannedItemId,
          date: planned.plannedDate,
          amountCents,
          paidDate: date,
          accountId: account.id,
        });
        undo = () => remove.mutateAsync(tx.id);
      } else if (count > 1) {
        const result = await installments.mutateAsync({
          totalCents: amountCents,
          count,
          date,
          description,
          accountId: account.id,
          categoryId: category?.id ?? null,
          status: 'CLEARED',
          tagIds: [],
        });
        undo = () => removeInstallments.mutateAsync(result.groupId);
      } else {
        const tx = await create.mutateAsync({
          type,
          // Data que ainda não chegou é compromisso, e não dinheiro que saiu.
          status: date > today() ? 'PENDING' : 'CLEARED',
          date,
          amountCents,
          description: name,
          accountId: account.id,
          toAccountId: target?.id ?? null,
          categoryId: moving ? null : (category?.id ?? null),
          tagIds: [],
        });
        undo = () => remove.mutateAsync(tx.id);
      }

      setSaved({
        text: asPlanned && planned ? planned.name : name,
        cents: amountCents,
        undo,
      });
      reset();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar. Tente de novo.');
    }
  }

  async function onUndo() {
    if (!saved) return;
    setError(null);
    try {
      await saved.undo();
      setSaved(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível desfazer.');
    }
  }

  const word = 'tappable bg-transparent font-[650] min-h-[44px] max-w-full';

  return (
    <Column className="md:pt-4">
      <MarginRow margin={`hoje, ${formatLongDay(today())}`}>
        <h1 className="sr-only">Anotar um gasto ou um recebimento</h1>
        {saved && (
          <div role="status" className="mb-6">
            <p>
              Anotado: {saved.text}, <Money plain cents={saved.cents} />.
              {free && (
                <>
                  {' '}
                  {free.freeCents < 0 ? 'Faltam' : 'Ficam'}{' '}
                  <Money plain cents={Math.abs(free.freeCents)} />{' '}
                  {free.freeCents < 0 ? 'para o mês fechar.' : 'livres até o fim do mês.'}
                </>
              )}
            </p>
            <div className="flex flex-wrap gap-x-6">
              <button type="button" className="lk" onClick={() => void onUndo()}>
                Desfazer
              </button>
              <Link href={base} className="lk">
                Voltar ao Início
              </Link>
            </div>
          </div>
        )}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save(planned !== null);
          }}
        >
          <label htmlFor="escrever" className="text-muted-foreground text-sm">
            {saved ? 'E mais o quê?' : 'O que você gastou ou recebeu'}
          </label>
          <input
            ref={input}
            id="escrever"
            data-money
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setNotPlanned(false);
            }}
            placeholder="86,40 no Hortifruti, no cartão"
            autoComplete="off"
            enterKeyHint="done"
            autoFocus
            className="border-foreground placeholder:text-muted-foreground w-full border-b-2 bg-transparent pt-1 pb-2 text-[1.35rem] md:text-[1.75rem]"
          />

          {text.trim() === '' ? (
            <div className="text-muted-foreground mt-6 max-w-prose space-y-2">
              <p>
                Diga o valor e onde foi. “32 na padaria, no Pix”, “300 de tênis em 3x no cartão”,
                “recebi 200 da Maria ontem” e “guardei 300 na poupança” funcionam.
              </p>
              <p>A notificação do banco também: copie o texto dela e cole aqui.</p>
            </div>
          ) : amountCents === null ? (
            <p className="text-muted-foreground mt-6">Falta o valor.</p>
          ) : (
            <>
              <p className="mt-6 text-[1.2rem] leading-[1.9] md:text-[1.35rem]">
                Entendi:{' '}
                <Inline
                  label="Entrou ou saiu"
                  className={word}
                  value={type}
                  onChange={(value) =>
                    setOverride((o) => ({
                      ...o,
                      type: value as EntryType,
                      // A categoria de saída não existe do outro lado.
                      categoryId: undefined,
                    }))
                  }
                  options={[
                    ['EXPENSE', 'gastei'],
                    ['INCOME', 'recebi'],
                    ...(own.length > 1 || moving
                      ? [['TRANSFER', 'passei'] as [string, string]]
                      : []),
                  ]}
                />{' '}
                <Money plain cents={amountCents} className="proportional font-[650]" />
                {count > 1 && <> em {count} vezes</>}
                {description !== '' && (
                  <>
                    , <strong className="font-[650]">{description}</strong>
                  </>
                )}
                {moving ? (description === '' ? ' de ' : ', de ') : ', '}
                <Inline
                  label={moving ? 'Sai de' : 'Conta'}
                  className={word}
                  value={account.id}
                  onChange={(accountId) => setOverride((o) => ({ ...o, accountId }))}
                  options={(moving ? own : accounts).map((a) => [a.id, a.name])}
                />
                {moving && (
                  <>
                    {' '}
                    para{' '}
                    <Inline
                      label="Vai para"
                      className={word}
                      value={target?.id ?? ''}
                      onChange={(toAccountId) => setOverride((o) => ({ ...o, toAccountId }))}
                      options={[
                        ...(target ? [] : [['', 'qual conta?'] as [string, string]]),
                        ...own.map((a): [string, string] => [a.id, a.name]),
                      ]}
                    />
                  </>
                )}
                , em{' '}
                <input
                  type="date"
                  aria-label="Data"
                  value={date}
                  onChange={(event) => setOverride((o) => ({ ...o, date: event.target.value }))}
                  className={word}
                />
                {!moving && (
                  <>
                    , como{' '}
                    <Inline
                      label="Categoria"
                      className={word}
                      value={category?.id ?? ''}
                      onChange={(categoryId) => setOverride((o) => ({ ...o, categoryId }))}
                      options={[
                        ['', 'sem categoria'],
                        ...options.map((c): [string, string] => [c.id, c.name]),
                      ]}
                    />
                  </>
                )}
                .
              </p>

              {invoiceCard && (
                <p className="mt-4">
                  Se é o pagamento da fatura, registre nela: as compras já contaram, e um gasto novo
                  contaria de novo.{' '}
                  <Link href={`${base}/cartoes/${invoiceCard.id}/faturas`} className="lk">
                    Ir para as faturas
                  </Link>
                </p>
              )}

              {moving && !ready ? (
                <p className="text-muted-foreground mt-4">
                  {own.length < 2 ? (
                    <>
                      Falta cadastrar a conta para onde o dinheiro foi.{' '}
                      <Link href={`${base}/contas`} className="lk">
                        Ir para Contas
                      </Link>
                    </>
                  ) : target ? (
                    'As duas contas são a mesma.'
                  ) : (
                    'Falta dizer para qual conta foi.'
                  )}
                </p>
              ) : !moving && description === '' ? (
                <p className="text-muted-foreground mt-4">Falta dizer onde foi ou com o quê.</p>
              ) : (
                <>
                  {planned ? (
                    <p className="mt-5 text-[1.2rem] md:text-[1.35rem]">
                      É {planned.name}, {planned.overdue ? 'que venceu' : 'previsto para'}{' '}
                      {planned.overdue
                        ? `em ${formatLongDay(planned.date)}`
                        : formatLongDay(planned.date)}
                      ?{' '}
                      <PlannedEffect
                        planned={planned.amountCents}
                        cents={amountCents}
                        income={type === 'INCOME'}
                      />
                    </p>
                  ) : (
                    free && (
                      <After
                        free={free}
                        effect={
                          type === 'TRANSFER'
                            ? freeAfterTransfer(free, { amountCents, date }, account, target!)
                            : freeAfter(
                                free,
                                {
                                  type,
                                  amountCents,
                                  date,
                                  accountId: account.id,
                                  installments: count,
                                },
                                account,
                              )
                        }
                      />
                    )
                  )}

                  <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2">
                    <Button type="submit" size="lg" disabled={!ready || pending}>
                      {pending ? 'Salvando…' : planned ? 'Sim, é esse' : 'Salvar'}
                    </Button>
                    {planned && (
                      <button type="button" className="lk" onClick={() => setNotPlanned(true)}>
                        Não, é {type === 'INCOME' ? 'outra entrada' : 'outro gasto'}
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </form>

        {error && (
          <Alert tone="error" className="mt-5">
            {error}
          </Alert>
        )}

        <button type="button" className="lk mt-8 text-sm" onClick={() => setFull(true)}>
          Abrir o formulário completo
        </button>
      </MarginRow>

      {full && (
        <TransactionSheet
          wsId={ws.workspaceId}
          open
          onClose={() => {
            setFull(false);
            reset();
          }}
          transaction={null}
          accounts={accounts}
          categories={categories}
          tags={tags.data ?? []}
          draft={{
            type,
            date,
            description,
            ...(amountCents ? { amountCents } : {}),
            ...(text.trim() ? { accountId: account.id } : {}),
            ...(target ? { toAccountId: target.id } : {}),
            ...(category && !moving ? { categoryId: category.id } : {}),
            installments: count,
          }}
        />
      )}
    </Column>
  );
}

/** Uma palavra da frase que se troca no lugar: o seletor do próprio aparelho. */
function Inline({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn(
        '[&>*]:bg-background cursor-pointer appearance-none [field-sizing:content]',
        className,
      )}
    >
      {options.map(([id, name]) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}

type Free = NonNullable<ReturnType<typeof useSummary>['data']>['freeUntilMonthEnd'];

const OUTSIDE = {
  account: 'O livre não muda. Ele só conta o dinheiro da conta corrente, da carteira e do cartão.',
  'next-month': 'O livre não muda. A data é do mês que vem.',
  'before-balance':
    'O livre não muda. A data é anterior ao saldo inicial da conta, que já contém este valor.',
  between: 'O livre não muda: o dinheiro continua à mão.',
  'savings-back':
    'O que volta da poupança volta a faltar no seu plano. Só fica livre o que passar do que ele pede neste mês.',
} as const;

function After({ free, effect }: { free: Free; effect: ReturnType<typeof freeAfter> }) {
  if (effect.kind === 'outside') {
    return <p className="text-muted-foreground mt-5">{OUTSIDE[effect.reason]}</p>;
  }

  if (effect.deltaCents === 0) {
    return (
      <p className="text-muted-foreground mt-5">
        O livre não muda: o seu plano já separava este dinheiro para guardar.
      </p>
    );
  }

  const short = effect.freeCents < 0;
  const month = formatMonthLong(free.period.to.slice(0, 7)).split(' ')[0];
  return (
    <div className="mt-6">
      <p
        aria-live="polite"
        className="font-title text-[1.55rem] leading-tight tracking-tight md:text-[2.1rem]"
      >
        {short ? (free.freeCents < 0 ? 'Vão faltar ' : 'Passam a faltar ') : 'Ficam '}
        <mark className={short ? 'marker-under' : 'marker'}>
          <Money plain cents={Math.abs(effect.freeCents)} className="proportional" />
        </mark>
        {short ? ` para ${month} fechar.` : ' livres até o fim do mês.'}
      </p>
      <p className="text-muted-foreground mt-2">
        Antes disto, <Money plain cents={free.freeCents} />.
        {effect.laterCents > 0 && (
          <>
            {' '}
            Os outros <Money plain cents={effect.laterCents} /> entram nas próximas faturas.
          </>
        )}
      </p>
    </div>
  );
}

/** O que muda no livre se a resposta for "sim": só a diferença para o previsto. */
function PlannedEffect({
  planned,
  cents,
  income,
}: {
  planned: number | null;
  cents: number;
  income: boolean;
}) {
  if (income) return <>Se for, passa a contar no livre.</>;
  // Sem estimativa, ele não estava separado.
  const difference = cents - (planned ?? 0);
  if (difference === 0) return <>Se for, o livre não muda: já estava separado.</>;
  return (
    <>
      Se for, o livre {difference > 0 ? 'diminui' : 'aumenta'}{' '}
      <Money plain cents={Math.abs(difference)} className="proportional" />
      {planned !== null && ', a diferença para o que estava separado'}.
    </>
  );
}
