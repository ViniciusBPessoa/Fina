'use client';

/**
 * UC-118 a UC-122 — os relatórios.
 *
 * O botão de exportar é um `<a href>`, não um `fetch`: o browser precisa
 * receber o `Content-Disposition` do servidor para baixar o arquivo. Um fetch
 * traria o CSV para a memória do JavaScript sem nunca virar arquivo no disco.
 *
 * O link carrega os MESMOS parâmetros que a tela está mostrando (UC-122):
 * exportar tem que devolver o que se está vendo, não o relatório padrão.
 */

import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { ArrowLeft, Download } from 'lucide-react';
import { useWorkspace } from '@/providers/workspace-provider';
import {
  exportUrl,
  useByCategory,
  useByNature,
  useNetWorth,
  useSavingsRate,
} from '@/features/reports/api';
import { CategoryBars } from '@/features/reports/category-bars';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import {
  NATURE_LABEL,
  addMonthsToKey,
  currentMonth,
  formatCents,
  formatMonthLong,
  formatMonthShort,
} from '@/lib/format';
import { cn } from '@/lib/utils';

const ABAS = ['categoria', 'natureza', 'patrimonio', 'poupanca'] as const;
const MESES_SERIE = 12;

export default function ReportsPage() {
  const ws = useWorkspace();
  const [{ aba, mes, dentro }, setState] = useQueryStates(
    {
      aba: parseAsStringLiteral(ABAS).withDefault('categoria'),
      mes: parseAsString.withDefault(currentMonth()),
      /** A categoria aberta no drill-down (UC-118). */
      dentro: parseAsString,
    },
    { history: 'replace' },
  );

  const byCategory = useByCategory(ws.workspaceId, mes, dentro ?? undefined);
  const byNature = useByNature(ws.workspaceId, mes);
  const netWorth = useNetWorth(ws.workspaceId, MESES_SERIE);
  const savings = useSavingsRate(ws.workspaceId, MESES_SERIE);

  const exportHref = () => {
    const base: Record<string, string> = { report: 'transactions', month: mes };
    if (aba === 'categoria')
      return exportUrl(ws.workspaceId, { report: 'by-category', month: mes });
    if (aba === 'natureza') return exportUrl(ws.workspaceId, { report: 'by-nature', month: mes });
    if (aba === 'patrimonio')
      return exportUrl(ws.workspaceId, { report: 'net-worth', months: String(MESES_SERIE) });
    if (aba === 'poupanca')
      return exportUrl(ws.workspaceId, { report: 'savings-rate', months: String(MESES_SERIE) });
    return exportUrl(ws.workspaceId, base);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Relatórios</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Para onde o dinheiro foi, e como isso mudou ao longo do tempo.
          </p>
        </div>

        {/* Um link, não um botão com `fetch`: é o servidor que manda o
            `Content-Disposition`, e é ele que faz o browser baixar o arquivo
            em vez de trazer o CSV para a memória do JavaScript. */}
        <a
          href={exportHref()}
          download
          className="border-border bg-card hover:bg-accent inline-flex h-9 items-center rounded-md border px-4 text-sm"
        >
          <Download className="mr-2 size-4" aria-hidden />
          Exportar CSV
        </a>
      </header>

      <nav className="border-border flex gap-1 border-b" aria-label="Relatórios">
        {(
          [
            ['categoria', 'Por categoria'],
            ['natureza', 'Fixo e escolha'],
            ['patrimonio', 'Patrimônio'],
            ['poupanca', 'Quanto guardei'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => void setState({ aba: id, dentro: null })}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm',
              aba === id
                ? 'border-primary text-foreground font-medium'
                : 'text-muted-foreground border-transparent',
            )}
          >
            {label}
          </button>
        ))}
      </nav>

      {(aba === 'categoria' || aba === 'natureza') && (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void setState({ mes: addMonthsToKey(mes, -1) })}
          >
            Mês anterior
          </Button>
          <span className="min-w-40 text-center font-medium">{formatMonthLong(mes)}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void setState({ mes: addMonthsToKey(mes, 1) })}
          >
            Mês seguinte
          </Button>
        </div>
      )}

      {aba === 'categoria' && byCategory.data && (
        <Card>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <CardTitle>{dentro ? 'Dentro da categoria' : 'Despesas por categoria'}</CardTitle>
              <CardDescription className="mt-1">
                {formatCents(byCategory.data.totalCents)} no período.
              </CardDescription>
            </div>
            {dentro && (
              <Button size="sm" variant="ghost" onClick={() => void setState({ dentro: null })}>
                <ArrowLeft className="mr-2 size-4" aria-hidden />
                Voltar
              </Button>
            )}
          </div>

          <div className="mt-4">
            <CategoryBars
              slices={byCategory.data.slices}
              totalCents={byCategory.data.totalCents}
              limit={20}
              onDrillDown={dentro ? undefined : (id) => void setState({ dentro: id })}
            />
          </div>

          {byCategory.data.topTransactions.length > 0 && (
            <div className="border-border mt-6 border-t pt-4">
              <h3 className="text-sm font-medium">Maiores despesas do período</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {byCategory.data.topTransactions.map((t) => (
                  <li key={t.id} className="flex items-baseline justify-between gap-3">
                    <span className="truncate">
                      <span className="text-muted-foreground mr-2">{t.date}</span>
                      {t.description}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatCents(t.amountCents)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      {aba === 'natureza' && byNature.data && (
        <Card>
          <CardTitle>Fixo, variável e eventual</CardTitle>
          <CardDescription className="mt-1">
            {formatCents(byNature.data.totalCents)} no período.
          </CardDescription>

          <dl className="mt-4 space-y-2 text-sm">
            {byNature.data.byNature.map((n) => (
              <div key={n.nature ?? 'sem'} className="flex items-baseline justify-between">
                <dt>{n.nature ? NATURE_LABEL[n.nature] : 'Sem classificação'}</dt>
                <dd className="tabular-nums">
                  {formatCents(n.amountCents)}
                  <span className="text-muted-foreground ml-2">{n.percent}%</span>
                </dd>
              </div>
            ))}
          </dl>

          <div className="border-border mt-4 border-t pt-4 text-sm">
            <div className="flex items-baseline justify-between">
              <span>Essencial</span>
              <span className="tabular-nums">
                {formatCents(byNature.data.essential.amountCents)}
                <span className="text-muted-foreground ml-2">
                  {byNature.data.essential.percent}%
                </span>
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-muted-foreground">Não essencial</span>
              <span className="tabular-nums">
                {formatCents(byNature.data.nonEssential.amountCents)}
                <span className="text-muted-foreground ml-2">
                  {byNature.data.nonEssential.percent}%
                </span>
              </span>
            </div>
          </div>
        </Card>
      )}

      {aba === 'patrimonio' && netWorth.data && (
        <Card className="p-0">
          <div className="p-6 pb-0">
            <CardTitle>Patrimônio mês a mês</CardTitle>
            <CardDescription className="mt-1">
              {netWorth.data.changeCents >= 0 ? 'Cresceu ' : 'Caiu '}
              {formatCents(Math.abs(netWorth.data.changeCents))} no período.
            </CardDescription>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[24rem] text-sm">
              <thead className="border-border text-muted-foreground border-b text-left">
                <tr>
                  <th className="px-6 py-3 font-medium">Mês</th>
                  <th className="px-6 py-3 text-right font-medium">Patrimônio</th>
                </tr>
              </thead>
              <tbody>
                {netWorth.data.points.map((p) => (
                  <tr key={p.month} className="border-border border-b last:border-0">
                    <td className="px-6 py-2.5">{formatMonthShort(p.month)}</td>
                    <td
                      className={cn(
                        'px-6 py-2.5 text-right tabular-nums',
                        p.netWorthCents < 0 && 'text-expense',
                      )}
                    >
                      {formatCents(p.netWorthCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {aba === 'poupanca' && savings.data && (
        <Card className="p-0">
          <div className="p-6 pb-0">
            <CardTitle>Quanto você guardou</CardTitle>
            <CardDescription className="mt-1">
              {savings.data.averagePercent === null
                ? 'Sem renda registrada no período.'
                : `Média de ${savings.data.averagePercent}% do que entrou.`}
            </CardDescription>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead className="border-border text-muted-foreground border-b text-left">
                <tr>
                  <th className="px-6 py-3 font-medium">Mês</th>
                  <th className="px-6 py-3 text-right font-medium">Entrou</th>
                  <th className="px-6 py-3 text-right font-medium">Saiu</th>
                  <th className="px-6 py-3 text-right font-medium">Guardou</th>
                  <th className="px-6 py-3 text-right font-medium">Taxa</th>
                </tr>
              </thead>
              <tbody>
                {savings.data.points.map((p) => (
                  <tr key={p.month} className="border-border border-b last:border-0">
                    <td className="px-6 py-2.5">{formatMonthShort(p.month)}</td>
                    <td className="text-income px-6 py-2.5 text-right tabular-nums">
                      {formatCents(p.incomeCents)}
                    </td>
                    <td className="text-expense px-6 py-2.5 text-right tabular-nums">
                      {formatCents(p.expenseCents)}
                    </td>
                    <td
                      className={cn(
                        'px-6 py-2.5 text-right tabular-nums',
                        p.savedCents < 0 && 'text-expense',
                      )}
                    >
                      {formatCents(p.savedCents)}
                    </td>
                    <td
                      className={cn(
                        'px-6 py-2.5 text-right font-medium tabular-nums',
                        p.percent !== null && p.percent < 0 && 'text-expense',
                      )}
                    >
                      {/* Mês sem renda mostra travessão, não 0%: são coisas
                          diferentes, e 0% acusaria a pessoa de não ter
                          guardado num mês em que não havia o que guardar. */}
                      {p.percent === null ? '—' : `${p.percent}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
