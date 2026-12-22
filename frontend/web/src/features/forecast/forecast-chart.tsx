'use client';

/**
 * O gráfico dos três cenários (UC-090, UC-091).
 *
 * A FORMA foi escolhida antes da cor: os três cenários não são três categorias
 * independentes, são o mesmo número em três graus de aposta. Três linhas de peso
 * igual fariam o olho procurar qual é "a" resposta. Por isso o desenho é uma
 * FAIXA entre o pior e o melhor caso, com o traço do esperado por cima — a
 * resposta é o traço, e a faixa é o quanto ela pode variar. É a mesma faixa do pé
 * da grade do Planejamento.
 *
 * Não há matiz nenhum: tinta para o esperado, cinza para a dúvida. As bordas da
 * faixa têm um fio, porque o cinza sozinho não chega a 3:1 com o fundo.
 *
 * O desenho é feito na largura REAL do lugar, e não num `viewBox` esticado: em
 * 390px o texto do eixo encolhia junto e ficava com 5px.
 */

import { useLayoutEffect, useRef, useState } from 'react';
import type { ForecastComparison } from '@fina/contracts';
import { capitalize, formatMonthLong, formatMonthShort } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Money } from '@/components/ui/money';

const PADDING = { top: 16, right: 14, bottom: 32, left: 62 };
/** Largura de um rótulo de mês com respiro: abaixo disto, eles se atropelam. */
const LABEL_W = 58;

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
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const months = data.months;
  /** O mês lido em palavras. Começa no último, que é a pergunta de quem abre. */
  const [picked, setPicked] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(260, Math.round(entry.contentRect.width)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const height = width < 560 ? 240 : 300;
  const plotW = width - PADDING.left - PADDING.right;
  const plotH = height - PADDING.top - PADDING.bottom;

  const series = {
    conservative: data.conservative.months.map((m) => m.closingBalanceCents),
    expected: data.expected.months.map((m) => m.closingBalanceCents),
    optimistic: data.optimistic.months.map((m) => m.closingBalanceCents),
  };

  const all = [...series.conservative, ...series.expected, ...series.optimistic];
  const { lo, hi, step } = niceBounds(Math.min(...all), Math.max(...all));

  const x = (i: number) => (months.length === 1 ? plotW / 2 : (i / (months.length - 1)) * plotW);
  const y = (value: number) => plotH - ((value - lo) / (hi - lo || 1)) * plotH;
  const line = (values: number[]) => values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const band = [
    ...series.optimistic.map((v, i) => `${x(i)},${y(v)}`),
    ...series.conservative.map((v, i) => `${x(i)},${y(v)}`).reverse(),
  ].join(' ');

  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));

  // Só existe linha do zero quando o zero está na escala: com o eixo ajustado a
  // um saldo folgado, ela colaria uma linha na borda de baixo fingindo ser o zero.
  const showZero = lo <= 0 && hi >= 0;
  const negativeIndex = data.expected.firstNegativeMonth
    ? months.indexOf(data.expected.firstNegativeMonth)
    : -1;

  // Quantos meses cabem escritos no eixo, contando do último para trás.
  const every = Math.max(1, Math.ceil((months.length * LABEL_W) / plotW));
  const current = Math.min(picked ?? months.length - 1, months.length - 1);

  return (
    <figure className="m-0">
      <div ref={box}>
        <svg
          width={width}
          height={height}
          className="block max-w-full"
          role="img"
          aria-label="Saldo previsto mês a mês, entre o pior e o melhor caso"
        >
          <g transform={`translate(${PADDING.left} ${PADDING.top})`}>
            {ticks.map((v) => (
              <text
                key={v}
                data-money
                x={-12}
                y={y(v)}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-muted-foreground text-[13px]"
              >
                {(v / 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}
              </text>
            ))}

            <polygon
              points={band}
              fill="var(--forecast-band)"
              stroke="var(--muted-foreground)"
              strokeWidth={1}
              strokeLinejoin="round"
            />

            {/* O zero é a única linha com peso: é o que o UC-091 pergunta. */}
            {showZero && (
              <line
                x1={0}
                x2={plotW}
                y1={y(0)}
                y2={y(0)}
                stroke="var(--muted-foreground)"
                strokeWidth={1.5}
              />
            )}

            <polyline
              points={line(series.expected)}
              fill="none"
              stroke="var(--forecast-line)"
              strokeWidth={3}
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            <line
              x1={x(current)}
              x2={x(current)}
              y1={0}
              y2={plotH}
              stroke="var(--foreground)"
              strokeWidth={1}
              strokeDasharray="2 4"
            />
            <circle
              cx={x(current)}
              cy={y(series.expected[current]!)}
              r={5}
              fill="var(--forecast-line)"
              stroke="var(--background)"
              strokeWidth={2}
            />

            {negativeIndex >= 0 && (
              <text
                x={Math.min(Math.max(x(negativeIndex), 50), plotW - 50)}
                y={y(series.expected[negativeIndex]!) + 22}
                textAnchor="middle"
                className="fill-foreground text-[13px] font-bold"
              >
                fica negativo
              </text>
            )}

            {months.map(
              (month, i) =>
                (months.length - 1 - i) % every === 0 && (
                  <text
                    key={month}
                    x={x(i)}
                    y={plotH + 22}
                    textAnchor={i === months.length - 1 ? 'end' : 'middle'}
                    className={cn(
                      'text-[13px]',
                      i === current ? 'fill-foreground font-bold' : 'fill-muted-foreground',
                    )}
                  >
                    {formatMonthShort(month)}
                  </text>
                ),
            )}

            {/* O alvo é a coluna inteira do mês, e não o ponto. */}
            {months.map((month, i) => (
              <rect
                key={`hit-${month}`}
                x={x(i) - plotW / months.length / 2}
                y={0}
                width={plotW / months.length}
                height={plotH}
                fill="transparent"
                onPointerEnter={() => setPicked(i)}
                onPointerDown={() => setPicked(i)}
              />
            ))}
          </g>
        </svg>
      </div>

      <figcaption className="mt-3">
        <p>
          {capitalize(formatMonthLong(months[current]!))} termina com{' '}
          <Money plain cents={series.expected[current]!} className="font-bold" />.{' '}
          <span className="text-muted-foreground">
            No pior caso, <Money plain cents={series.conservative[current]!} />; no melhor,{' '}
            <Money plain cents={series.optimistic[current]!} />.
          </span>
        </p>
      </figcaption>
    </figure>
  );
}
