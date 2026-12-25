'use client';

/**
 * UC-046 a UC-055 e UC-058 — a tela onde o dinheiro é registrado.
 *
 * Três escolhas que vêm das regras, não do gosto:
 *
 *   Os filtros ficam na URL, então o recorte é compartilhável e sobrevive ao
 *   reload (UC-055).
 *
 *   Os totais mostrados são do RECORTE inteiro, não da página visível — e
 *   transferência não entra em nenhum dos dois lados, porque não é receita nem
 *   despesa (UC-048).
 *
 *   `N` abre o formulário de qualquer lugar da tela (§11). Quem lança dez
 *   coisas seguidas não deveria precisar procurar um botão dez vezes.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { parseAsString, useQueryStates } from 'nuqs';
import type { Transaction, TransactionStatus } from '@fina/contracts';
import { useWorkspace } from '@/providers/workspace-provider';
import { ApiError } from '@/lib/api-client';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError } from '@/components/ui/load-error';
import { Money } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { SkeletonRows } from '@/components/ui/skeleton';
import { useAccounts } from '@/features/accounts/api';
import { useCategories, useTags } from '@/features/categories/api';
import {
  useBulkTransactions,
  useDeleteTransaction,
  useDuplicateTransaction,
  useTransactions,
  useUpdateTransaction,
} from '@/features/transactions/api';
import { TransactionFilters } from '@/features/transactions/components/transaction-filters';
import { TransactionHistorySheet } from '@/features/transactions/components/transaction-history-sheet';
import { TransactionSheet } from '@/features/transactions/components/transaction-sheet';
import { TransactionTable } from '@/features/transactions/components/transaction-table';
import {
  PasteNotificationSheet,
  type TransactionDraft,
} from '@/features/transactions/components/paste-notification';
import { useTransactionFilters } from '@/features/transactions/hooks/use-transaction-filters';
import { TextAction } from '@/components/ui/text-action';

export default function TransactionsPage() {
  const ws = useWorkspace();
  const filters = useTransactionFilters();
  const [{ novo, tipo, colar }, setNovo] = useQueryStates(
    { novo: parseAsString, tipo: parseAsString, colar: parseAsString },
    { history: 'replace' },
  );

  const accounts = useAccounts(ws.workspaceId, true);
  const categories = useCategories(ws.workspaceId);
  const tags = useTags(ws.workspaceId);
  const list = useTransactions(ws.workspaceId, filters.query);

  const update = useUpdateTransaction(ws.workspaceId);
  const remove = useDeleteTransaction(ws.workspaceId);
  const duplicate = useDuplicateTransaction(ws.workspaceId);

  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [draft, setDraft] = useState<TransactionDraft | undefined>(undefined);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<Transaction | null>(null);
  const [historyFor, setHistoryFor] = useState<Transaction | null>(null);
  const [deleting, setDeleting] = useState<Transaction | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const report = (err: unknown) =>
    setError(err instanceof ApiError ? err.message : 'Algo deu errado.');

  const openNew = useCallback(
    (initial?: TransactionDraft) => {
      if (!ws.canEdit) return;
      setEditing(null);
      setDraft(initial);
      setSheetOpen(true);
    },
    [ws.canEdit],
  );

  /**
   * `?novo=1` abre o formulário.
   *
   * É como se chega aqui de fora, por exemplo de "Transferir entre contas". A
   * tecla `N` não passa por aqui: ela leva a Lançar, em toda tela, inclusive
   * nesta (`shortcuts-provider.tsx`).
   *
   * O parâmetro é removido logo em seguida: mantê-lo faria o formulário
   * reabrir ao fechar e ao recarregar, e colocaria um estado transitório numa
   * URL que as pessoas compartilham.
   */
  useEffect(() => {
    if (novo) {
      // `?tipo=TRANSFER` vem do atalho "Transferir" (etapa 12).
      const type = tipo === 'TRANSFER' || tipo === 'INCOME' ? tipo : undefined;
      void setNovo({ novo: null, tipo: null });
      openNew(type ? { type } : undefined);
    } else if (colar) {
      void setNovo({ colar: null });
      if (ws.canEdit) setPasteOpen(true);
    }
  }, [novo, tipo, colar, setNovo, openNew, ws.canEdit]);

  const transactions = useMemo(() => list.data?.data ?? [], [list.data]);

  // A seleção é por id e some quando o recorte muda: manter ids de linhas que
  // saíram da tela faria a ação em lote atingir o que ninguém está vendo.
  //
  // A dependência é o filtro SERIALIZADO, e não o objeto: se o hook devolvesse
  // uma referência nova a cada render, a seleção seria zerada continuamente e
  // nenhuma ação em lote conseguiria ser disparada.
  const recorte = JSON.stringify(filters.query);
  useEffect(() => setSelected(new Set()), [recorte]);

  async function toggleStatus(transaction: Transaction) {
    const status: TransactionStatus = transaction.status === 'CLEARED' ? 'PENDING' : 'CLEARED';
    try {
      await update.mutateAsync({ id: transaction.id, input: { status } });
    } catch (err) {
      report(err);
    }
  }

  const summary = list.data?.summary;
  const meta = list.data?.meta;
  const cardIds = useMemo(
    () =>
      new Set(
        (accounts.data?.accounts ?? [])
          .filter((account) => account.type === 'CREDIT_CARD')
          .map((account) => account.id),
      ),
    [accounts.data],
  );

  return (
    <div className="space-y-5 desk:space-y-7">
      <PageHeader
        title="Extrato"
        description={
          summary && summary.count > 0 ? (
            // Os totais do RECORTE inteiro, e não da página visível.
            <>
              {summary.count === 1 ? 'Um lançamento' : `${summary.count} lançamentos`}. Entraram{' '}
              <Money
                currency={ws.currency}
                cents={summary.incomeCents}
                signed="INCOME"
                className="font-semibold"
              />{' '}
              e saíram{' '}
              <Money
                currency={ws.currency}
                cents={summary.expenseCents}
                signed="EXPENSE"
                className="text-foreground font-semibold"
              />
              : {summary.netCents < 0 ? 'faltaram' : 'sobraram'}{' '}
              <Money
                currency={ws.currency}
                cents={Math.abs(summary.netCents)}
                className="text-foreground font-semibold"
              />
              .
              {summary.transferCents > 0 && (
                <>
                  {' '}
                  Fora disso, <Money currency={ws.currency} cents={summary.transferCents} /> mudaram
                  de conta.
                </>
              )}
            </>
          ) : (
            'Tudo o que entrou e saiu.'
          )
        }
        actions={
          <>
            {/* No celular, Lançar já está na barra de baixo. */}
            <Button onClick={() => openNew()} disabled={!ws.canEdit} className="max-desk:hidden">
              Novo lançamento
            </Button>
            <Button variant="outline" onClick={() => setPasteOpen(true)} disabled={!ws.canEdit}>
              Colar notificação
            </Button>
          </>
        }
      />

      {error && <Alert tone="error">{error}</Alert>}
      <LoadError queries={[list, accounts, categories, tags]} what="o extrato" />

      <div className="desk:grid desk:grid-cols-[19.5rem_minmax(0,1fr)] desk:items-start desk:gap-x-10">
        <aside
          aria-label="Filtros"
          className="desk:sticky desk:top-(--header) desk:-mx-1 desk:max-h-[calc(100dvh-var(--header))] desk:overflow-y-auto desk:px-1 desk:pb-6"
        >
          <TransactionFilters
            filters={filters}
            accounts={accounts.data?.accounts ?? []}
            categories={categories.data ?? []}
            tags={tags.data ?? []}
          />
        </aside>

        <div className="mt-5 min-w-0 space-y-6 desk:mt-0">
          {selected.size > 0 && (
            <BulkBar
              wsId={ws.workspaceId}
              ids={[...selected]}
              onDone={() => setSelected(new Set())}
              onError={report}
            />
          )}

          {list.isPending && (
            <div>
              <p className="sr-only" role="status">
                Carregando lançamentos…
              </p>
              <SkeletonRows rows={8} />
            </div>
          )}

          {list.data && transactions.length === 0 && (
            <EmptyState
              title={filters.activeCount > 0 ? 'Nada com esses filtros' : 'Nenhum lançamento ainda'}
              description={
                filters.activeCount > 0
                  ? 'Tente afrouxar o período ou limpar os filtros.'
                  : 'Registre a primeira receita ou despesa. É a partir daqui que o saldo passa a contar a sua história.'
              }
              action={
                filters.activeCount > 0 ? (
                  <Button variant="outline" onClick={filters.clear}>
                    Limpar filtros
                  </Button>
                ) : (
                  ws.canEdit && <Button onClick={() => openNew()}>Lançar</Button>
                )
              }
            />
          )}

          {transactions.length > 0 && (
            <TransactionTable
              transactions={transactions}
              canEdit={ws.canEdit}
              grouped={filters.state.sort.startsWith('date')}
              cut={{
                start: (meta?.page ?? 1) > 1,
                end: meta !== undefined && meta.page < meta.totalPages,
              }}
              cardIds={cardIds}
              selected={selected}
              onToggleSelect={(id) =>
                setSelected((current) => {
                  const next = new Set(current);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                })
              }
              onToggleAll={() =>
                setSelected((current) =>
                  current.size === transactions.length
                    ? new Set()
                    : new Set(transactions.map((t) => t.id)),
                )
              }
              onClearSelection={() => setSelected(new Set())}
              onToggleStatus={toggleStatus}
              onOpen={(transaction) => {
                if (!ws.canEdit) return;
                setEditing(transaction);
                setSheetOpen(true);
              }}
              onMenu={setMenuFor}
            />
          )}

          {filters.endsToday && list.data && (
            <div>
              <p className="text-muted-foreground">
                O extrato vai até hoje, sem as próximas parcelas do cartão.
              </p>
              <TextAction onClick={() => filters.setFilter({ futuros: '1' })}>
                Mostrar também o que é futuro
              </TextAction>
            </div>
          )}

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center gap-6">
              <Button
                variant="outline"
                size="sm"
                disabled={meta.page <= 1}
                onClick={() => filters.setFilter({ page: meta.page - 1 })}
              >
                Anterior
              </Button>
              <span className="text-muted-foreground">
                Página {meta.page} de {meta.totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={meta.page >= meta.totalPages}
                onClick={() => filters.setFilter({ page: meta.page + 1 })}
              >
                Próxima
              </Button>
            </div>
          )}
        </div>
      </div>

      {sheetOpen && (
        <TransactionSheet
          key={editing?.id ?? `novo-${draft?.description ?? ''}-${draft?.type ?? ''}`}
          wsId={ws.workspaceId}
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          transaction={editing}
          draft={editing ? undefined : draft}
          accounts={accounts.data?.accounts ?? []}
          categories={categories.data ?? []}
          tags={tags.data ?? []}
        />
      )}

      <PasteNotificationSheet
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        accounts={accounts.data?.accounts ?? []}
        onContinue={(next) => {
          setPasteOpen(false);
          openNew(next);
        }}
      />

      {menuFor && (
        <Dialog open onClose={() => setMenuFor(null)} title={menuFor.description}>
          <div className="text-foreground flex flex-col items-start">
            <TextAction
              onClick={() => {
                setHistoryFor(menuFor);
                setMenuFor(null);
              }}
            >
              Ver histórico
            </TextAction>

            {ws.canEdit && (
              <>
                <TextAction
                  onClick={() => {
                    void toggleStatus(menuFor);
                    setMenuFor(null);
                  }}
                >
                  {menuFor.status === 'CLEARED'
                    ? 'Marcar como pendente'
                    : 'Já caiu, marcar como efetivado'}
                </TextAction>

                <TextAction
                  onClick={async () => {
                    try {
                      const copia = await duplicate.mutateAsync(menuFor.id);
                      setMenuFor(null);
                      setEditing(copia);
                      setSheetOpen(true);
                    } catch (err) {
                      report(err);
                      setMenuFor(null);
                    }
                  }}
                >
                  Repetir com a data de hoje
                </TextAction>

                <TextAction
                  tone="danger"
                  onClick={() => {
                    setDeleting(menuFor);
                    setMenuFor(null);
                  }}
                >
                  Apagar
                </TextAction>
              </>
            )}
          </div>
        </Dialog>
      )}

      {historyFor && (
        <TransactionHistorySheet
          wsId={ws.workspaceId}
          transaction={historyFor}
          onClose={() => setHistoryFor(null)}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Apagar lançamento"
        message={
          <p>
            <strong>{deleting?.description}</strong> sai dos saldos e relatórios. O histórico fica
            guardado e dá para desfazer depois.
          </p>
        }
        confirmLabel="Apagar"
        pending={remove.isPending}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync(deleting.id);
          } catch (err) {
            report(err);
          }
          setDeleting(null);
        }}
      />
    </div>
  );
}

