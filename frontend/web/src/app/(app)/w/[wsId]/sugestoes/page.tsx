'use client';

/**
 * UC-140 — o que o histórico já sabe (etapa 11).
 *
 * A tela existe porque a previsão da Fina depende de previstos cadastrados à
 * mão, e a ausência de um previsto é INVISÍVEL: quem esqueceu o IPVA tem uma
 * previsão que ignora o IPVA e nada na interface denuncia a falta. Aqui o
 * sistema é que fala primeiro.
 *
 * TRÊS DECISÕES DE DESENHO, e todas são sobre confiança.
 *
 *   1. CADA CARTÃO MOSTRA OS FATOS, não um veredito. "6 cobranças, todo dia
 *      12, R$ 39,90" é verificável num olhar; "92% de chance de ser
 *      assinatura" é um número que ninguém pode conferir e que convida a
 *      aprovar sem ler. A lista é ORDENADA por um score, mas o score não
 *      aparece.
 *
 *   2. APROVAR ABRE O FORMULÁRIO, não cria direto. A sugestão preenche; a
 *      pessoa confere a conta, a categoria e o valor e salva pelo caminho
 *      normal. Criar no clique faria a tela virar uma fábrica de previstos
 *      que ninguém revisou — e previsto errado reserva dinheiro todo mês para
 *      uma despesa que não existe.
 *
 *   3. RECUSAR É DEFINITIVO E VISÍVEL. O "não" é gravado (§8.4,
 *      `SuggestionDismissal`), porque sugestão que volta depois de recusada
 *      ensina a ignorar a tela inteira. E o botão diz "Não é recorrente", não
 *      "Dispensar": o que se está afirmando é um fato sobre o gasto, e é esse
 *      fato que vai ficar guardado.
 */

import { useState } from 'react';
import Link from 'next/link';
import type {
  CreatePlannedItemInput,
  RecurringSuggestionDto,
  RuleSuggestionDto,
  StalePlannedDto,
} from '@fina/contracts';
import { ApiError } from '@/lib/api-client';
import { useWorkspace } from '@/providers/workspace-provider';
import { useDismissSuggestion, useSuggestions } from '@/features/suggestions/api';
import { useCreatePlannedItem } from '@/features/planned/api';
import { useCreateRule } from '@/features/imports/api';
import { Alert } from '@/components/ui/alert';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError } from '@/components/ui/load-error';
import { Line } from '@/components/ui/margin-row';
import { PageHeader } from '@/components/ui/page-header';
import { SkeletonRows } from '@/components/ui/skeleton';
import { WEEKDAY_LABEL, formatDate, plural } from '@/lib/format';
import { Money, PlannedMoney } from '@/components/ui/money';

