'use client';

import Link from 'next/link';
import { useTransactions } from '@/features/transactions/api';
import { CategoryAvatar } from '@/components/ui/category-avatar';
import { Card, CardHeader, CardTitle, cardLinkClass } from '@/components/ui/card';
import { LoadError } from '@/components/ui/load-error';
import { Money } from '@/components/ui/money';
import { SkeletonRows } from '@/components/ui/skeleton';
import { formatShortDate, today } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Os últimos lançamentos — o "extrato" do Nubank, em miniatura.
 *
 * Só até HOJE: sem o `to`, a lista abria com as parcelas futuras do cartão
 * ("Notebook 10/10 · 14 mai", que é de 2027), porque a ordenação é por data.
 */
export function RecentTransactions({ wsId, base }: { wsId: string; base: string }) {
  const list = useTransactions(wsId, {
    to: today(),
    page: 1,
    pageSize: 6,
    sort: 'date:desc',
  });

  return (
    <Card>
      <CardHeader
        action={
          <Link href={`${base}/transacoes`} className={cardLinkClass}>
            Ver extrato
          </Link>
        }
      >
        <CardTitle>Últimos lançamentos</CardTitle>
      </CardHeader>

      {list.isPending ? (
        <SkeletonRows rows={5} />
      ) : !list.data ? (
        <LoadError queries={[list]} what="os lançamentos" />
      ) : list.data.data.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nada lançado ainda. O botão “+” registra o primeiro.
        </p>
      ) : (
        <ul className="-my-1">
          {list.data.data.map((tx) => (
            <li key={tx.id} className="flex items-center gap-3 py-2">
              <CategoryAvatar name={tx.categoryName} type={tx.type} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{tx.description}</span>
                <span className="text-muted-foreground block truncate text-xs">
                  {formatShortDate(tx.date)} ·{' '}
                  {tx.type === 'TRANSFER'
                    ? `${tx.accountName} → ${tx.toAccountName ?? ''}`
                    : (tx.categoryName ?? 'Sem categoria')}
                </span>
              </span>
              <Money
                cents={tx.amountCents}
                signed={tx.type}
                className={cn(
                  'shrink-0 text-sm font-semibold',
                  tx.type === 'INCOME' && 'text-income',
                )}
              />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
