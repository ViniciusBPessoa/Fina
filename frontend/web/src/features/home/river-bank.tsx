import { cn } from '@/lib/utils';
import { FILL } from './panel';
import type { Bank, Part } from './river';

/** A margem do celular onde o rio desce, em px. O texto começa logo depois. */
export const BANK = 74;
const EDGE = BANK + 13;
/** Onde o quadro começa, abaixo do topo da linha. */
const TOP = 6;

/**
 * Uma linha do mês no celular, com o rio passando ao lado.
 *
 * Cada linha desenha o seu trecho, e por isso nada precisa ser medido: quem ainda
 * não saiu atravessa a linha inteira, e quem sai aqui (`leaving`) vira para o
 * quadro.
 */
export function BankRow({
  bank,
  flowing,
  leaving,
  className,
  children,
}: {
  bank: Bank;
  flowing: Part[];
  leaving?: Part;
  className?: string;
  children: React.ReactNode;
}) {
  const turn = bank.parts.find(({ part }) => part === leaving);
  return (
    <div className={cn('relative', className)} style={{ paddingLeft: EDGE - 1, paddingTop: TOP }}>
      <svg
        aria-hidden
        // Um pixel por cima da linha anterior: com altura quebrada, sobraria um fio.
        className="absolute -top-px left-0 h-[calc(100%+1px)] overflow-hidden"
        width={EDGE}
      >
        {bank.free && (
          <rect className="fill-free" x={bank.free.x} width={bank.free.width} height="100%" />
        )}
        {bank.parts
          .filter(({ part }) => flowing.includes(part))
          .map(({ part, x, width }) => (
            <rect key={part} className={FILL[part]} x={x} width={width} height="100%" />
          ))}
        {turn && (
          <path
            className={FILL[turn.part]}
            d={`M${turn.x} 0H${turn.x + turn.width}V${TOP + 1}H${EDGE}V112L${turn.x + turn.width} 52H${turn.x}z`}
          />
        )}
      </svg>
      {children}
    </div>
  );
}
