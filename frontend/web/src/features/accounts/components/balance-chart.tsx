'use client';

/**
 * UC-036. A evolução do saldo.
 *
 * SVG escrito à mão em vez de uma biblioteca de gráficos: a série vem do back
 * com um ponto só nos dias em que algo mudou, e o desenho é um caminho em
 * DEGRAU — entre dois lançamentos o saldo não muda, então ligar os pontos com
 * uma reta inclinada mostraria uma variação que não aconteceu.
 */

import { formatDate } from '@/lib/format';
import type { BalanceHistory } from '@fina/contracts';

import { Money } from '@/components/ui/money';
export function BalanceChart({ history }: { history: BalanceHistory }) {
  const points = history.points;

  if (points.length < 2) {
    return (
      <p className="text-muted-foreground py-8 text-center text-sm">
        Ainda não há movimento suficiente para desenhar a evolução.
      </p>
    );
  }

  const width = 600;
  const height = 180;
  const padding = { top: 12, right: 8, bottom: 20, left: 8 };

  const values = points.map((p) => p.balanceCents);
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 0);
  const span = max - min || 1;

  const x = (index: number) =>
    padding.left + (index / (points.length - 1)) * (width - padding.left - padding.right);
  const y = (cents: number) =>
    padding.top + (1 - (cents - min) / span) * (height - padding.top - padding.bottom);

  // Degrau: anda na horizontal até o dia seguinte e só então sobe ou desce
  const path = points
    .map((point, index) => {
      const px = x(index);
      const py = y(point.balanceCents);
      if (index === 0) return `M ${px} ${py}`;
      return `H ${px} V ${py}`;
    })
    .join(' ');

  const zeroY = y(0);
  const last = points[points.length - 1]!;
  const negative = last.balanceCents < 0;

  return (
    <div className="space-y-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full"
        role="img"
        aria-label={`Saldo de ${formatDate(points[0]!.date)} a ${formatDate(last.date)}`}
      >
        {/* A linha do zero só aparece quando o saldo chega perto dela */}
        {min < 0 && (
          <line
            x1={padding.left}
            x2={width - padding.right}
            y1={zeroY}
            y2={zeroY}
            className="stroke-border"
            strokeDasharray="3 3"
          />
        )}

        <path
          d={path}
          fill="none"
          strokeWidth={2}
          className={negative ? 'stroke-expense-vivid' : 'stroke-income-vivid'}
        />
      </svg>

      <div className="text-muted-foreground flex justify-between text-xs">
        <span>{formatDate(points[0]!.date)}</span>
        <span className={negative ? 'text-expense' : 'text-income'}>
          <Money cents={last.balanceCents} />
        </span>
        <span>{formatDate(last.date)}</span>
      </div>
    </div>
  );
}