/** UC-054. Aparece só quando há seleção. */
function BulkBar({
  wsId,
  ids,
  onDone,
  onError,
}: {
  wsId: string;
  ids: string[];
  onDone: () => void;
  onError: (err: unknown) => void;
}) {
  const bulk = useBulkTransactions(wsId);
  const categories = useCategories(wsId);
  const tags = useTags(wsId);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function run(action: Parameters<typeof bulk.mutateAsync>[0]['action']) {
    try {
      await bulk.mutateAsync({ ids, action });
      onDone();
    } catch (err) {
      onError(err);
    }
  }

  return (
    <div className="border-foreground bg-background sticky top-(--header) z-10 flex flex-wrap items-end gap-x-5 gap-y-2 border-y-2 py-3">
      <span className="min-h-target content-center font-bold">
        {ids.length} selecionado{ids.length > 1 ? 's' : ''}
      </span>

      <Select
        aria-label="Mudar categoria"
        value=""
        className="w-48"
        onChange={(e) =>
          e.target.value && void run({ kind: 'setCategory', categoryId: e.target.value })
        }
      >
        <option value="">Mudar categoria…</option>
        {categories.data?.map((category) => (
          <option key={category.id} value={category.id}>
            {category.parentId ? '— ' : ''}
            {category.name}
          </option>
        ))}
      </Select>

      {tags.data && tags.data.length > 0 && (
        <Select
          aria-label="Aplicar etiqueta"
          value=""
          className="w-44"
          onChange={(e) => e.target.value && void run({ kind: 'addTag', tagId: e.target.value })}
        >
          <option value="">Aplicar etiqueta…</option>
          {tags.data.map((tag) => (
            <option key={tag.id} value={tag.id}>
              {tag.name}
            </option>
          ))}
        </Select>
      )}

      <Button
        variant="outline"
        size="sm"
        onClick={() => void run({ kind: 'setStatus', status: 'CLEARED' })}
      >
        Marcar como efetivado
      </Button>

      <Button
        variant="ghost"
        size="sm"
        className="text-danger"
        onClick={() => setConfirmDelete(true)}
      >
        Apagar
      </Button>

      <Button variant="ghost" size="sm" onClick={onDone}>
        Limpar seleção
      </Button>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Apagar em lote"
        message={
          <p>
            Apagar {ids.length} lançamento{ids.length > 1 ? 's' : ''}? Eles saem dos saldos e
            relatórios, e ficam no histórico.
          </p>
        }
        confirmLabel="Apagar"
        pending={bulk.isPending}
        onConfirm={async () => {
          await run({ kind: 'delete' });
          setConfirmDelete(false);
        }}
      />
    </div>
  );
}
