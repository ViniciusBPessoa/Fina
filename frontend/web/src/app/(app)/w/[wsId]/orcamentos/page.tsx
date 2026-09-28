'use client';

/**
 * UC-096 a UC-099 — os limites por categoria.
 *
 * A tela é uma GRADE editável, não um formulário por categoria: quem define
 * orçamento ajusta vários de uma vez, olhando o conjunto. Por isso o botão de
 * salvar é um só, e a gravação vai em lote numa chamada (UC-096).
 *
 * Só categorias RAIZ aparecem. Um teto em "Alimentação" já cobre supermercado,
 * delivery e restaurantes (UC-098); oferecer as filhas também faria a pessoa
 * definir dois limites que se sobrepõem sem que a tela consiga dizer qual vale.
 */

import { useEffect, useState } from 'react';
import { parseAsString, useQueryStates } from 'nuqs';
import { ChevronLeft, ChevronRight, Copy, Wallet } from 'lucide-react';
import { useWorkspace } from '@/providers/workspace-provider';
import { useCategoryTree } from '@/features/categories/api';
import { useBudgets, useCopyBudgets, useSaveBudgets } from '@/features/budgets/api';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { MoneyInput } from '@/components/ui/money-input';
import { addMonthsToKey, currentMonth, formatCents, formatMonthLong, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

/** A cor da barra pelo quanto já foi gasto — os mesmos limiares do aviso. */
function toneFor(percent: number): { bar: string; badge: 'income' | 'warning' | 'expense' } {
  if (percent >= 100) return { bar: 'bg-expense', badge: 'expense' };
  if (percent >= 80) return { bar: 'bg-warning', badge: 'warning' };
  return { bar: 'bg-income', badge: 'income' };
}

export default function BudgetsPage() {
  const ws = useWorkspace();
  const [{ mes }, setState] = useQueryStates(
    { mes: parseAsString.withDefault(currentMonth()) },
    { history: 'replace' },
  );

  const budgets = useBudgets(ws.workspaceId, mes);
  const tree = useCategoryTree(ws.workspaceId);
  const save = useSaveBudgets(ws.workspaceId);
  const copy = useCopyBudgets(ws.workspaceId);

  const [draft, setDraft] = useState<Record<string, number | null>>({});
  const [message, setMessage] = useState<string | null>(null);

  // O rascunho é recarregado a cada troca de mês: manter o anterior levaria os
  // limites de março para abril sem ninguém pedir.
  useEffect(() => {
    if (!budgets.data) return;
    const next: Record<string, number | null> = {};
    for (const b of budgets.data.budgets) next[b.categoryId] = b.limitCents;
    setDraft(next);
    setMessage(null);
  }, [budgets.data]);

  const raizes = (tree.data?.expense ?? []).filter((c) => !c.isSystem);
  const porCategoria = new Map(budgets.data?.budgets.map((b) => [b.categoryId, b]));

  const totalLimite = Object.values(draft).reduce<number>((acc, v) => acc + (v ?? 0), 0);
  const totalGasto = budgets.data?.totals.spentCents ?? 0;

  async function salvar() {
    setMessage(null);
    const entries = raizes.map((c) => ({
      categoryId: c.id,
      limitCents: draft[c.id] ?? 0,
    }));

    await save.mutateAsync({ month: mes, budgets: entries });
    setMessage('Limites salvos.');
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Orçamentos</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Quanto você quer gastar em cada categoria neste mês.
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void setState({ mes: addMonthsToKey(mes, -1) })}
            aria-label="Mês anterior"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <span className="min-w-40 text-center font-medium">{formatMonthLong(mes)}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void setState({ mes: addMonthsToKey(mes, 1) })}
            aria-label="Mês seguinte"
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>

        {ws.canEdit && (
          <Button
            variant="outline"
            disabled={copy.isPending}
            onClick={async () => {
              const result = await copy.mutateAsync({ from: addMonthsToKey(mes, -1), to: mes });
              setMessage(
                result.copied === 0
                  ? 'Nada a copiar: o mês anterior não tinha limites novos.'
                  : `${plural(result.copied, 'limite copiado', 'limites copiados')}.`,
              );
            }}
          >
            <Copy className="mr-2 size-4" aria-hidden />
            Repetir o mês passado
          </Button>
        )}
      </div>

      {message && <Alert tone="success">{message}</Alert>}

      {budgets.data && (
        <Card className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <CardTitle>Total do mês</CardTitle>
            <CardDescription className="mt-1">
              {formatCents(totalGasto)} gastos de {formatCents(totalLimite)} planejados.
            </CardDescription>
          </div>
          <p
            className={cn(
              'text-2xl font-semibold tabular-nums',
              totalGasto > totalLimite && totalLimite > 0 && 'text-expense',
            )}
          >
            {totalLimite > 0 ? `${Math.round((totalGasto * 100) / totalLimite)}%` : '—'}
          </p>
        </Card>
      )}

      {tree.data && raizes.length === 0 && (
        <EmptyState
          icon={Wallet}
          title="Nenhuma categoria de despesa"
          description="Cadastre categorias para poder definir limites de gasto."
        />
      )}

      <div className="space-y-3">
        {raizes.map((categoria) => {
          const atual = porCategoria.get(categoria.id);
          const gasto = atual?.spentCents ?? 0;
          const limite = draft[categoria.id] ?? 0;
          const percent = limite > 0 ? Math.round((gasto * 100) / limite) : 0;
          const tone = toneFor(percent);

          return (
            <Card key={categoria.id} className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {categoria.name}
                    {limite > 0 && <Badge tone={tone.badge}>{percent}%</Badge>}
                  </p>
                  <p className="text-muted-foreground mt-1 text-sm tabular-nums">
                    {formatCents(gasto)} gastos
                    {limite > 0 && ` · faltam ${formatCents(Math.max(0, limite - gasto))}`}
                  </p>
                </div>

                <div className="w-44">
                  <MoneyInput
                    label="Limite"
                    valueCents={draft[categoria.id] ?? null}
                    onValueChange={(cents) =>
                      setDraft((current) => ({ ...current, [categoria.id]: cents }))
                    }
                    disabled={!ws.canEdit}
                  />
                </div>
              </div>

              {limite > 0 && (
                <div
                  className="bg-muted h-2 w-full overflow-hidden rounded-full"
                  role="progressbar"
                  aria-valuenow={percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Orçamento de ${categoria.name}`}
                >
                  <div
                    className={cn('h-full rounded-full', tone.bar)}
                    style={{ width: `${Math.min(100, percent)}%` }}
                  />
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {ws.canEdit && raizes.length > 0 && (
        <div className="flex items-center gap-3">
          <Button onClick={salvar} disabled={save.isPending}>
            {save.isPending ? 'Salvando…' : 'Salvar limites'}
          </Button>
          <p className="text-muted-foreground text-sm">
            Deixar em branco ou zerar remove o limite daquela categoria.
          </p>
        </div>
      )}
    </div>
  );
}
