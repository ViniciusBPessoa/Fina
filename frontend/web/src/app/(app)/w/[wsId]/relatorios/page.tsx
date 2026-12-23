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
 *
 * ETAPA 11 — "O QUE MUDOU" VIROU A PRIMEIRA ABA, E O PADRÃO.
 *
 * Mudança deliberada de comportamento. As quatro abas anteriores respondem
 * "quanto gastei em X", e essa é uma pergunta cuja resposta a pessoa já sabe
 * de cabeça, com erro de uns 20%. A pergunta que leva alguém a abrir um
 * aplicativo de finanças é "por que este mês foi pior?", e nenhuma das abas
 * respondia: ordenadas por VALOR, o aluguel lidera todo mês e não informa
 * nada, porque ele é igual todo mês.
 *
 * As outras quatro continuam a um clique de distância.
 */

import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useWorkspace } from '@/providers/workspace-provider';
import {
  exportUrl,
  useByCategory,
  useByNature,
  useNetWorth,
  useSavingsRate,
  useVariation,
} from '@/features/reports/api';
import { CategoryBars } from '@/features/reports/category-bars';
import { VariationList } from '@/features/reports/variation-list';
import { buttonClass } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Segmented } from '@/components/ui/segmented';
import { SkeletonRows } from '@/components/ui/skeleton';
import { Card, CardDescription } from '@/components/ui/card';
import { Line } from '@/components/ui/margin-row';
import { MonthNav } from '@/components/ui/month-nav';
import { LoadError, failedToLoad } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import {
  NATURE_LABEL,
  currentMonth,
  formatDate,
  signedPercent,
  formatMonthLong,
  formatMonthShort,
} from '@/lib/format';
import { Money } from '@/components/ui/money';
import { TextAction } from '@/components/ui/text-action';
import { SectionTitle } from '@/components/ui/section-title';
import { Page } from '@/components/ui/page';
import { InState } from '@/components/ui/state';

const ABAS = ['mudou', 'categoria', 'natureza', 'patrimonio', 'poupanca'] as const;
const BASES = ['previous', 'average3'] as const;
const MESES_SERIE = 12;

