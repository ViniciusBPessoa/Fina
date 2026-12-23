import type { Metadata } from 'next';

/**
 * O título da aba, do histórico e do que o leitor de tela anuncia ao navegar.
 *
 * `absolute` porque as rotas se aninham (faturas dentro de cartões), e um título
 * no meio do caminho apagaria o modelo herdado da raiz.
 */
export function titled(title: string): Metadata {
  return { title: { absolute: `${title} - Fina` } };
}
