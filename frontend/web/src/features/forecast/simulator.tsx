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
import type { SimulationInput, SimulationResponse } from '@fina/contracts';
import { today } from '@fina/utils';
import { ApiError } from '@/lib/api-client';
import { useSimulateForecast } from '@/features/forecast/api';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { Segmented } from '@/components/ui/segmented';
import { Select } from '@/components/ui/select';
import { formatMonthShort, plural } from '@/lib/format';
import { Money } from '@/components/ui/money';
import { SectionTitle } from '@/components/ui/section-title';

type Kind = 'purchase' | 'expense' | 'income';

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
  const [startDate, setStartDate] = useState(today);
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
    <Card id="e-se" className="scroll-mt-6 space-y-6">
      <div>
        <SectionTitle>E se…?</SectionTitle>
        <CardDescription className="mt-1">
          Testa uma decisão contra os próximos {months} meses. Nada é salvo, e a sua previsão
          continua como está.
        </CardDescription>
      </div>

      <Segmented
        label="O que simular"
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

      <div className="grid gap-x-7 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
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
                {n} vezes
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
          <Button variant="outline" onClick={limpar}>
            Limpar
          </Button>
        )}
        {faltaValor && <span className="text-muted-foreground text-sm">Informe o valor.</span>}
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
    <div className="space-y-5">
      <div role="status" className="space-y-1">
        <p className="type-group">
          {piora ? 'Custa' : 'Sobra'}{' '}
          <Money plain cents={Math.abs(custo)} currency={currency} className="proportional" />{' '}
          {piora ? '' : 'a mais '}no fim de {plural(result.months.length, 'mês', 'meses')}.
        </p>
        {virouNegativo ? (
          <p className="text-warning">
            O seu saldo passa a fechar negativo em{' '}
            {formatMonthShort(result.firstNegativeSimulated!)}.
          </p>
        ) : (
          result.firstNegativeSimulated === null && <p>Nenhum mês fica negativo.</p>
        )}
        {metasPerdidas.map((goal) => (
          <p key={goal.goalId} className="text-warning">
            A meta “{goalNames.get(goal.goalId) ?? goal.goalName}” deixa de fechar dentro da janela.
          </p>
        ))}
        {metasAtrasadas.map((goal) => (
          <p key={goal.goalId}>
            Atrasa a meta “{goalNames.get(goal.goalId) ?? goal.goalName}” em{' '}
            {plural(goal.delayMonths!, 'mês', 'meses')}.
          </p>
        ))}
      </div>

      {/* O mês a mês vem depois da frase, e como barra: o que interessa aqui é a
          FORMA do impacto — se ele é um degrau que acaba ou uma queda que
          continua —, e isso se vê, não se lê. */}
      <ul className="max-w-2xl space-y-1.5">
        {result.months.map((month) => (
          <li key={month.month} className="flex items-center gap-4">
            <span className="text-muted-foreground w-16 shrink-0 text-sm">
              {formatMonthShort(month.month)}
            </span>
            <span className="h-2.5 flex-1" aria-hidden>
              <span
                className="bg-foreground block h-full"
                style={{ width: `${(Math.abs(month.deltaCents) / escala) * 100}%` }}
              />
            </span>
            <span className="shrink-0 text-right text-sm">
              <Money plain cents={month.deltaCents} />{' '}
              <span className="text-muted-foreground">
                fica <Money plain cents={month.simulatedClosingCents} />
              </span>
            </span>
          </li>
        ))}
      </ul>

      <p className="text-muted-foreground text-sm">
        Comparado com o cenário esperado da sua previsão atual. Nada foi gravado.
      </p>
    </div>
  );
}
