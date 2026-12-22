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
 *
 * REDESENHO: "olhando o conjunto" era o que a tela dizia e não era o que ela
 * fazia. Cada categoria era um cartão de 117px, quase todo vazio, e as doze do
 * catálogo padrão davam 1.400px de rolagem — comparar o limite de Alimentação
 * com o de Transporte exigia rolar de um até o outro. Agora são linhas de uma
 * lista só, todas na mesma tela, com o campo de limite na mesma coluna: a
 * comparação que a tela existe para permitir passou a caber num olhar.
 *
 * As categorias sem limite ficam recolhidas atrás de um botão. Elas são a
 * maioria (dez das doze, num mês típico) e ocupavam a maior parte da tela para
 * dizer "R$ 0,00 gastos".
 */

import { useEffect, useMemo, useState } from 'react';
import { parseAsString, useQueryStates } from 'nuqs';
import { Copy, Plus, Wallet } from 'lucide-react';
import { useWorkspace } from '@/providers/workspace-provider';
import { useCategoryTree } from '@/features/categories/api';
import { useBudgets, useCopyBudgets, useSaveBudgets } from '@/features/budgets/api';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError } from '@/components/ui/load-error';
import { MoneyInput } from '@/components/ui/money-input';
import { MonthNav } from '@/components/ui/month-nav';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { Stat } from '@/components/ui/stat';
import { addMonthsToKey, currentMonth, plural } from '@/lib/format';

