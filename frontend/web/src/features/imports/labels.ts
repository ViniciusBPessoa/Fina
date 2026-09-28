import type { ImportStatus } from '@fina/contracts';

/**
 * O nome de cada estado na tela.
 *
 * "Em revisão" e não "pronta": o estado diz que há trabalho para a pessoa
 * fazer, e é isso que ela precisa saber ao olhar a lista. "Confirmada" e não
 * "importada", porque é a confirmação dela que criou os lançamentos.
 */
export const IMPORT_STATUS_LABEL: Record<ImportStatus, string> = {
  QUEUED: 'Na fila',
  PARSING: 'Lendo o arquivo',
  REVIEW: 'Em revisão',
  COMMITTED: 'Confirmada',
  FAILED: 'Falhou',
};

export const IMPORT_STATUS_TONE: Record<
  ImportStatus,
  'neutral' | 'income' | 'expense' | 'warning' | 'muted'
> = {
  QUEUED: 'muted',
  PARSING: 'muted',
  REVIEW: 'warning',
  COMMITTED: 'income',
  FAILED: 'expense',
};
