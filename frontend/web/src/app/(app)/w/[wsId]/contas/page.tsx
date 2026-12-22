'use client';

/**
 * UC-030 a UC-037 — as contas e o quanto há em cada uma.
 *
 * Duas decisões de tela que vêm direto das regras:
 *
 *   O botão "Apagar" só aparece habilitado quando a API já disse que a conta
 *   nunca teve lançamento (`canDelete`). Quem tem histórico vê "Arquivar" —
 *   assim a pessoa não descobre a regra levando um 409.
 *
 *   O saldo projetado só aparece quando é diferente do efetivado. Mostrar dois
 *   números iguais lado a lado faria o usuário procurar uma diferença que não
 *   existe.
 */

import { useState } from 'react';
import type { Account } from '@fina/contracts';
import { today } from '@fina/utils';
import { useWorkspace } from '@/providers/workspace-provider';
import { ApiError } from '@/lib/api-client';
import { ACCOUNT_TYPE_LABEL, formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Line } from '@/components/ui/margin-row';
import { SkeletonRows } from '@/components/ui/skeleton';
import { Stat } from '@/components/ui/stat';
import { LoadError } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { Sheet } from '@/components/ui/sheet';
import {
  useAccounts,
  useArchiveAccount,
  useBalanceHistory,
  useDeleteAccount,
  useReconcileAccount,
} from '@/features/accounts/api';
import { AccountSheet } from '@/features/accounts/components/account-sheet';
import { BalanceChart } from '@/features/accounts/components/balance-chart';
import { Money } from '@/components/ui/money';

