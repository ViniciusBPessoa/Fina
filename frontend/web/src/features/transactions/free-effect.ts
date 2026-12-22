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
  | {
      kind: 'outside';
      reason: 'account' | 'before-balance' | 'next-month' | 'between' | 'savings-back';
    };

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

/**
 * O que mudar dinheiro de conta faria com o livre.
 *
 * Guardar cumpre o plano antes de diminuir o livre: o que o plano ainda pedia já
 * estava separado, e só o que passar disso sai do que dá para gastar.
 */
export function freeAfterTransfer(
  free: FreeUntilMonthEnd,
  draft: { amountCents: number; date: string },
  from: TransferEnd,
  to: TransferEnd,
): FreeEffect {
  const { components, details, period, freeCents } = free;
  const spendable = (end: TransferEnd) => details.accounts.some((a) => a.accountId === end.id);
  const [leaves, arrives] = [spendable(from), spendable(to)];

  if (leaves && arrives) return { kind: 'outside', reason: 'between' };
  if (!leaves && !arrives) return { kind: 'outside', reason: 'account' };
  if (draft.date > period.to) return { kind: 'outside', reason: 'next-month' };
  if (draft.date < (leaves ? from : to).initialBalanceDate) {
    return { kind: 'outside', reason: 'before-balance' };
  }

  const saving = (end: TransferEnd) => end.type === 'SAVINGS' || end.type === 'INVESTMENT';
  const thisMonth = draft.date >= period.from;
  const changes = (deltaCents: number): FreeEffect => ({
    kind: 'changes',
    freeCents: freeCents + deltaCents,
    deltaCents,
    laterCents: 0,
  });

  if (leaves) {
    const planned =
      saving(to) && thisMonth ? Math.min(draft.amountCents, components.savingsRemainingCents) : 0;
    return changes(planned - draft.amountCents);
  }

  // O que volta da poupança volta a faltar no plano, e quanto depende do que já
  // foi guardado além dele, que não vem no resumo. Melhor dizer isso que chutar.
  if (saving(from) && thisMonth && details.savingsTargetCents > 0) {
    return { kind: 'outside', reason: 'savings-back' };
  }
  return changes(draft.amountCents);
}

type TransferEnd = Pick<Account, 'id' | 'type' | 'initialBalanceDate'>;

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
