'use client';

/**
 * UC-108 a UC-115 — acompanhar e revisar.
 *
 * A tela tem dois estados bem diferentes e uma transição entre eles, e é essa
 * transição que a torna difícil: enquanto o worker lê o arquivo há só uma
 * barra, e quando ele termina aparece uma grade com centenas de linhas. A
 * troca acontece pelo SSE, sem recarregar (UC-108).
 *
 * A grade guarda as marcações em MEMÓRIA e grava tudo de uma vez ao confirmar.
 * Um `PATCH` por clique daria uma requisição a cada caixa marcada — e a pessoa
 * marca dezenas — e a tela ficaria presa à rede em vez de responder na hora.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, CalendarCheck, Copy } from 'lucide-react';
import type { ImportRowDto } from '@fina/contracts';
import { useWorkspace } from '@/providers/workspace-provider';
import { useCategories } from '@/features/categories/api';
import { useCommitImport, useImport, useUpdateImportRows } from '@/features/imports/api';
import { IMPORT_STATUS_LABEL, IMPORT_STATUS_TONE } from '@/features/imports/labels';
import { ApiError } from '@/lib/api-client';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { formatDayMonth, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

import { LoadError } from '@/components/ui/load-error';
import { Money } from '@/components/ui/money';
/** O que a pessoa mudou na grade e ainda não gravou. */
interface Draft {
  selected?: boolean;
  categoryId?: string | null;
  plannedItemId?: string | null;
}

