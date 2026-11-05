'use client';

/**
 * UC-137 — o simulador "e se" (etapa 11).
 *
 * A previsão responde "o que acontece se nada mudar". Nenhuma decisão
 * financeira tem essa forma: as decisões têm a forma "e se eu fizer isto?".
 * Este painel é a diferença entre um extrato do futuro e uma ferramenta de
 * decisão.
 *
 * QUATRO DECISÕES DE DESENHO.
 *
 *   1. TRÊS HIPÓTESES, NÃO UM EDITOR DE PREVISTOS. "Parcelar uma compra",
 *      "assumir um gasto novo" e "a renda mudar" cobrem quase tudo que alguém
 *      quer testar, e cada uma é um formulário de três campos. Um editor
 *      genérico de lançamentos hipotéticos seria mais poderoso e ninguém
 *      usaria: a pessoa chega aqui com uma pergunta na cabeça, não com vontade
 *      de montar um cenário.
 *
 *   2. A RESPOSTA COMEÇA COM UMA FRASE. O gráfico de barras vem depois. "Isto
 *      atrasa a sua meta Viagem em 5 meses" é uma resposta; uma coluna de
 *      vinte e quatro números é um dever de casa.
 *
 *   3. A HIPÓTESE NÃO É SALVA, E A TELA DIZ ISSO. Sem a frase, a pessoa fica
 *      na dúvida se acabou de criar uma despesa de verdade — e essa dúvida é o
 *      que faria ela não usar o simulador uma segunda vez.
 *
 *   4. O IMPACTO NA META SÓ APARECE SE HOUVER META. Inventar "você não tem
 *      metas" como se fosse um resultado da simulação misturaria duas
 *      conversas.
 */

