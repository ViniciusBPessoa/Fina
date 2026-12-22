'use client';

/**
 * UC-058. O que mudou num lançamento, quem mudou e quando.
 *
 * A tela mostra só os campos que MUDARAM entre o antes e o depois. Despejar os
 * dois objetos inteiros transformaria a resposta de "quem alterou o valor?"
 * numa caça ao tesouro.
 */

import type { AuditEntry, Transaction } from '@fina/contracts';
import { formatDate, formatDateTime } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { LoadError } from '@/components/ui/load-error';
import { Money } from '@/components/ui/money';
import { Sheet } from '@/components/ui/sheet';
import { useTransactionHistory } from '../api';

const ACTION_LABEL = {
  CREATE: 'criou',
  UPDATE: 'alterou',
  DELETE: 'apagou',
  RESTORE: 'restaurou',
  BULK: 'alterou em lote',
} as const;

const FIELD_LABEL: Record<string, string> = {
  type: 'tipo',
  status: 'situação',
  date: 'data',
  amountCents: 'valor',
  description: 'descrição',
  notes: 'observações',
  accountId: 'conta',
  toAccountId: 'conta de destino',
  categoryId: 'categoria',
};

export function TransactionHistorySheet({
  wsId,
  transaction,
  onClose,
}: {
  wsId: string;
  transaction: Transaction;
  onClose: () => void;
}) {
  const history = useTransactionHistory(wsId, transaction.id);

  return (
    <Sheet open onClose={onClose} title="Histórico" description={transaction.description}>
      {history.isPending && <p className="text-muted-foreground text-sm">Carregando…</p>}

      <LoadError queries={[history]} what="o histórico" />

      <ol className="space-y-4">
        {history.data?.map((entry) => (
          <li key={entry.id} className="border-border border-l-2 pl-3">
            <p className="text-sm">
              <strong>{entry.userName}</strong> {ACTION_LABEL[entry.action]}
            </p>
            <p className="text-muted-foreground text-xs">{formatDateTime(entry.at)}</p>
            <Changes entry={entry} />
          </li>
        ))}
      </ol>

      {history.data?.length === 0 && (
        <p className="text-muted-foreground text-sm">Nenhuma alteração registrada.</p>
      )}
    </Sheet>
  );
}

function Changes({ entry }: { entry: AuditEntry }) {
  if (entry.action !== 'UPDATE') return null;

  const before = (entry.before ?? {}) as Record<string, unknown>;
  const after = (entry.after ?? {}) as Record<string, unknown>;

  const changed = Object.keys(after).filter(
    (key) => FIELD_LABEL[key] && JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );

  if (changed.length === 0) return null;

  return (
    <ul className="mt-1.5 space-y-1">
      {changed.map((key) => (
        <li key={key} className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">{FIELD_LABEL[key]}:</span>
          <Badge tone="muted">{display(key, before[key])}</Badge>
          <span className="text-muted-foreground">→</span>
          <Badge>{display(key, after[key])}</Badge>
        </li>
      ))}
    </ul>
  );
}

/** Ids não viram nome aqui de propósito: o log guarda o id, e inventar o nome
 *  atual mentiria sobre o que estava lá naquele momento. */
function display(field: string, value: unknown): React.ReactNode {
  if (value === null || value === undefined || value === '') return 'vazio';
  if (field === 'amountCents' && typeof value === 'number') return <Money cents={value} />;
  if (field === 'date' && typeof value === 'string') return formatDate(value);
  if (field === 'status') return value === 'CLEARED' ? 'efetivado' : 'pendente';
  if (field === 'accountId' || field === 'toAccountId' || field === 'categoryId') {
    return String(value).slice(0, 8);
  }
  return String(value);
}
