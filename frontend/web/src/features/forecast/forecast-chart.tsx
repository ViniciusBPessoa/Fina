'use client';

/**
 * O gráfico dos três cenários (UC-090, UC-091).
 *
 * A FORMA foi escolhida antes da cor: os três cenários não são três categorias
 * independentes, são o mesmo número em três graus de aposta. Três linhas de
 * peso igual fariam o olho procurar qual é "a" resposta. Por isso o desenho é
 * uma BANDA entre o pior e o melhor caso, com a linha do esperado por cima —
 * a resposta é a linha, e a banda é o quanto ela pode variar.
 *
 * A cor segue: um matiz só (`--forecast-*`), em três claridades. A identidade
 * não depende da cor sozinha — cada série também tem traço próprio (cheio para
 * o esperado, tracejado nas bordas) e legenda.
 *
 * SVG à mão em vez de biblioteca porque é UM gráfico: recharts custaria umas
 * centenas de kB para desenhar três polilinhas, e não saberia ler os tokens de
 * tema do projeto. Se a etapa 7 trouxer cinco tipos de gráfico, aí a conta
 * inverte.
 */

import { useId, useState } from 'react';
import type { ForecastComparison } from '@fina/contracts';
import { formatMonthShort } from '@/lib/format';
import { cn } from '@/lib/utils';

import { Money } from '@/components/ui/money';
const WIDTH = 760;
const HEIGHT = 260;
const PADDING = { top: 16, right: 16, bottom: 28, left: 72 };

const PLOT_W = WIDTH - PADDING.left - PADDING.right;
const PLOT_H = HEIGHT - PADDING.top - PADDING.bottom;

interface Props {
  data: ForecastComparison;
}

/**
 * Quando o zero precisa aparecer no eixo.
 *
 * Barra tem que começar no zero; linha não — e forçar o zero aqui custava
 * caro: com saldo entre 35 e 50 mil, a faixa inteira ficava espremida no terço
 * de cima e os três cenários viravam uma linha só. Mas truncar sempre esconde
 * justamente o que o UC-091 pergunta.
 *
 * A regra é condicional: o zero entra quando existe mês negativo (a travessia
 * TEM que ser visível) ou quando o saldo chega perto dele — perto o bastante
 * para que um eixo cortado desse a impressão errada de folga.
 */
const ZERO_PROXIMITY = 0.35;

/** Escala de valor com "passo bonito", para o eixo não mostrar 1.237,43. */
function niceBounds(min: number, max: number): { lo: number; hi: number; step: number } {
  const forceZero = min <= 0 || min < max * ZERO_PROXIMITY;
  const low = forceZero ? Math.min(0, min) : min;
  const high = Math.max(0, max);
  const span = high - low || Math.abs(high) || 1;
  const raw = span / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? magnitude * 10;

  return { lo: Math.floor(low / step) * step, hi: Math.ceil(high / step) * step, step };
}