import { useState } from 'react';
import { FlaskConical, RotateCcw } from 'lucide-react';
import type { SimulationInput, SimulationResponse } from '@fina/contracts';
import { ApiError } from '@/lib/api-client';
import { useSimulateForecast } from '@/features/forecast/api';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { Segmented } from '@/components/ui/segmented';
import { Select } from '@/components/ui/select';
import { formatMonthShort, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

import { Money } from '@/components/ui/money';
type Kind = 'purchase' | 'expense' | 'income';

const HOJE = new Date().toISOString().slice(0, 10);

export function Simulator({
  wsId,
  currency,
  months,
  goalNames,
}: {
  wsId: string;
  currency: string;
  months: number;
  /** Para a frase do impacto. Vazio quando o espaço não tem metas. */
  goalNames: Map<string, string>;
}) {
  const simulate = useSimulateForecast(wsId);

  const [kind, setKind] = useState<Kind>('purchase');
  const [label, setLabel] = useState('');
  const [amountCents, setAmountCents] = useState<number | null>(null);
  const [installments, setInstallments] = useState(12);
  const [startDate, setStartDate] = useState(HOJE);
  const [incomeDelta, setIncomeDelta] = useState(-20);

  const [result, setResult] = useState<SimulationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const limpar = () => {
    setResult(null);
    setError(null);
  };

  const rodar = () => {
    setError(null);

    const nome = label.trim() || (kind === 'purchase' ? 'Compra' : 'Gasto novo');

    const input: SimulationInput =
      kind === 'income'
        ? {
            scenario: 'expected',
            months,
            items: [],
            purchases: [],
            incomeDeltaPercent: incomeDelta,
          }
        : kind === 'purchase'
          ? {
              scenario: 'expected',
              months,
              items: [],
              purchases: [
                {
                  label: nome,
                  totalCents: amountCents ?? 0,
                  installments,
                  firstDate: startDate,
                },
              ],
              incomeDeltaPercent: 0,
            }
          : {
              scenario: 'expected',
              months,
              items: [
                {
                  label: nome,
                  type: 'EXPENSE',
                  amountCents: amountCents ?? 0,
                  frequency: 'MONTHLY',
                  startDate,
                  endDate: null,
                },
              ],
              purchases: [],
              incomeDeltaPercent: 0,
            };

    simulate.mutate(input, {
      onSuccess: setResult,
      onError: (err) =>
        setError(err instanceof ApiError ? err.message : 'Não foi possível simular.'),
    });
  };

  const faltaValor = kind !== 'income' && (amountCents === null || amountCents <= 0);

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <FlaskConical className="text-muted-foreground size-4" aria-hidden />E se…?
          </CardTitle>
          <CardDescription className="mt-1">
            Testa uma decisão contra os próximos {months} meses. Nada é salvo — a sua previsão
            continua como está.
          </CardDescription>
        </div>

        <Segmented
          label="O que simular"
          size="sm"
          value={kind}
          onChange={(value) => {
            setKind(value);
            limpar();
          }}
          options={[
            { value: 'purchase', label: 'Compra parcelada' },
            { value: 'expense', label: 'Gasto novo' },
            { value: 'income', label: 'Renda muda' },
          ]}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {kind !== 'income' && (
          <>
            <Input
              id="sim-label"
              label="O que é"
              placeholder={kind === 'purchase' ? 'Geladeira' : 'Academia'}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />

            <MoneyInput
              id="sim-amount"
              label={kind === 'purchase' ? 'Valor total' : 'Valor por mês'}
              valueCents={amountCents}
              onValueChange={setAmountCents}
            />
          </>
        )}

        {kind === 'purchase' && (
          <Select
            id="sim-installments"
            label="Parcelas"
            value={String(installments)}
            onChange={(event) => setInstallments(Number(event.target.value))}
          >
            {[2, 3, 4, 6, 10, 12, 18, 24, 36, 48].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </Select>
        )}

        {kind === 'income' && (
          <Select
            id="sim-income"
            label="A renda"
            value={String(incomeDelta)}
            onChange={(event) => setIncomeDelta(Number(event.target.value))}
          >
            <option value="-50">cai pela metade</option>
            <option value="-30">cai 30%</option>
            <option value="-20">cai 20%</option>
            <option value="-10">cai 10%</option>
            <option value="10">sobe 10%</option>
            <option value="20">sobe 20%</option>
            <option value="50">sobe 50%</option>
          </Select>
        )}

        {kind !== 'income' && (
          <Input
            id="sim-date"
            type="date"
            label={kind === 'purchase' ? 'Primeira parcela' : 'A partir de'}
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={rodar} disabled={simulate.isPending || faltaValor}>
          {simulate.isPending ? 'Simulando…' : 'Simular'}
        </Button>
        {result && (
          <Button variant="ghost" onClick={limpar}>
            <RotateCcw className="size-4" aria-hidden />
            Limpar
          </Button>
        )}
        {faltaValor && <span className="text-muted-foreground text-xs">Informe o valor.</span>}
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      {result && <SimulationResult result={result} currency={currency} goalNames={goalNames} />}
    </Card>
  );
}

function SimulationResult({
  result,
  currency,
  goalNames,
}: {
  result: SimulationResponse;
  currency: string;
  goalNames: Map<string, string>;
}) {
  const custo = result.endBalanceDeltaCents;
  const piora = custo < 0;

  /**
   * O caso mais grave primeiro.
   *
   * Entrar no vermelho é pior que atrasar uma meta, e atrasar é pior que
   * custar dinheiro — porque custar dinheiro é o que toda decisão faz, e os
   * outros dois são consequências que a pessoa não calculou.
   */
  const virouNegativo =
    result.firstNegativeSimulated !== null &&
    result.firstNegativeSimulated !== result.firstNegativeBaseline;

  const metasPerdidas = result.goals.filter((goal) => goal.lostInWindow);
  const metasAtrasadas = result.goals.filter((goal) => (goal.delayMonths ?? 0) > 0);

  const escala = Math.max(1, ...result.months.map((month) => Math.abs(month.deltaCents)));

  return (
    <div className="space-y-3">
      <Alert
        tone={virouNegativo || metasPerdidas.length > 0 ? 'warning' : piora ? 'info' : 'success'}
      >
        <span className="space-y-1">
          <span className="block">
            {piora ? 'Custa' : 'Sobra'} <Money cents={Math.abs(custo)} currency={currency} /> no fim
            dos {result.months.length} meses.
          </span>

          {virouNegativo && (
            <span className="block font-medium">
              O seu saldo passa a fechar negativo em{' '}
              {formatMonthShort(result.firstNegativeSimulated!)}.
            </span>
          )}

          {metasPerdidas.map((goal) => (
            <span key={goal.goalId} className="block font-medium">
              A meta &ldquo;{goalNames.get(goal.goalId) ?? goal.goalName}&rdquo; deixa de fechar
              dentro da janela.
            </span>
          ))}

          {metasAtrasadas.map((goal) => (
            <span key={goal.goalId} className="block">
              Atrasa a meta &ldquo;{goalNames.get(goal.goalId) ?? goal.goalName}&rdquo; em{' '}
              {plural(goal.delayMonths!, 'mês', 'meses')}.
            </span>
          ))}
        </span>
      </Alert>

      {/* O mês a mês vem depois da frase, e como barra: o que interessa aqui é
          a FORMA do impacto — se ele é um degrau que acaba ou uma queda que
          continua —, e isso se vê, não se lê. */}
      <ul className="space-y-1">
        {result.months.map((month) => (
          <li key={month.month} className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground w-14 shrink-0 tabular-nums">
              {formatMonthShort(month.month)}
            </span>
            <span className="relative h-2 flex-1" aria-hidden>
              <span className="bg-muted absolute inset-0 rounded-full" />
              <span
                className={cn(
                  'absolute top-0 bottom-0 left-0 rounded-full',
                  month.deltaCents < 0 ? 'bg-expense-vivid' : 'bg-income-vivid',
                )}
                style={{ width: `${(Math.abs(month.deltaCents) / escala) * 100}%` }}
              />
            </span>
            <span className="w-28 shrink-0 text-right font-mono tabular-nums">
              <Money cents={month.simulatedClosingCents} currency={currency} />
            </span>
          </li>
        ))}
      </ul>

      <p className="text-muted-foreground text-xs">
        Comparado com o cenário esperado da sua previsão atual. Nada foi gravado.
      </p>
    </div>
  );
}
