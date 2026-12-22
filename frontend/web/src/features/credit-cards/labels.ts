import type { InvoiceSituation } from '@fina/contracts';

/**
 * O nome que a situação derivada tem na tela.
 *
 * `OPEN` não é "aberta" e sim "em aberto": a fatura ainda está recebendo
 * compras, e "aberta" seria lido como "não paga". `CLOSED` é "fechada", que já
 * quer dizer "agora é para pagar" — por isso ela é a única que ganha o tom de
 * atenção sem ser um erro.
 */
export const SITUATION_LABEL: Record<InvoiceSituation, string> = {
  OPEN: 'em aberto',
  CLOSED: 'fechada',
  PARTIAL: 'paga em parte',
  PAID: 'paga',
};

export const SITUATION_TONE: Record<InvoiceSituation, 'neutral' | 'strong' | 'warning'> = {
  OPEN: 'neutral',
  CLOSED: 'warning',
  PARTIAL: 'warning',
  PAID: 'strong',
};
