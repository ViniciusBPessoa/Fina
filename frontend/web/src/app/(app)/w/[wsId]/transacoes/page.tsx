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
import { ClipboardPaste, Copy, History, Plus, Receipt, Trash2 } from 'lucide-react';
import type { Transaction, TransactionStatus } from '@fina/contracts';
import { useWorkspace } from '@/providers/workspace-provider';
import { ApiError } from '@/lib/api-client';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { SkeletonRows } from '@/components/ui/skeleton';
import { Stat } from '@/components/ui/stat';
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

import { Money } from '@/components/ui/money';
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
   * É como se chega aqui de fora: o atalho `N` de outra tela e o botão "Novo
   * lançamento" da barra lateral navegam para esta URL. Sem isto, os dois
   * traziam a pessoa para a lista e paravam — o atalho existia desde a etapa
   * 10 e nunca abriu o painel vindo de fora, porque só o `keydown` DESTA tela
   * chamava `openNew`.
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

  // Atalho `N`. Ignorado enquanto o foco está num campo — senão digitar "novo"
  // numa busca abriria o painel no meio da palavra.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'n' && event.key !== 'N') return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (target?.isContentEditable) return;

      event.preventDefault();
      openNew();
    }

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openNew]);

  const transactions = useMemo(() => list.data?.data ?? [], [list.data]);

  // A seleção é por id e some quando o recorte muda: manter ids de linhas que
  // saíram da tela faria a ação em lote atingir o que ninguém está vendo.
  //
  // A dependência é o filtro SERIALIZADO, e não o objeto: se o hook devolvesse
  // uma referência nova a cada render, a seleção seria zerada continuamente e
  // nenhuma ação em lote conseguiria ser disparada.
  const recorte = JSON.stringify(filters.query);
  useEffect(() => setSelected(new Set()), [recorte]);

  const summary = list.data?.summary;
  const meta = list.data?.meta;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Extrato"
        description={
          <>
            Tudo o que entrou e saiu.{' '}
            <span className="hidden md:inline">
              Aperte{' '}
              <kbd className="border-border bg-muted rounded border px-1 py-0.5 font-mono text-[0.6875rem]">
                N
              </kbd>{' '}
              para lançar.
            </span>
          </>
        }
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => setPasteOpen(true)}
              disabled={!ws.canEdit}
              className="hidden sm:inline-flex"
            >
              <ClipboardPaste aria-hidden />
              Colar notificação
            </Button>
            <Button onClick={() => openNew()} disabled={!ws.canEdit}>
              <Plus aria-hidden />
              Novo lançamento
            </Button>
          </>
        }
      />

      {error && <Alert tone="error">{error}</Alert>}
      <LoadError queries={[list, accounts, categories, tags]} what="o extrato" />

      <TransactionFilters
        filters={filters}
        accounts={accounts.data?.accounts ?? []}
        categories={categories.data ?? []}
        tags={tags.data ?? []}
      />

      {summary && (
        <Card flush>
          <div className="divide-border grid grid-cols-2 divide-y sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="p-4">
              <Stat
                label="Entradas"
                value={<Money cents={summary.incomeCents} currency={ws.currency} />}
                tone="income"
              />
            </div>
            <div className="p-4">
              <Stat
                label="Saídas"
                value={<Money cents={summary.expenseCents} currency={ws.currency} />}
                tone="expense"
              />
            </div>
            <div className="p-4">
              <Stat
                label="Saldo do período"
                value={<Money cents={summary.netCents} currency={ws.currency} />}
                tone={summary.netCents < 0 ? 'expense' : 'income'}
              />
            </div>
            <div className="p-4">
              <Stat
                label="Lançamentos"
                value={String(summary.count)}
                hint={
                  summary.transferCents > 0 ? (
                    <>
                      + <Money cents={summary.transferCents} currency={ws.currency} /> em
                      transferências
                    </>
                  ) : undefined
                }
              />
            </div>
          </div>
        </Card>
      )}

      {selected.size > 0 && (
        <BulkBar
          wsId={ws.workspaceId}
          ids={[...selected]}
          onDone={() => setSelected(new Set())}
          onError={report}
        />
      )}

      {list.isPending && (
        <Card>
          <p className="sr-only" role="status">
            Carregando lançamentos…
          </p>
          <SkeletonRows rows={8} />
        </Card>
      )}

      {list.data && transactions.length === 0 && (
        <Card>
          <EmptyState
            icon={Receipt}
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
                ws.canEdit && (
                  <Button onClick={() => openNew()}>
                    <Plus className="size-4" />
                    Lançar
                  </Button>
                )
              )
            }
          />
        </Card>
      )}

      {transactions.length > 0 && (
        <TransactionTable
          transactions={transactions}
          currency={ws.currency}
          canEdit={ws.canEdit}
          grouped={filters.state.sort.startsWith('date')}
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
          onToggleStatus={async (transaction) => {
            const status: TransactionStatus =
              transaction.status === 'CLEARED' ? 'PENDING' : 'CLEARED';
            try {
              await update.mutateAsync({ id: transaction.id, input: { status } });
            } catch (err) {
              report(err);
            }
          }}
          onOpen={(transaction) => {
            if (!ws.canEdit) return;
            setEditing(transaction);
            setSheetOpen(true);
          }}
          onMenu={setMenuFor}
        />
      )}

      {filters.endsToday && list.data && (
        <p className="text-muted-foreground text-center text-sm">
          O extrato vai até hoje.{' '}
          <button
            type="button"
            onClick={() => filters.setFilter({ futuros: '1' })}
            className="text-primary-ink font-semibold hover:underline"
          >
            Mostrar também os lançamentos futuros
          </button>
          , como as próximas parcelas do cartão.
        </p>
      )}

      {meta && meta.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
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
          <div className="flex flex-col gap-1">
            <Button
              variant="ghost"
              className="justify-start"
              onClick={() => {
                setHistoryFor(menuFor);
                setMenuFor(null);
              }}
            >
              <History className="size-4" />
              Ver histórico
            </Button>

            {ws.canEdit && (
              <>
                <Button
                  variant="ghost"
                  className="justify-start"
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
                  <Copy className="size-4" />
                  Repetir com a data de hoje
                </Button>

                <Button
                  variant="ghost"
                  className="text-expense justify-start"
                  onClick={() => {
                    setDeleting(menuFor);
                    setMenuFor(null);
                  }}
                >
                  <Trash2 className="size-4" />
                  Apagar
                </Button>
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
    <div className="border-border bg-accent/40 flex flex-wrap items-end gap-2 rounded-lg border p-3">
      <span className="text-sm font-medium">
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
        className="text-expense"
        onClick={() => setConfirmDelete(true)}
      >
        <Trash2 className="size-4" />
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
