import type { Account, FreeEntry, FreeUntilMonthEnd } from '@fina/contracts';

/**
 * O que um lançamento ainda não salvo faria com o livre (UC-141).
 *
 * É uma PRÉVIA, e a única conta de dinheiro que a tela faz por conta própria:
 * perguntar à API a cada tecla para subtrair um número seria pior para todo
 * mundo. Salvo o lançamento, o número que vale é o que a API devolve.
 */
export interface DraftMoney {
  type: 'INCOME' | 'EXPENSE';
  amountCents: number;
  date: string;
  accountId: string;
  installments: number;
}

export type FreeEffect =
  | { kind: 'changes'; freeCents: number; deltaCents: number; laterCents: number }
  /** O dinheiro mexe, mas não no que está livre. */
  | { kind: 'outside'; reason: 'account' | 'before-balance' | 'next-month' };

export function freeAfter(
  free: FreeUntilMonthEnd,
  draft: DraftMoney,
  account: Pick<Account, 'initialBalanceDate'> | undefined,
): FreeEffect {
  const { details, period, freeCents } = free;
  const onCard = details.cards.some((card) => card.accountId === draft.accountId);
  const spendable = details.accounts.some((a) => a.accountId === draft.accountId);

  if (!onCard && !spendable) return { kind: 'outside', reason: 'account' };
  if (draft.date > period.to) return { kind: 'outside', reason: 'next-month' };
  // O saldo inicial já contém o que veio antes dele (§8.6).
  if (!onCard && account && draft.date < account.initialBalanceDate) {
    return { kind: 'outside', reason: 'before-balance' };
  }

  // Parcelado, só a primeira pesa agora: as outras são de faturas futuras. A
  // sobra da divisão vai na primeira, como a API faz.
  const count = onCard ? draft.installments : 1;
  const share = Math.floor(draft.amountCents / count);
  const now = share + (draft.amountCents - share * count);
  const deltaCents = draft.type === 'INCOME' ? now : -now;

  return {
    kind: 'changes',
    freeCents: freeCents + deltaCents,
    deltaCents,
    laterCents: draft.amountCents - now,
  };
}

const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/**
 * O previsto que este lançamento parece ser, para a tela perguntar antes de o
 * mesmo dinheiro contar duas vezes. O nome vale mais que o valor: uma conta que
 * varia chega com outro valor e o mesmo nome.
 */
export function plannedLookalike(
  free: FreeUntilMonthEnd,
  draft: Pick<DraftMoney, 'type' | 'amountCents'> & { description: string },
): FreeEntry | null {
  const entries = (draft.type === 'INCOME' ? free.details.incomes : free.details.outflows).filter(
    (entry) => entry.plannedItemId !== null,
  );

  const typed = plain(draft.description);
  const byName =
    typed.length >= 3
      ? entries.find((entry) => {
          const name = plain(entry.name);
          return name.length >= 3 && (name.includes(typed) || typed.includes(name));
        })
      : undefined;

  return byName ?? entries.find((entry) => entry.amountCents === draft.amountCents) ?? null;
}