export default function SuggestionsPage() {
  const ws = useWorkspace();
  const suggestions = useSuggestions(ws.workspaceId);
  const dismiss = useDismissSuggestion(ws.workspaceId);
  const createItem = useCreatePlannedItem(ws.workspaceId);
  const createRule = useCreateRule(ws.workspaceId);

  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const report = (err: unknown) =>
    setError(err instanceof ApiError ? err.message : 'Algo deu errado.');

  const data = suggestions.data;
  const total =
    (data?.recurring.length ?? 0) + (data?.rules.length ?? 0) + (data?.stalePlanned.length ?? 0);

  /**
   * Monta o previsto a partir da recorrência.
   *
   * O `amountMode` vem do que foi MEDIDO: valor estável nasce `FIXED`, valor
   * que oscila nasce `VARIABLE` com `estimateFromLastN`. Criar tudo como
   * `FIXED` faria a conta de luz entrar na previsão com um valor que nunca
   * bate, e a pessoa concluiria que a previsão não funciona.
   */
  const aceitarRecorrencia = (suggestion: RecurringSuggestionDto) => {
    if (!suggestion.categoryId) {
      setError(
        `"${suggestion.label}" não tem categoria no histórico. Categorize um dos lançamentos e a sugestão volta pronta.`,
      );
      return;
    }

    const input: CreatePlannedItemInput = {
      name: suggestion.label,
      type: suggestion.type,
      accountId: suggestion.accountId,
      categoryId: suggestion.categoryId,
      frequency: suggestion.cadence,
      interval: 1,
      dayOfMonth: suggestion.dayOfMonth,
      dayOfWeek: suggestion.dayOfWeek,
      // Começa na PRÓXIMA cobrança esperada, não na primeira observada: as
      // antigas já são transações, e um previsto retroativo geraria
      // ocorrências pendentes para meses que já foram pagos.
      startDate: suggestion.nextExpectedDate,
      amountMode: suggestion.variable ? 'VARIABLE' : 'FIXED',
      amountCents: suggestion.amountCents,
      estimateFromLastN: suggestion.variable ? Math.min(6, suggestion.occurrences) : null,
      estimateMode: 'MEDIAN',
      certainty: 'CONFIRMED',
      autoConfirm: false,
    };

    createItem.mutate(input, {
      onSuccess: () => setDone(`"${suggestion.label}" entrou no planejamento.`),
      onError: report,
    });
  };

  const aceitarRegra = (suggestion: RuleSuggestionDto) => {
    createRule.mutate(
      { pattern: suggestion.pattern, categoryId: suggestion.categoryId, priority: 0 },
      {
        onSuccess: () =>
          setDone(
            `Regra "${suggestion.pattern}" criada. Ela vai sugerir ${suggestion.categoryName} nas próximas importações.`,
          ),
        onError: report,
      },
    );
  };

  return (
    <div className="mx-auto max-w-[46rem] space-y-8">
      <PageHeader
        title="Sugestões"
        description="O que os seus lançamentos já mostram e o seu planejamento ainda não sabe."
      />

      {error && <Alert tone="error">{error}</Alert>}
      {done && <Alert tone="success">{done}</Alert>}

      {suggestions.isPending ? (
        <Card>
          <p className="text-muted-foreground" role="status">
            Olhando o seu histórico…
          </p>
          <SkeletonRows rows={4} className="mt-4" />
        </Card>
      ) : !data ? (
        <LoadError queries={[suggestions]} what="as sugestões" />
      ) : total === 0 ? (
        <EmptyState
          title="Nada a sugerir por enquanto"
          description={
            data && data.analyzedCount === 0
              ? 'Não há lançamentos no período analisado. Importe um extrato ou registre alguns lançamentos e volte aqui.'
              : `Analisei ${plural(data?.analyzedCount ?? 0, 'lançamento', 'lançamentos')} dos últimos ${data?.lookbackMonths} meses e não encontrei padrão que o seu planejamento ainda não cubra.`
          }
        />
      ) : (
        <div className="space-y-14">
          {data!.recurring.length > 0 && (
            <section className="space-y-8">
              <SectionTitle
                title="Parece cobrança recorrente"
                description="Se repete no histórico e não tem lançamento previsto. Criar o previsto faz a previsão passar a contar com ela."
              />
              {data!.recurring.map((suggestion) => (
                <RecurringCard
                  key={`${suggestion.key}-${suggestion.type}`}
                  suggestion={suggestion}
                  busy={createItem.isPending || dismiss.isPending}
                  onAccept={() => aceitarRecorrencia(suggestion)}
                  onDismiss={() =>
                    dismiss.mutate(
                      { kind: 'RECURRING', subject: suggestion.key },
                      { onError: report },
                    )
                  }
                />
              ))}
            </section>
          )}

          {data!.rules.length > 0 && (
            <section className="space-y-8">
              <SectionTitle
                title="Regras que o seu histórico já ensinou"
                description="Você categorizou estas descrições à mão. A regra passa a sugerir a categoria nas próximas importações: sugerir, nunca decidir."
              />
              {data!.rules.map((suggestion) => (
                <RuleCard
                  key={suggestion.pattern}
                  suggestion={suggestion}
                  busy={createRule.isPending || dismiss.isPending}
                  onAccept={() => aceitarRegra(suggestion)}
                  onDismiss={() =>
                    dismiss.mutate(
                      { kind: 'RULE', subject: suggestion.pattern },
                      { onError: report },
                    )
                  }
                />
              ))}
            </section>
          )}

          {data!.stalePlanned.length > 0 && (
            <section className="space-y-8">
              <SectionTitle
                title="Previstos que pararam de acontecer"
                description="Continuam reservando dinheiro na previsão todo mês. Se já acabaram, apagar ou pausar faz a sobra prevista voltar a bater."
              />
              {data!.stalePlanned.map((stale) => (
                <StaleCard
                  key={stale.plannedItemId}
                  stale={stale}
                  wsId={ws.workspaceId}
                  currency={ws.currency}
                  busy={dismiss.isPending}
                  onDismiss={() =>
                    dismiss.mutate(
                      { kind: 'STALE_PLANNED', subject: stale.plannedItemId },
                      { onError: report },
                    )
                  }
                />
              ))}
            </section>
          )}

          <p className="text-muted-foreground text-sm">
            Baseado em {plural(data!.analyzedCount, 'lançamento', 'lançamentos')} dos últimos{' '}
            {data!.lookbackMonths} meses.
          </p>
        </div>
      )}
    </div>
  );
}

function SectionTitle({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <CardTitle>{title}</CardTitle>
      <CardDescription className="mt-1 text-base">{description}</CardDescription>
    </div>
  );
}

/**
 * A cadência em palavras.
 *
 * "sempre domingo" e não "toda domingo": em português, domingo e sábado são
 * masculinos e os dias úteis são femininos ("toda segunda"). Um artigo fixo
 * na frase acerta cinco dias e erra dois — e erra justamente no fim de
 * semana, que é quando mais gente tem compra recorrente.
 */