export default function AccountsPage() {
  const ws = useWorkspace();
  const [includeArchived, setIncludeArchived] = useState(false);
  const query = useAccounts(ws.workspaceId, includeArchived);
  const { data, isPending } = query;

  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Account | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [reconciling, setReconciling] = useState<Account | null>(null);
  const [charting, setCharting] = useState<Account | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);

  const archive = useArchiveAccount(ws.workspaceId);
  const remove = useDeleteAccount(ws.workspaceId);

  const report = (err: unknown) =>
    setError(err instanceof ApiError ? err.message : 'Algo deu errado.');

  const accounts = data?.accounts ?? [];

  return (
    <div className="mx-auto max-w-[44rem] space-y-10">
      <PageHeader
        title="Contas"
        description="Onde o seu dinheiro está."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setSheetOpen(true);
            }}
            disabled={!ws.canEdit}
            title={ws.canEdit ? undefined : 'Somente leitura neste espaço'}
          >
            Nova conta
          </Button>
        }
      />

      {error && <Alert tone="error">{error}</Alert>}
      <LoadError queries={[query]} what="as contas" />

      {data && accounts.length > 0 && (
        <Stat
          label="Patrimônio"
          size="lg"
          value={<Money cents={data.totals.netWorthCents} currency={ws.currency} />}
          hint={
            <>
              A soma das contas, com o cartão como dívida.
              {data.totals.projectedNetWorthCents !== data.totals.netWorthCents && (
                <>
                  {' '}
                  Com o que está pendente,{' '}
                  <Money cents={data.totals.projectedNetWorthCents} currency={ws.currency} />.
                </>
              )}
            </>
          }
        />
      )}

      {isPending && <SkeletonRows rows={5} />}

      {data && accounts.length === 0 && (
        <EmptyState
          title="Nenhuma conta ainda"
          description="Cadastre onde o seu dinheiro fica: conta corrente, poupança, carteira. É a partir daí que os lançamentos passam a fazer sentido."
          action={
            ws.canEdit && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setSheetOpen(true);
                }}
              >
                Criar a primeira conta
              </Button>
            )
          }
        />
      )}

      <ul className="space-y-7">
        {accounts.map((account) => (
          <li key={account.id} className={cn(account.archivedAt && 'text-muted-foreground')}>
            <Line
              className="py-0"
              name={
                <span className="text-[1.2rem]">
                  {account.name} {account.archivedAt && <Badge>arquivada</Badge>}
                </span>
              }
              note={
                <>
                  {ACCOUNT_TYPE_LABEL[account.type]}
                  {!account.includeInTotal && ', fora do patrimônio'}. Começou com{' '}
                  <Money cents={account.initialBalanceCents} currency={account.currency} /> em{' '}
                  {formatDate(account.initialBalanceDate)}.
                </>
              }
              value={
                <span className="block text-right">
                  <Money
                    cents={account.balanceCents}
                    currency={account.currency}
                    className="text-[1.2rem] font-bold"
                  />
                  {account.projectedBalanceCents !== account.balanceCents && (
                    <span className="text-muted-foreground block text-sm">
                      <Money cents={account.projectedBalanceCents} currency={account.currency} />{' '}
                      com o pendente
                    </span>
                  )}
                </span>
              }
            />

            <div className="text-foreground flex flex-wrap gap-x-5 text-sm">
              <button type="button" className="lk" onClick={() => setCharting(account)}>
                Evolução
              </button>

              {ws.canEdit && (
                <>
                  <button
                    type="button"
                    className="lk"
                    onClick={() => {
                      setEditing(account);
                      setSheetOpen(true);
                    }}
                  >
                    Editar
                  </button>

                  {account.type !== 'CREDIT_CARD' && !account.archivedAt && (
                    <button type="button" className="lk" onClick={() => setReconciling(account)}>
                      Acertar saldo
                    </button>
                  )}

                  <button
                    type="button"
                    className="lk"
                    onClick={async () => {
                      try {
                        await archive.mutateAsync({
                          id: account.id,
                          archived: !account.archivedAt,
                        });
                      } catch (err) {
                        report(err);
                      }
                    }}
                  >
                    {account.archivedAt ? 'Desarquivar' : 'Arquivar'}
                  </button>

                  {account.canDelete && (
                    <button
                      type="button"
                      className="lk text-danger"
                      onClick={() => setDeleting(account)}
                    >
                      Apagar
                    </button>
                  )}
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      {data && (
        <label className="text-muted-foreground flex min-h-[44px] w-fit cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => setIncludeArchived(e.target.checked)}
          />
          Mostrar contas arquivadas
        </label>
      )}

      {sheetOpen && (
        <AccountSheet
          wsId={ws.workspaceId}
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          account={editing}
          accounts={accounts}
          // A `key` remonta o formulário ao trocar de conta: sem ela o estado
          // dos campos da conta anterior ficaria na tela.
          key={editing?.id ?? 'nova'}
        />
      )}

      {charting && (
        <BalanceChartSheet
          wsId={ws.workspaceId}
          account={charting}
          onClose={() => setCharting(null)}
        />
      )}

      {reconciling && (
        <ReconcileDialog
          wsId={ws.workspaceId}
          account={reconciling}
          onClose={() => setReconciling(null)}
          onError={report}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Apagar conta"
        message={
          <p>
            A conta <strong>{deleting?.name}</strong> nunca teve lançamento e pode ser apagada. Isso
            não pode ser desfeito.
          </p>
        }
        confirmLabel="Apagar"
        pending={remove.isPending}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync(deleting.id);
            setDeleting(null);
          } catch (err) {
            report(err);
            setDeleting(null);
          }
        }}
      />
    </div>
  );
}

function BalanceChartSheet({
  wsId,
  account,
  onClose,
}: {
  wsId: string;
  account: Account;
  onClose: () => void;
}) {
  const history = useBalanceHistory(wsId, account.id);

  return (
    <Sheet open onClose={onClose} title="Evolução do saldo" description={account.name}>
      {history.isPending && <p className="text-muted-foreground">Carregando…</p>}
      <LoadError queries={[history]} what="a evolução do saldo" />
      {history.data && <BalanceChart history={history.data} />}
      <p className="text-muted-foreground mt-4 text-sm">
        Últimos 90 dias, contando só o que já foi efetivado.
      </p>
    </Sheet>
  );
}

/** UC-037. */
function ReconcileDialog({
  wsId,
  account,
  onClose,
  onError,
}: {
  wsId: string;
  account: Account;
  onClose: () => void;
  onError: (err: unknown) => void;
}) {
  const reconcile = useReconcileAccount(wsId);
  const [targetCents, setTargetCents] = useState<number | null>(account.balanceCents);
  const [date, setDate] = useState(today());
  const [result, setResult] = useState<{ created: boolean; differenceCents: number } | null>(null);

  return (
    <Dialog
      open
      onClose={onClose}
      title="Acertar o saldo com o banco"
      footer={
        result ? (
          <Button onClick={onClose}>Fechar</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              disabled={reconcile.isPending || targetCents === null}
              onClick={async () => {
                try {
                  const response = await reconcile.mutateAsync({
                    id: account.id,
                    input: { targetBalanceCents: targetCents ?? 0, date },
                  });
                  setResult(response);
                } catch (err) {
                  onError(err);
                  onClose();
                }
              }}
            >
              Acertar
            </Button>
          </>
        )
      }
    >
      {result ? (
        result.created ? (
          <Alert tone="success">
            Criei um lançamento de ajuste de <Money cents={Math.abs(result.differenceCents)} /> para
            fechar a diferença.
          </Alert>
        ) : (
          <Alert tone="info">O saldo já batia. Nenhum lançamento foi criado.</Alert>
        )
      ) : (
        <>
          <p className="text-muted-foreground">
            Informe o saldo que o banco mostra. O Fina cria <strong>um</strong> lançamento de ajuste
            com exatamente a diferença, e nenhum, se já estiver certo.
          </p>

          <MoneyInput
            label="Saldo que o banco mostra"
            valueCents={targetCents}
            onValueChange={setTargetCents}
          />

          <Input
            label="Nesta data"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />

          <p className="text-muted-foreground text-sm">
            Saldo no Fina hoje: <Money cents={account.balanceCents} currency={account.currency} />
          </p>
        </>
      )}
    </Dialog>
  );
}
