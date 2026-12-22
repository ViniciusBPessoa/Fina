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

import { BackLink } from '@/components/ui/back-link';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarClock, Lightbulb, Tags, TriangleAlert, X } from 'lucide-react';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError } from '@/components/ui/load-error';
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
    <div className="space-y-6">
      <BackLink href={`/w/${ws.workspaceId}/planejamento`} label="Planejamento" />
      <PageHeader
        title="Sugestões"
        description="O que os seus lançamentos já mostram e o seu planejamento ainda não sabe."
      />

      {error && <Alert tone="error">{error}</Alert>}
      {done && <Alert tone="success">{done}</Alert>}

      {suggestions.isPending ? (
        <Card>
          <p className="text-muted-foreground text-sm" role="status">
            Olhando o seu histórico…
          </p>
          <SkeletonRows rows={4} className="mt-4" />
        </Card>
      ) : !data ? (
        <LoadError queries={[suggestions]} what="as sugestões" />
      ) : total === 0 ? (
        <EmptyState
          icon={Lightbulb}
          title="Nada a sugerir por enquanto"
          description={
            data && data.analyzedCount === 0
              ? 'Não há lançamentos no período analisado. Importe um extrato ou registre alguns lançamentos e volte aqui.'
              : `Analisei ${plural(data?.analyzedCount ?? 0, 'lançamento', 'lançamentos')} dos últimos ${data?.lookbackMonths} meses e não encontrei padrão que o seu planejamento ainda não cubra.`
          }
        />
      ) : (
        <div className="space-y-6">
          {data!.recurring.length > 0 && (
            <section className="space-y-3">
              <SectionTitle
                icon={CalendarClock}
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
            <section className="space-y-3">
              <SectionTitle
                icon={Tags}
                title="Regras que o seu histórico já ensinou"
                description="Você categorizou estas descrições à mão. A regra passa a sugerir a categoria nas próximas importações — sugerir, nunca decidir."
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
            <section className="space-y-3">
              <SectionTitle
                icon={TriangleAlert}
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

          <p className="text-muted-foreground text-xs">
            Baseado em {plural(data!.analyzedCount, 'lançamento', 'lançamentos')} dos últimos{' '}
            {data!.lookbackMonths} meses.
          </p>
        </div>
      )}
    </div>
  );
}

function SectionTitle({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
}) {
  return (
    <div>
      <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold">
        <Icon className="text-muted-foreground size-4" aria-hidden />
        {title}
      </h2>
      <p className="text-muted-foreground mt-0.5 text-sm">{description}</p>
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
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle className="truncate">{suggestion.label}</CardTitle>
          {/* Sem repetir a cadência duas vezes: saía "13 cobranças em mensal
              — todo mês, por volta do dia 12", que além de redundante não é
              português. `cadenceLabel` já diz o ritmo. */}
          <CardDescription className="mt-1">
            {plural(suggestion.occurrences, 'cobrança', 'cobranças')} — {cadenceLabel(suggestion)}.
          </CardDescription>
        </div>
        <div className="text-right">
          <p className="font-mono text-[0.9375rem] font-semibold tabular-nums">
            <Money cents={suggestion.amountCents} currency={ws.currency} />
          </p>
          {suggestion.variable && (
            <p className="text-muted-foreground text-xs">
              varia de <Money cents={suggestion.minCents} currency={ws.currency} /> a{' '}
              <Money cents={suggestion.maxCents} currency={ws.currency} />
            </p>
          )}
        </div>
      </div>

      {/* O aumento de preço é o achado que ninguém encontra olhando extrato: o
          nome da cobrança não muda, então ela continua parecendo "a de
          sempre". Fica em destaque porque é a informação mais acionável da
          tela — e porque a pessoa pode não saber que foi cobrada a mais. */}
      {suggestion.priceChange && (
        <Alert tone="warning">
          Subiu de <Money cents={suggestion.priceChange.fromCents} currency={ws.currency} /> para{' '}
          <Money cents={suggestion.priceChange.toCents} currency={ws.currency} /> em{' '}
          {formatDate(suggestion.priceChange.sinceDate)}.
        </Alert>
      )}

      <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <Badge tone={suggestion.type === 'INCOME' ? 'income' : 'expense'}>
          {suggestion.type === 'INCOME' ? 'Entrada' : 'Saída'}
        </Badge>
        <span>{suggestion.accountName}</span>
        {suggestion.categoryName && <span>· {suggestion.categoryName}</span>}
        <span>· última em {formatDate(suggestion.lastDate)}</span>
        <span>· próxima esperada em {formatDate(suggestion.nextExpectedDate)}</span>
      </div>

      {ws.canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={onAccept} disabled={busy}>
            Criar lançamento previsto
          </Button>
          <Button size="sm" variant="ghost" onClick={onDismiss} disabled={busy}>
            <X className="size-4" aria-hidden />
            Não é recorrente
          </Button>
        </div>
      )}
    </Card>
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
    <Card className="space-y-3">
      <div>
        <CardTitle>
          <span className="font-mono">{suggestion.pattern}</span> → {suggestion.categoryName}
        </CardTitle>
        {/* "Casa N lançamentos" saiu na tela lido como substantivo: "Casa 52
            lançamentos do seu histórico". O verbo no começo da frase precisa
            ser inequívoco. */}
        <CardDescription className="mt-1">
          Este padrão aparece em {plural(suggestion.hits, 'lançamento', 'lançamentos')} do seu
          histórico, e em {suggestion.agreeing} deles você escolheu {suggestion.categoryName}.
        </CardDescription>
      </div>

      {/* Os exemplos não são enfeite: o padrão sozinho ("uber") não deixa
          ninguém conferir se ele pega o que deveria. Três descrições reais
          deixam. */}
      {suggestion.examples.length > 0 && (
        <ul className="text-muted-foreground space-y-0.5 text-xs">
          {suggestion.examples.map((example) => (
            <li key={example} className="truncate font-mono">
              {example}
            </li>
          ))}
        </ul>
      )}

      {ws.canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={onAccept} disabled={busy}>
            Criar regra
          </Button>
          <Button size="sm" variant="ghost" onClick={onDismiss} disabled={busy}>
            <X className="size-4" aria-hidden />
            Não criar
          </Button>
        </div>
      )}
    </Card>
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
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle className="truncate">{stale.name}</CardTitle>
          <CardDescription className="mt-1">
            {plural(stale.missed, 'ocorrência venceu', 'ocorrências venceram')} sem virar
            lançamento. A última vez que aconteceu foi em {formatDate(stale.lastRealizedDate)}.
          </CardDescription>
        </div>
        <p className="text-muted-foreground font-mono text-sm tabular-nums">
          <PlannedMoney cents={stale.amountCents} currency={currency} />
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link
          href={`/w/${wsId}/planejamento`}
          className="text-primary inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
        >
          Abrir no planejamento
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
        <Button size="sm" variant="ghost" onClick={onDismiss} disabled={busy}>
          <X className="size-4" aria-hidden />
          Está certo assim
        </Button>
      </div>
    </Card>
  );
}