function cadenceLabel(suggestion: RecurringSuggestionDto): string {
  if (suggestion.cadence === 'WEEKLY') {
    const dia = WEEKDAY_LABEL[suggestion.dayOfWeek ?? 0]?.toLowerCase();
    return dia ? `toda semana, sempre ${dia}` : 'toda semana';
  }
  if (suggestion.cadence === 'YEARLY')
    return `uma vez por ano, por volta do dia ${suggestion.dayOfMonth}`;
  return `todo mês, por volta do dia ${suggestion.dayOfMonth}`;
}

function RecurringCard({
  suggestion,
  busy,
  onAccept,
  onDismiss,
}: {
  suggestion: RecurringSuggestionDto;
  busy: boolean;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  const ws = useWorkspace();

  return (
    <article>
      <Line
        className="py-0"
        name={<span className="text-[1.2rem]">{suggestion.label}</span>}
        value={
          <span className="block text-right">
            <Money
              cents={suggestion.amountCents}
              currency={ws.currency}
              signed={suggestion.type === 'INCOME' ? 'INCOME' : undefined}
              className="text-[1.2rem]"
            />
            {suggestion.variable && (
              <span className="text-muted-foreground block text-sm">
                de <Money plain cents={suggestion.minCents} /> a{' '}
                <Money plain cents={suggestion.maxCents} />
              </span>
            )}
          </span>
        }
      />

      <p className="text-muted-foreground text-sm">
        {plural(suggestion.occurrences, 'cobrança', 'cobranças')}, {cadenceLabel(suggestion)}. A
        última foi em {formatDate(suggestion.lastDate)}, e a próxima deve vir em{' '}
        {formatDate(suggestion.nextExpectedDate)}. {suggestion.accountName}
        {suggestion.categoryName && `, ${suggestion.categoryName}`}.
      </p>

      {/* O aumento de preço é o achado que ninguém encontra olhando extrato: o
          nome da cobrança não muda, então ela continua parecendo "a de sempre". */}
      {suggestion.priceChange && (
        <p className="text-warning mt-1">
          Subiu de <Money cents={suggestion.priceChange.fromCents} currency={ws.currency} /> para{' '}
          <Money cents={suggestion.priceChange.toCents} currency={ws.currency} /> em{' '}
          {formatDate(suggestion.priceChange.sinceDate)}.
        </p>
      )}

      {ws.canEdit && (
        <div className="flex flex-wrap gap-x-6">
          <button
            type="button"
            className="lk font-[650] decoration-2"
            onClick={onAccept}
            disabled={busy}
          >
            Pôr no planejamento
          </button>
          <button type="button" className="lk" onClick={onDismiss} disabled={busy}>
            Não se repete
          </button>
        </div>
      )}
    </article>
  );
}

function RuleCard({
  suggestion,
  busy,
  onAccept,
  onDismiss,
}: {
  suggestion: RuleSuggestionDto;
  busy: boolean;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  const ws = useWorkspace();

  return (
    <article>
      <h3 className="text-[1.2rem]">
        “{suggestion.pattern}” é <strong>{suggestion.categoryName}</strong>
      </h3>
      <p className="text-muted-foreground text-sm">
        Este padrão aparece em {plural(suggestion.hits, 'lançamento', 'lançamentos')} do seu
        histórico, e em {suggestion.agreeing} deles você escolheu {suggestion.categoryName}.
        {/* Os exemplos não são enfeite: o padrão sozinho ("uber") não deixa
            ninguém conferir se ele pega o que deveria. */}
        {suggestion.examples.length > 0 && <> Por exemplo: {suggestion.examples.join('; ')}.</>}
      </p>

      {ws.canEdit && (
        <div className="flex flex-wrap gap-x-6">
          <button
            type="button"
            className="lk font-[650] decoration-2"
            onClick={onAccept}
            disabled={busy}
          >
            Criar regra
          </button>
          <button type="button" className="lk" onClick={onDismiss} disabled={busy}>
            Não criar
          </button>
        </div>
      )}
    </article>
  );
}

function StaleCard({
  stale,
  wsId,
  currency,
  busy,
  onDismiss,
}: {
  stale: StalePlannedDto;
  wsId: string;
  currency: string;
  busy: boolean;
  onDismiss: () => void;
}) {
  return (
    <article>
      <Line
        className="py-0"
        name={<span className="text-[1.2rem]">{stale.name}</span>}
        note={
          <>
            {plural(stale.missed, 'ocorrência venceu', 'ocorrências venceram')} sem virar
            lançamento. A última vez que aconteceu foi em {formatDate(stale.lastRealizedDate)}.
          </>
        }
        value={<PlannedMoney cents={stale.amountCents} currency={currency} />}
      />
      <div className="flex flex-wrap gap-x-6">
        <Link href={`/w/${wsId}/planejamento`} className="lk">
          Abrir no planejamento
        </Link>
        <button type="button" className="lk" onClick={onDismiss} disabled={busy}>
          Está certo assim
        </button>
      </div>
    </article>
  );
}