export default function ReportsPage() {
  const ws = useWorkspace();
  const [{ aba, base, mes, dentro }, setState] = useQueryStates(
    {
      aba: parseAsStringLiteral(ABAS).withDefault('mudou'),
      /** Contra o que o mês é comparado na aba "O que mudou". */
      base: parseAsStringLiteral(BASES).withDefault('previous'),
      mes: parseAsString.withDefault(currentMonth()),
      /** A categoria aberta no drill-down (UC-118). */
      dentro: parseAsString,
    },
    { history: 'replace' },
  );

  const variation = useVariation(ws.workspaceId, mes, base);
  const byCategory = useByCategory(ws.workspaceId, mes, dentro ?? undefined);
  const byNature = useByNature(ws.workspaceId, mes);
  const netWorth = useNetWorth(ws.workspaceId, MESES_SERIE);
  const savings = useSavingsRate(ws.workspaceId, MESES_SERIE);

  const aberta = {
    mudou: variation,
    categoria: byCategory,
    natureza: byNature,
    patrimonio: netWorth,
    poupanca: savings,
  }[aba];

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
    <Page className="space-y-8">
      <PageHeader
        title="Relatórios"
        description="Para onde o dinheiro foi, e como isso mudou ao longo do tempo."
        actions={
          /* Um link, não um botão com `fetch`: é o servidor que manda o
             `Content-Disposition`, e é ele que faz o browser baixar o arquivo
             em vez de trazer o CSV para a memória do JavaScript.

             Some na aba "O que mudou" porque o `exportQuerySchema` não tem
             esse relatório. Um botão que baixasse o relatório POR CATEGORIA
             dizendo "Exportar CSV" numa tela de variação entregaria um
             arquivo diferente do que está na tela — e ninguém conferiria. */
          aba !== 'mudou' && (
            <a href={exportHref()} download className={buttonClass({ variant: 'outline' })}>
              Exportar CSV
            </a>
          )
        }
      />

      <Segmented
        label="Relatório"
        value={aba}
        onChange={(id) => void setState({ aba: id, dentro: null })}
        options={[
          { value: 'mudou', label: 'O que mudou' },
          { value: 'categoria', label: 'Por categoria' },
          { value: 'natureza', label: 'Fixo e escolha' },
          { value: 'patrimonio', label: 'Patrimônio' },
          { value: 'poupanca', label: 'Quanto guardei' },
        ]}
      />

      {(aba === 'mudou' || aba === 'categoria' || aba === 'natureza') && (
        <MonthNav month={mes} onChange={(m) => void setState({ mes: m })} />
      )}

      <LoadError queries={[aberta]} what="este relatório" />

      {aba === 'mudou' && !failedToLoad(variation) && (
        <Card className="space-y-7">
          <div className="space-y-3">
            <div>
              <SectionTitle>O que mudou</SectionTitle>
              <CardDescription className="mt-1">
                {variation.data
                  ? base === 'previous'
                    ? `Despesas de ${formatMonthShort(mes)} comparadas com ${formatMonthShort(variation.data.baselineLabel)}.`
                    : 'Despesas comparadas com a média dos três meses anteriores.'
                  : 'Carregando a comparação…'}
              </CardDescription>
            </div>

            <Segmented
              label="Comparar com"
              value={base}
              onChange={(value) => void setState({ base: value })}
              options={[
                { value: 'previous', label: 'Mês anterior' },
                {
                  value: 'average3',
                  label: 'Média de 3 meses',
                  title: 'Melhor quando o mês anterior foi ele mesmo atípico',
                },
              ]}
            />
          </div>

          {variation.isPending && !variation.data ? (
            <SkeletonRows rows={5} />
          ) : !variation.data || variation.data.categories.length === 0 ? (
            /* Lista vazia aqui é boa notícia, e precisa ser dita como tal:
               "nada mudou" é diferente de "não há dados". */
            <EmptyState
              title="Nada mudou de forma relevante"
              description={
                <>
                  As suas despesas de {formatMonthShort(mes)} ficaram próximas da base, sem variação
                  acima de <Money cents={500} currency={ws.currency} /> em nenhuma categoria.
                </>
              }
            />
          ) : (
            <>
              <p className="type-lead">
                No total,{' '}
                <Money
                  plain
                  cents={Math.abs(variation.data.deltaCents)}
                  className="proportional font-[650]"
                />{' '}
                a {variation.data.deltaCents > 0 ? 'mais' : 'menos'}
                {variation.data.percent !== null && ` (${signedPercent(variation.data.percent)})`}:
                era{' '}
                <Money plain cents={variation.data.baselineTotalCents} className="proportional" />,
                foi{' '}
                <Money plain cents={variation.data.currentTotalCents} className="proportional" />.
              </p>

              <VariationList categories={variation.data.categories} currency={ws.currency} />
            </>
          )}
        </Card>
      )}

      {aba === 'categoria' && byCategory.data && (
        <Card>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <SectionTitle>
                {dentro ? 'Dentro da categoria' : 'Despesas por categoria'}
              </SectionTitle>
              <CardDescription className="mt-1">
                <Money cents={byCategory.data.totalCents} /> no período.
              </CardDescription>
            </div>
            {dentro && (
              <TextAction onClick={() => void setState({ dentro: null })}>
                Voltar para todas
              </TextAction>
            )}
          </div>

          <div className="mt-6">
            <CategoryBars
              slices={byCategory.data.slices}
              totalCents={byCategory.data.totalCents}
              limit={20}
              onDrillDown={dentro ? undefined : (id) => void setState({ dentro: id })}
            />
          </div>

          {byCategory.data.topTransactions.length > 0 && (
            <div className="mt-12">
              <SectionTitle>As maiores despesas do período</SectionTitle>
              <ul className="mt-3">
                {byCategory.data.topTransactions.map((t) => (
                  <li key={t.id}>
                    <Line
                      name={<InState state="confirmed">{t.description}</InState>}
                      note={formatDate(t.date)}
                      value={<Money cents={t.amountCents} className="font-bold" />}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      {aba === 'natureza' && byNature.data && (
        <Card>
          <SectionTitle>Fixo, variável e eventual</SectionTitle>
          <CardDescription className="mt-1">
            <Money cents={byNature.data.totalCents} /> no período.
          </CardDescription>

          <div className="mt-4">
            {byNature.data.byNature.map((n) => (
              <Line
                key={n.nature ?? 'sem'}
                name={n.nature ? NATURE_LABEL[n.nature] : 'Sem classificação'}
                note={`${n.percent}%`}
                value={<Money cents={n.amountCents} />}
              />
            ))}
          </div>

          <div className="border-foreground mt-4 border-t-2 pt-3">
            <Line
              name="Essencial"
              note={`${byNature.data.essential.percent}%`}
              value={<Money cents={byNature.data.essential.amountCents} />}
            />
            <Line
              name="Não essencial"
              note={`${byNature.data.nonEssential.percent}%`}
              value={<Money cents={byNature.data.nonEssential.amountCents} />}
            />
          </div>
        </Card>
      )}

      {aba === 'patrimonio' && netWorth.data && (
        <Card>
          <div>
            <SectionTitle>Patrimônio mês a mês</SectionTitle>
            <CardDescription className="mt-1">
              {netWorth.data.changeCents >= 0 ? 'Cresceu ' : 'Caiu '}
              <Money cents={Math.abs(netWorth.data.changeCents)} /> no período.
            </CardDescription>
          </div>

          <ul className="mt-4">
            {netWorth.data.points.map((p) => (
              <li key={p.month}>
                <Line name={formatMonthLong(p.month)} value={<Money cents={p.netWorthCents} />} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {aba === 'poupanca' && savings.data && (
        <Card>
          <div>
            <SectionTitle>Quanto você guardou</SectionTitle>
            <CardDescription className="mt-1">
              {savings.data.averagePercent === null
                ? 'Sem renda registrada no período.'
                : `Média de ${savings.data.averagePercent}% do que entrou.`}
            </CardDescription>
          </div>

          <ul className="mt-4">
            {savings.data.points.map((p) => (
              <li key={p.month}>
                <Line
                  className="py-2.5"
                  name={formatMonthLong(p.month)}
                  note={
                    <>
                      <Money plain cents={p.incomeCents} signed="INCOME" /> e{' '}
                      <Money plain cents={p.expenseCents} signed="EXPENSE" />
                    </>
                  }
                  value={
                    <span className="block text-right">
                      <Money cents={p.savedCents} className="font-bold" />
                      {/* Mês sem renda não é 0%: isso acusaria a pessoa de não ter
                          guardado num mês em que não havia o que guardar. */}
                      <span className="text-muted-foreground block text-sm">
                        {p.percent === null ? 'sem renda no mês' : `${p.percent}% do que entrou`}
                      </span>
                    </span>
                  }
                />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Page>
  );
}
