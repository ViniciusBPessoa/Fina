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
import { useParams, useRouter } from 'next/navigation';
import type { ImportRowDto } from '@fina/contracts';
import { useWorkspace } from '@/providers/workspace-provider';
import { useCategories } from '@/features/categories/api';
import { useCommitImport, useImport, useUpdateImportRows } from '@/features/imports/api';
import { IMPORT_STATUS_LABEL, IMPORT_STATUS_TONE } from '@/features/imports/labels';
import { ApiError } from '@/lib/api-client';
import { Alert } from '@/components/ui/alert';
import { BackLink } from '@/components/ui/back-link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription } from '@/components/ui/card';
import { formatDayMonth, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

import { LoadError } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { Money } from '@/components/ui/money';
import { TextAction } from '@/components/ui/text-action';
import { SectionTitle } from '@/components/ui/section-title';
import { Page } from '@/components/ui/page';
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
  // Nada novo também se conclui: é o que faz o Fina lembrar que essas linhas são
  // os lançamentos que já existem.
  const onlyKnown = selectedCount === 0 && rows.some((row) => row.duplicateOf);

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
    <Page width="list" className="space-y-8">
      <div>
        <BackLink href={`/w/${ws.workspaceId}/importar`} label="Importar" />
        <PageHeader
          title={batch.data?.fileName ?? 'Importação'}
          description={
            batch.data && (
              <>
                Para a conta {batch.data.accountName}.{' '}
                {status && (
                  <Badge tone={IMPORT_STATUS_TONE[status]} className="text-base">
                    {IMPORT_STATUS_LABEL[status]}
                  </Badge>
                )}
              </>
            )
          }
        />
      </div>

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
          Esta importação já foi confirmada: os lançamentos estão no extrato.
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
                <SectionTitle>Confira antes de gravar</SectionTitle>
                <CardDescription className="mt-1">
                  {plural(batch.data.rowsTotal, 'lançamento lido', 'lançamentos lidos')}:{' '}
                  {batch.data.rowsDuplicated > 0
                    ? `${plural(batch.data.rowsDuplicated, 'já parece', 'já parecem')} estar no extrato`
                    : 'nenhum parece repetido'}
                  .
                </CardDescription>
              </div>

              <div className="flex items-center gap-4">
                <Button size="sm" variant="outline" onClick={() => setAll(true)}>
                  Marcar todos
                </Button>
                <Button size="sm" variant="outline" onClick={() => setAll(false)}>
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
              <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
                <Button
                  onClick={() => void confirm()}
                  disabled={
                    (selectedCount === 0 && !onlyKnown) || commit.isPending || saveRows.isPending
                  }
                >
                  {commit.isPending
                    ? 'Gravando…'
                    : onlyKnown
                      ? 'Concluir sem lançar nada'
                      : `Confirmar ${plural(selectedCount, 'lançamento', 'lançamentos')}`}
                </Button>
                {selectedCount > 0 && (
                  <span className="text-muted-foreground text-sm">
                    {selectedCount === 1
                      ? 'Só entra o que está marcado.'
                      : `Tudo de uma vez: ou grava os ${selectedCount}, ou nenhum.`}
                  </span>
                )}
              </div>
            )}
          </Card>

          {/* Lista, e não tabela: em 390px a tabela de cinco colunas rolava de
              lado, e a caixa de marcar ficava longe do valor que ela marca. */}
          <ul className="space-y-4">
            {rows.map((row) => {
              const value = valueOf(row);
              return (
                <li
                  key={row.id}
                  className="grid grid-cols-[44px_minmax(0,1fr)] md:grid-cols-[44px_minmax(0,1fr)_16rem] md:gap-x-8"
                >
                  <label className="grid size-target cursor-pointer place-items-start pt-1.5">
                    <input
                      type="checkbox"
                      checked={value.selected}
                      onChange={(e) => patch(row.id, { selected: e.target.checked })}
                      aria-label={`Importar ${row.description}`}
                    />
                  </label>
                  <div className="min-w-0">
                    <div
                      className={cn(
                        'flex items-baseline justify-between gap-5',
                        value.selected ? 'font-bold' : 'text-muted-foreground',
                      )}
                    >
                      <span className="min-w-0 break-words">{row.description}</span>
                      <Money
                        cents={row.amountCents}
                        signed={row.type}
                        className={cn('shrink-0', !value.selected && 'text-muted-foreground')}
                      />
                    </div>
                    <p className="text-muted-foreground text-sm">{formatDayMonth(row.date)}</p>
                    <RowFlags
                      row={row}
                      plannedAccepted={value.plannedItemId !== null}
                      onRefusePlanned={() => patch(row.id, { plannedItemId: null })}
                    />
                  </div>
                  <Select
                    value={value.categoryId ?? ''}
                    onChange={(e) => patch(row.id, { categoryId: e.target.value || null })}
                    aria-label={`Categoria de ${row.description}`}
                    className="col-start-2 md:col-start-3"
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
                  </Select>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Page>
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
    <div className="text-sm">
      {row.duplicateOf && (
        <p className="text-warning">
          {row.duplicate
            ? `Parece já lançado: ${row.duplicate.description}, ${formatDayMonth(row.duplicate.date)}.`
            : 'Parece já estar no extrato.'}{' '}
          Desmarquei para não contar duas vezes.
        </p>
      )}
      {row.wasDeletedBefore && <p>Você já apagou um lançamento igual a este.</p>}
      {row.suggestedPlannedItemId && plannedAccepted && (
        <p>
          Confirma o previsto “{row.suggestedPlannedItemName}”.{' '}
          <TextAction onClick={onRefusePlanned}>Não é</TextAction>
        </p>
      )}
    </div>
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
      <SectionTitle>Lendo o arquivo</SectionTitle>
      <CardDescription className="mt-1">
        Isto acontece no servidor: pode fechar a aba e voltar depois.
      </CardDescription>

      <div
        className="bg-muted mt-4 h-2.5 w-full overflow-hidden"
        role="progressbar"
        aria-label="Progresso da leitura do arquivo"
      >
        <div className="bg-primary h-full w-1/3 animate-pulse" />
      </div>
    </Card>
  );
}
