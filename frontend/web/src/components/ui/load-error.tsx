'use client';

import { RotateCw } from 'lucide-react';
import { Alert } from './alert';
import { Button } from './button';

/** O que este componente precisa saber de uma consulta do TanStack Query. */
interface LoadableQuery {
  isError: boolean;
  isFetching: boolean;
  data: unknown;
  refetch: () => unknown;
}

/** Falhou e não há nada em cache para mostrar no lugar. */
export function failedToLoad(query: Pick<LoadableQuery, 'isError' | 'data'>): boolean {
  return query.isError && query.data === undefined;
}

/**
 * "Não deu para carregar", com o caminho de volta.
 *
 * Existe porque a falha da API era indistinguível de uma conta vazia: o Início
 * dizia "Nada lançado ainda" e as outras telas ficavam em branco. Num app de
 * dinheiro, "você não tem nada" e "não consegui perguntar" não podem ter a
 * mesma cara.
 *
 * Recebe as consultas, e não um booleano, para que o botão refaça só as que
 * falharam. Com dado em cache o aviso não aparece: a tela continua útil, e a
 * próxima busca acontece sozinha.
 */
export function LoadError({
  queries,
  what,
  className,
}: {
  queries: readonly LoadableQuery[];
  /** O que faltou, com artigo: "os lançamentos", "o seu resumo". */
  what: string;
  className?: string;
}) {
  const failed = queries.filter(failedToLoad);
  if (failed.length === 0) return null;

  const retrying = failed.some((query) => query.isFetching);

  return (
    <Alert tone="error" className={className}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0">
          <strong className="font-semibold">Não consegui carregar {what}.</strong> Os seus dados
          continuam guardados.
        </p>
        <Button
          variant="outline"
          size="sm"
          className="text-foreground"
          disabled={retrying}
          onClick={() => failed.forEach((query) => void query.refetch())}
        >
          <RotateCw aria-hidden />
          {retrying ? 'Tentando…' : 'Tentar de novo'}
        </Button>
      </div>
    </Alert>
  );
}