export default function ImportReviewPage() {
  const ws = useWorkspace();
  const router = useRouter();
  const params = useParams<{ importId: string }>();
  const importId = params.importId;

  const batch = useImport(ws.workspaceId, importId);
  const categories = useCategories(ws.workspaceId);
  const saveRows = useUpdateImportRows(ws.workspaceId, importId);
  const commit = useCommitImport(ws.workspaceId);

  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [error, setError] = useState<string | null>(null);

  // A grade só nasce quando o batch chega em REVIEW; até lá não há o que
  // rascunhar, e um rascunho de um batch antigo não pode vazar para o novo.
  useEffect(() => {
    setDrafts({});
  }, [importId]);

  const rows = batch.data?.rows ?? [];
  const valueOf = (row: ImportRowDto): Required<Draft> => ({
    selected: drafts[row.id]?.selected ?? row.selected,
    categoryId:
      drafts[row.id]?.categoryId !== undefined
        ? (drafts[row.id]?.categoryId ?? null)
        : row.suggestedCategoryId,
    plannedItemId:
      drafts[row.id]?.plannedItemId !== undefined
        ? (drafts[row.id]?.plannedItemId ?? null)
        : row.suggestedPlannedItemId,
  });

  // Derivado direto, sem memo: é uma contagem sobre algumas centenas de itens
  // que muda a cada clique, e memoizá-la custaria mais do que recalculá-la.
  const selectedCount = rows.filter((row) => valueOf(row).selected).length;

  const patch = (id: string, change: Draft) =>
    setDrafts((current) => ({ ...current, [id]: { ...current[id], ...change } }));

  const setAll = (selected: boolean) => {
    const next: Record<string, Draft> = {};
    for (const row of rows) next[row.id] = { ...drafts[row.id], selected };
    setDrafts(next);
  };

  async function confirm() {
    setError(null);
    try {
      const changes = rows
        .map((row) => {
          const draft = drafts[row.id];
          if (!draft) return null;
          return { id: row.id, ...draft };
        })
        .filter((c): c is { id: string } & Draft => c !== null);

      if (changes.length > 0) await saveRows.mutateAsync({ rows: changes });

      const result = await commit.mutateAsync(importId);
      router.push(
        `/w/${ws.workspaceId}/transacoes?importados=${result.created}&casados=${result.confirmedOccurrences}`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível confirmar a importação.');
    }
  }

  const status = batch.data?.status;
  const working = status === 'QUEUED' || status === 'PARSING';

  return (
    <div className="space-y-6">
      <header>
        <Link
          href={`/w/${ws.workspaceId}/importar`}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Importações
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-[1.375rem] leading-8 font-semibold tracking-tight">
            {batch.data?.fileName ?? 'Importação'}
          </h1>
          {status && <Badge tone={IMPORT_STATUS_TONE[status]}>{IMPORT_STATUS_LABEL[status]}</Badge>}
        </div>
        {batch.data && (
          <p className="text-muted-foreground mt-1 text-sm">
            Para a conta {batch.data.accountName}.
          </p>
        )}
      </header>

      <LoadError queries={[batch, categories]} what="esta importação" />

      {working && <ProgressCard />}

      {status === 'FAILED' && (
        <Alert tone="error">
          <strong>Não consegui ler este arquivo.</strong>
          <br />
          {batch.data?.error}
          <br />
          Nenhum lançamento foi criado.
        </Alert>
      )}

      {status === 'COMMITTED' && (
        <Alert tone="success">
          Esta importação já foi confirmada — os lançamentos estão no extrato.
        </Alert>
      )}

      {batch.data && batch.data.warnings.length > 0 && (
        <Alert tone="info">
          <strong>
            {plural(batch.data.warnings.length, 'linha ignorada', 'linhas ignoradas')} pelo leitor
          </strong>
          <ul className="mt-1 list-inside list-disc">
            {batch.data.warnings.slice(0, 5).map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Alert>
      )}

      {status === 'REVIEW' && batch.data && (
        <>
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>Confira antes de gravar</CardTitle>
                <CardDescription className="mt-1">
                  {plural(batch.data.rowsTotal, 'lançamento lido', 'lançamentos lidos')} ·{' '}
                  {batch.data.rowsDuplicated > 0
                    ? `${batch.data.rowsDuplicated} já parecem estar no extrato`
                    : 'nenhum parece repetido'}
                  .
                </CardDescription>
              </div>

              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
                  Marcar todos
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAll(false)}>
                  Desmarcar todos
                </Button>
              </div>
            </div>

            {error && (
              <Alert tone="error" className="mt-4">
                {error}
              </Alert>
            )}

            {ws.canEdit && (
              <div className="mt-4 flex items-center gap-3">
                <Button
                  onClick={() => void confirm()}
                  disabled={selectedCount === 0 || commit.isPending || saveRows.isPending}
                >
                  {commit.isPending
                    ? 'Gravando…'
                    : `Confirmar ${plural(selectedCount, 'lançamento', 'lançamentos')}`}
                </Button>
                <span className="text-muted-foreground text-xs">
                  Tudo de uma vez: ou grava os {selectedCount}, ou nenhum.
                </span>
              </div>
            )}
          </Card>

          <Card className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[52rem] text-sm">
                <thead className="border-border text-muted-foreground border-b text-left">
                  <tr>
                    <th className="w-10 px-4 py-3" />
                    <th className="px-4 py-3 font-medium">Data</th>
                    <th className="px-4 py-3 font-medium">Descrição</th>
                    <th className="px-4 py-3 font-medium">Categoria</th>
                    <th className="px-4 py-3 text-right font-medium">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const value = valueOf(row);
                    return (
                      <tr
                        key={row.id}
                        className={cn(
                          'border-border border-b last:border-0',
                          !value.selected && 'opacity-50',
                        )}
                      >
                        <td className="px-4 py-2.5">
                          <input
                            type="checkbox"
                            checked={value.selected}
                            onChange={(e) => patch(row.id, { selected: e.target.checked })}
                            aria-label={`Importar ${row.description}`}
                            className="size-4"
                          />
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">
                          {formatDayMonth(row.date)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="block truncate">{row.description}</span>
                          <RowFlags
                            row={row}
                            plannedAccepted={value.plannedItemId !== null}
                            onRefusePlanned={() => patch(row.id, { plannedItemId: null })}
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <select
                            value={value.categoryId ?? ''}
                            onChange={(e) => patch(row.id, { categoryId: e.target.value || null })}
                            aria-label={`Categoria de ${row.description}`}
                            className="border-border bg-card w-full rounded-md border px-2 py-1 text-sm"
                          >
                            <option value="">Sem categoria</option>
                            {(categories.data ?? [])
                              .filter((c) => c.type === row.type)
                              .map((category) => (
                                <option key={category.id} value={category.id}>
                                  {category.parentId ? '— ' : ''}
                                  {category.name}
                                </option>
                              ))}
                          </select>
                        </td>
                        <td
                          className={cn(
                            'px-4 py-2.5 text-right whitespace-nowrap tabular-nums',
                            row.type === 'INCOME' ? 'text-income' : 'text-expense',
                          )}
                        >
                          {row.type === 'INCOME' ? '+ ' : '− '}
                          <Money cents={row.amountCents} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

/**
 * Os três avisos que uma linha pode carregar, e que são coisas diferentes:
 * duplicata (já está lá), apagada antes (estava lá e você tirou) e casamento
 * com um previsto (isto é a conta de luz que você esperava).
 */
function RowFlags({
  row,
  plannedAccepted,
  onRefusePlanned,
}: {
  row: ImportRowDto;
  plannedAccepted: boolean;
  onRefusePlanned: () => void;
}) {
  if (!row.duplicateOf && !row.wasDeletedBefore && !row.suggestedPlannedItemId) return null;

  return (
    <span className="mt-1 flex flex-wrap items-center gap-2 text-xs">
      {row.duplicateOf && (
        <span className="text-warning inline-flex items-center gap-1">
          <Copy className="size-3" aria-hidden />
          Parece já estar no extrato — desmarquei por via das dúvidas
        </span>
      )}
      {row.wasDeletedBefore && (
        <span className="text-muted-foreground inline-flex items-center gap-1">
          <AlertTriangle className="size-3" aria-hidden />
          Você já apagou um lançamento igual a este
        </span>
      )}
      {row.suggestedPlannedItemId && plannedAccepted && (
        <span className="text-income inline-flex items-center gap-1">
          <CalendarCheck className="size-3" aria-hidden />
          Confirma &ldquo;{row.suggestedPlannedItemName}&rdquo;
          <button type="button" onClick={onRefusePlanned} className="underline">
            não é
          </button>
        </span>
      )}
    </span>
  );
}

/**
 * A barra.
 *
 * Sem número de porcentagem enquanto o total é desconhecido: o worker só sabe
 * quantas linhas existem depois de ler o arquivo inteiro, e mostrar "0%"
 * durante esse tempo pareceria travado.
 */
function ProgressCard() {
  return (
    <Card>
      <CardTitle>Lendo o arquivo</CardTitle>
      <CardDescription className="mt-1">
        Isto acontece no servidor — pode fechar a aba e voltar depois.
      </CardDescription>

      <div
        className="bg-muted mt-4 h-2 w-full overflow-hidden rounded-full"
        role="progressbar"
        aria-label="Progresso da leitura do arquivo"
      >
        <div className="bg-primary h-full w-1/3 animate-pulse rounded-full" />
      </div>
    </Card>
  );
}