export function ForecastChart({ data }: Props) {
  const gradientId = useId();
  const [hover, setHover] = useState<number | null>(null);

  const months = data.months;
  const series = {
    conservative: data.conservative.months.map((m) => m.closingBalanceCents),
    expected: data.expected.months.map((m) => m.closingBalanceCents),
    optimistic: data.optimistic.months.map((m) => m.closingBalanceCents),
  };

  const all = [...series.conservative, ...series.expected, ...series.optimistic];
  const { lo, hi, step } = niceBounds(Math.min(...all), Math.max(...all));

  const x = (i: number) => (months.length === 1 ? PLOT_W / 2 : (i / (months.length - 1)) * PLOT_W);
  const y = (value: number) => PLOT_H - ((value - lo) / (hi - lo || 1)) * PLOT_H;

  const line = (values: number[]) => values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const band = [
    ...series.optimistic.map((v, i) => `${x(i)},${y(v)}`),
    ...series.conservative.map((v, i) => `${x(i)},${y(v)}`).reverse(),
  ].join(' ');

  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));

  // Só existe linha do zero quando o zero está na escala: com o eixo ajustado
  // a um saldo folgado, desenhá-la colaria uma linha grossa na borda de baixo
  // fingindo ser o zero.
  const showZero = lo <= 0 && hi >= 0;
  const zeroY = y(0);
  const negativeIndex = data.expected.firstNegativeMonth
    ? months.indexOf(data.expected.firstNegativeMonth)
    : -1;

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-auto w-full touch-none"
        role="img"
        aria-label="Saldo previsto mês a mês nos cenários conservador, esperado e otimista"
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--forecast-mid)" stopOpacity="0.20" />
            <stop offset="100%" stopColor="var(--forecast-mid)" stopOpacity="0.06" />
          </linearGradient>
        </defs>

        <g transform={`translate(${PADDING.left} ${PADDING.top})`}>
          {/* Grade recessiva: presente para ler o valor, nunca competindo. */}
          {ticks.map((v) => (
            <g key={v}>
              <line
                x1={0}
                x2={PLOT_W}
                y1={y(v)}
                y2={y(v)}
                stroke="var(--border)"
                strokeWidth={1}
                opacity={v === 0 && showZero ? 0 : 0.7}
              />
              <text
                data-money
                x={-10}
                y={y(v)}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-muted-foreground text-[11px] tabular-nums"
              >
                {(v / 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}
              </text>
            </g>
          ))}

          {/* O zero é a única linha de grade com peso: é o que o UC-091 pergunta. */}
          {showZero && (
            <line
              x1={0}
              x2={PLOT_W}
              y1={zeroY}
              y2={zeroY}
              stroke="var(--muted-foreground)"
              strokeWidth={1.5}
            />
          )}

          <polygon points={band} fill={`url(#${gradientId})`} />

          <polyline
            points={line(series.conservative)}
            fill="none"
            stroke="var(--forecast-low)"
            strokeWidth={1.5}
            strokeDasharray="5 4"
            strokeLinejoin="round"
          />
          <polyline
            points={line(series.optimistic)}
            fill="none"
            stroke="var(--forecast-high)"
            strokeWidth={1.5}
            strokeDasharray="2 3"
            strokeLinejoin="round"
          />
          <polyline
            points={line(series.expected)}
            fill="none"
            stroke="var(--forecast-mid)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* O primeiro mês negativo é a única marca rotulada direto no gráfico. */}
          {negativeIndex >= 0 && (
            <g>
              <circle
                cx={x(negativeIndex)}
                cy={y(series.expected[negativeIndex]!)}
                r={5}
                fill="var(--expense-vivid)"
                stroke="var(--card)"
                strokeWidth={2}
              />
              <text
                x={x(negativeIndex)}
                y={y(series.expected[negativeIndex]!) + 20}
                textAnchor="middle"
                className="fill-expense-vivid text-[11px] font-medium"
              >
                fica negativo
              </text>
            </g>
          )}

          {months.map((month, i) => (
            <text
              key={month}
              x={x(i)}
              y={PLOT_H + 18}
              textAnchor="middle"
              className={cn(
                'text-[11px]',
                hover === i ? 'fill-foreground font-medium' : 'fill-muted-foreground',
              )}
            >
              {formatMonthShort(month)}
            </text>
          ))}

          {hover !== null && (
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={0}
              y2={PLOT_H}
              stroke="var(--muted-foreground)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          )}

          {/* Faixas de captura: o alvo do ponteiro é bem maior que a marca. */}
          {months.map((month, i) => (
            <rect
              key={`hit-${month}`}
              x={x(i) - PLOT_W / months.length / 2}
              y={0}
              width={PLOT_W / months.length}
              height={PLOT_H}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
            />
          ))}
        </g>
      </svg>

      {hover !== null && (
        <div className="border-border bg-card mt-2 rounded-md border p-3 text-sm">
          <p className="font-medium">{formatMonthShort(months[hover]!)}</p>
          <dl className="mt-1 space-y-0.5">
            {(
              [
                ['Otimista', series.optimistic[hover]!, 'bg-forecast-high'],
                ['Esperado', series.expected[hover]!, 'bg-forecast-mid'],
                ['Conservador', series.conservative[hover]!, 'bg-forecast-low'],
              ] as const
            ).map(([label, value, swatch]) => (
              <div key={label} className="flex items-center gap-2">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', swatch)} />
                <dt className="text-muted-foreground flex-1">{label}</dt>
                <dd className={cn('tabular-nums', value < 0 && 'text-expense')}>
                  <Money cents={value} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <figcaption className="text-muted-foreground mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
        <span className="flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden>
            <line
              x1="1"
              y1="4"
              x2="21"
              y2="4"
              stroke="var(--forecast-mid)"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          Esperado
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden>
            <line
              x1="1"
              y1="4"
              x2="21"
              y2="4"
              stroke="var(--forecast-low)"
              strokeWidth="1.5"
              strokeDasharray="5 4"
            />
          </svg>
          Conservador (pior caso)
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden>
            <line
              x1="1"
              y1="4"
              x2="21"
              y2="4"
              stroke="var(--forecast-high)"
              strokeWidth="1.5"
              strokeDasharray="2 3"
            />
          </svg>
          Otimista (melhor caso)
        </span>
      </figcaption>
    </figure>
  );
}
