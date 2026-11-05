'use client';

/**
 * Os filtros da tela de lançamentos vivem na URL (UC-055, §11).
 *
 * Não é preferência de estilo: a URL é o único lugar onde o recorte sobrevive
 * ao reload, pode ser colado num chat e deixa o botão "voltar" do browser
 * desfazer o filtro anterior. Um `useState` perderia as três coisas.
 */

import { useCallback, useMemo } from 'react';
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import type { TransactionFilter } from '@fina/contracts';
import { currentMonthRange, today } from '@/lib/format';

const SORTS = ['date:desc', 'date:asc', 'amount:desc', 'amount:asc'] as const;
const TYPES = ['INCOME', 'EXPENSE', 'TRANSFER'] as const;
const STATUSES = ['PENDING', 'CLEARED'] as const;

export const PAGE_SIZE = 50;

const parsers = {
  from: parseAsString,
  to: parseAsString,
  accountId: parseAsString,
  categoryId: parseAsString,
  // Vem do fecho do mês como `?uncategorized=1`. Literal e não booleano
  // porque o contrato recebe a string da URL e a converte (ver
  // `transactionFilterSchema`).
  uncategorized: parseAsStringLiteral(['1'] as const),
  tagId: parseAsString,
  type: parseAsStringLiteral(TYPES),
  status: parseAsStringLiteral(STATUSES),
  q: parseAsString,
  minCents: parseAsInteger,
  maxCents: parseAsInteger,
  page: parseAsInteger.withDefault(1),
  sort: parseAsStringLiteral(SORTS).withDefault('date:desc'),
  /**
   * Mostrar o que tem data DEPOIS de hoje (etapa 12).
   *
   * Sem período escolhido, o extrato termina hoje. Antes ele não tinha fim, e
   * como a ordem é por data, as parcelas futuras do cartão abriam a lista —
   * "Notebook 10/10 · 14 mai", que é de 2027. O futuro continua a um toque.
   */
  futuros: parseAsStringLiteral(['1'] as const),
};

export type FilterState = {
  [K in keyof typeof parsers]: ReturnType<(typeof parsers)[K]['parseServerSide']>;
};

export function useTransactionFilters() {
  const [state, setState] = useQueryStates(parsers, {
    // Trocar filtro não deve encher o histórico: o "voltar" precisa levar para
    // a tela anterior, não para a décima variação do mesmo filtro.
    history: 'replace',
  });

  /** O que vai para a API: sem nulos e sempre com página e tamanho. */
  const query = useMemo((): Partial<TransactionFilter> => {
    const out: Record<string, unknown> = {
      page: state.page,
      pageSize: PAGE_SIZE,
      sort: state.sort,
    };
    for (const [key, value] of Object.entries(state)) {
      if (key === 'page' || key === 'sort' || key === 'futuros') continue;
      if (value !== null && value !== '') out[key] = value;
    }
    // Sem período e sem busca, o extrato termina hoje (ver `futuros`).
    if (!state.from && !state.to && !state.q && state.futuros !== '1') out.to = today();
    return out as Partial<TransactionFilter>;
  }, [state]);

  /** Mudar qualquer filtro volta para a página 1 — senão a lista vem vazia. */
  const setFilter = useCallback(
    (patch: Partial<Record<keyof typeof parsers, unknown>>) => {
      void setState({ ...patch, ...('page' in patch ? {} : { page: 1 }) } as never);
    },
    [setState],
  );

  const clear = useCallback(() => {
    void setState({
      from: null,
      to: null,
      accountId: null,
      categoryId: null,
      uncategorized: null,
      tagId: null,
      type: null,
      status: null,
      q: null,
      minCents: null,
      maxCents: null,
      futuros: null,
      page: 1,
    });
  }, [setState]);

  const thisMonth = useCallback(() => {
    const { from, to } = currentMonthRange();
    setFilter({ from, to });
  }, [setFilter]);

  const activeCount = useMemo(
    () =>
      [
        state.from,
        state.to,
        state.accountId,
        state.categoryId,
        state.uncategorized,
        state.tagId,
        state.type,
        state.status,
        state.q,
        state.minCents,
        state.maxCents,
      ].filter((v) => v !== null && v !== '').length,
    [state],
  );

  /** O extrato está cortado em hoje? É quando a tela oferece "mostrar futuros". */
  const endsToday = !state.from && !state.to && !state.q && state.futuros !== '1';

  return { state, query, setFilter, clear, thisMonth, activeCount, endsToday };
}