import { Money } from '@/components/ui/money';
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
  const [showAll, setShowAll] = useState(false);

  // O rascunho é recarregado a cada troca de mês: manter o anterior levaria os
  // limites de março para abril sem ninguém pedir.
  useEffect(() => {
    if (!budgets.data) return;
    const next: Record<string, number | null> = {};
    for (const b of budgets.data.budgets) next[b.categoryId] = b.limitCents;
    setDraft(next);
    setMessage(null);
    setShowAll(false);
  }, [budgets.data]);

  const porCategoria = new Map(budgets.data?.budgets.map((b) => [b.categoryId, b]));
  const porCategoriaIds = new Set(porCategoria.keys());
  const raizes = useMemo(() => (tree.data?.expense ?? []).filter((c) => !c.isSystem), [tree.data]);

  /**
   * Subcategorias que JÁ têm limite (etapa 12).
   *
   * A tela só desenhava as categorias raiz, mas a API aceita limite em
   * qualquer uma — e o Início, o "repetir o mês passado" e os alertas também.
   * Um limite em "Supermercado" entrava no total planejado do topo e não
   * aparecia em linha nenhuma: a soma do cartão de cima não batia com a lista,
   * e o limite não podia ser editado nem removido daqui. Agora ele aparece,
   * com o nome da mãe para dar contexto, e é salvo junto.
   */
  const filhasComLimite = raizes.flatMap((raiz) =>
    raiz.children
      .filter((filha) => (draft[filha.id] ?? 0) > 0 || porCategoriaIds.has(filha.id))
      .map((filha) => ({ ...filha, parentName: raiz.name })),
  );

  const totalLimite = Object.values(draft).reduce<number>((acc, v) => acc + (v ?? 0), 0);
  const totalGasto = budgets.data?.totals.spentCents ?? 0;
  const totalPercent = totalLimite > 0 ? Math.round((totalGasto * 100) / totalLimite) : 0;

  // Aberto: o que tem limite. Recolhido: o resto.
  //
  // O corte é por LIMITE e não por gasto, porque a API só sabe do gasto das
  // categorias orçadas — `listBudgets` percorre a tabela `Budget`, então uma
  // categoria sem limite simplesmente não vem na resposta, com gasto ou sem.
  const comLimite = [...raizes.filter((c) => (draft[c.id] ?? 0) > 0), ...filhasComLimite];
  const restantes = raizes.filter((c) => (draft[c.id] ?? 0) <= 0);
  const visiveis: Array<(typeof raizes)[number] | (typeof filhasComLimite)[number]> = showAll
    ? [...raizes, ...filhasComLimite]
    : comLimite;

  async function salvar() {
    setMessage(null);
    const entries = [...raizes, ...filhasComLimite].map((c) => ({
      categoryId: c.id,
      limitCents: draft[c.id] ?? 0,
    }));

    await save.mutateAsync({ month: mes, budgets: entries });
    setMessage('Limites salvos.');
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Orçamentos"
        description="Quanto você quer gastar em cada categoria neste mês."
        actions={
          ws.canEdit && (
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
              <Copy aria-hidden />
              Repetir o mês passado
            </Button>
          )
        }
      />

      <MonthNav month={mes} onChange={(m) => void setState({ mes: m })} />

      {message && <Alert tone="success">{message}</Alert>}
      <LoadError queries={[budgets, tree]} what="os orçamentos" />

      {budgets.data && (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-6">
            <Stat
              label="Gasto nas categorias com limite"
              value={<Money cents={totalGasto} />}
              tone="auto"
              negative={totalLimite > 0 && totalGasto > totalLimite}
              hint={
                totalLimite > 0 ? (
                  <>
                    de <Money cents={totalLimite} /> planejados
                  </>
                ) : (
                  'Nenhum limite definido ainda'
                )
              }
            />
            {totalLimite > 0 && (
              <Stat
                label="Do planejado"
                value={`${totalPercent}%`}
                tone="auto"
                negative={totalPercent > 100}
              />
            )}
          </div>
          {totalLimite > 0 && (
            <Progress percent={totalPercent} tone="budget" className="mt-4" label="Total do mês" />
          )}
        </Card>
      )}

      {tree.data && raizes.length === 0 && (
        <Card>
          <EmptyState
            icon={Wallet}
            title="Nenhuma categoria de despesa"
            description="Cadastre categorias para poder definir limites de gasto."
          />
        </Card>
      )}

      {/* Editar só com os limites deste mês na mão. O salvar manda TODAS as
          categorias, e as sem valor perdem o limite: com a busca falhada ou a
          caminho, ele apagaria o que ainda não foi lido. */}
      {budgets.data && visiveis.length > 0 && (
        <Card flush>
          <ul className="divide-border divide-y">
            {visiveis.map((categoria) => {
              const atual = porCategoria.get(categoria.id);
              const gasto = atual?.spentCents ?? 0;
              const limite = draft[categoria.id] ?? 0;
              const percent = limite > 0 ? Math.round((gasto * 100) / limite) : 0;
              const estourou = limite > 0 && gasto > limite;

              return (
                <li key={categoria.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      {'parentName' in categoria && (
                        <span className="text-muted-foreground font-medium">
                          {categoria.parentName} ›
                        </span>
                      )}
                      {categoria.name}
                      {limite > 0 && (
                        <Badge
                          tone={percent >= 100 ? 'expense' : percent >= 80 ? 'warning' : 'income'}
                        >
                          {percent}%
                        </Badge>
                      )}
                    </p>
                    {/* Sem limite, a tela NÃO diz "R$ 0,00 gastos".
                        Ela dizia, e era mentira: Lazer aparecia zerado num mês
                        com R$ 99,90 gastos nele, porque a API só reporta o
                        gasto de quem tem orçamento. Afirmar zero é pior do que
                        não afirmar nada — a pessoa conclui que não gastou. */}
                    <p className="text-muted-foreground mt-0.5 text-sm tabular-nums">
                      {limite > 0 ? (
                        <>
                          <Money cents={gasto} /> gastos · {estourou ? 'passou' : 'faltam'}{' '}
                          <Money cents={Math.abs(limite - gasto)} />
                        </>
                      ) : (
                        'Sem limite neste mês'
                      )}
                    </p>
                    {limite > 0 && (
                      <Progress
                        percent={percent}
                        tone="budget"
                        className="mt-2"
                        label={`Orçamento de ${categoria.name}`}
                      />
                    )}
                  </div>

                  <div className="w-40 shrink-0">
                    <MoneyInput
                      label="Limite"
                      valueCents={draft[categoria.id] ?? null}
                      onValueChange={(cents) =>
                        setDraft((current) => ({ ...current, [categoria.id]: cents }))
                      }
                      disabled={!ws.canEdit}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {budgets.data && !showAll && restantes.length > 0 && (
        <Button variant="outline" onClick={() => setShowAll(true)}>
          <Plus aria-hidden />
          Definir limite em outra categoria ({restantes.length})
        </Button>
      )}

      {ws.canEdit && budgets.data && raizes.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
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
