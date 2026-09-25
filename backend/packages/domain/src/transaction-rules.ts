/**
 * As regras de forma do lançamento (§8.4), puras.
 *
 * O Zod já checa a forma do que chega pela API (`checkTransactionShape` em
 * @fina/contracts). Estas funções checam o registro FINAL — o que vai para o
 * banco depois de um PATCH parcial ser mesclado com o que já existia, ou o que
 * o worker monta sozinho ao confirmar um previsto. É a checagem que não pode
 * ser pulada por quem não passou pelo HTTP.
 */

import { RuleViolation } from './errors';

export interface TransactionShape {
  type: 'INCOME' | 'EXPENSE' | 'TRANSFER';
  accountId: string;
  toAccountId?: string | null;
  categoryId?: string | null;
  amountCents: number;
}

export interface AccountShape {
  id: string;
  currency: string;
  archivedAt?: Date | string | null;
}

/**
 * A forma do registro, sem ir ao banco.
 *
 * Boa parte disto também está como CHECK constraint no Postgres (§8.4). A
 * duplicação é deliberada: a constraint é a rede de segurança que pega qualquer
 * caminho de escrita, e esta função é a que produz uma mensagem que o usuário
 * entende em vez de um erro de driver.
 */
export function assertTransactionShape(tx: TransactionShape): void {
  if (!Number.isInteger(tx.amountCents) || tx.amountCents <= 0) {
    throw new RuleViolation(
      'O valor precisa ser maior que zero; a direção vem do tipo do lançamento',
      'AMOUNT_NOT_POSITIVE',
    );
  }

  if (tx.type === 'TRANSFER') {
    if (!tx.toAccountId) {
      throw new RuleViolation('Transferência precisa de conta de destino', 'TRANSFER_NO_TARGET');
    }
    if (tx.toAccountId === tx.accountId) {
      throw new RuleViolation(
        'A conta de destino precisa ser diferente da de origem',
        'TRANSFER_SAME_ACCOUNT',
      );
    }
    if (tx.categoryId) {
      throw new RuleViolation(
        'Transferência não tem categoria: não é receita nem despesa',
        'TRANSFER_WITH_CATEGORY',
      );
    }
    return;
  }

  if (tx.toAccountId) {
    throw new RuleViolation('Só transferência tem conta de destino', 'TARGET_ON_NON_TRANSFER');
  }
}

/**
 * UC-048. As duas pontas precisam ser da mesma moeda.
 *
 * Sem taxa de câmbio no registro, transferir entre moedas diferentes produziria
 * um saldo que não corresponde a dinheiro nenhum: sairiam 100 de uma conta em
 * reais e entrariam 100 numa em dólares.
 */
export function assertTransferAccounts(from: AccountShape, to: AccountShape): void {
  if (from.id === to.id) {
    throw new RuleViolation(
      'A conta de destino precisa ser diferente da de origem',
      'TRANSFER_SAME_ACCOUNT',
    );
  }
  if (from.currency !== to.currency) {
    throw new RuleViolation(
      `Não dá para transferir entre contas de moedas diferentes (${from.currency} e ${to.currency})`,
      'TRANSFER_CURRENCY_MISMATCH',
    );
  }
}

/** A categoria precisa ser da mesma direção do lançamento (UC-046, UC-047). */
export function assertCategoryMatchesType(
  transactionType: 'INCOME' | 'EXPENSE' | 'TRANSFER',
  categoryType: 'INCOME' | 'EXPENSE',
): void {
  if (transactionType === 'TRANSFER') {
    throw new RuleViolation(
      'Transferência não tem categoria: não é receita nem despesa',
      'TRANSFER_WITH_CATEGORY',
    );
  }
  if (transactionType !== categoryType) {
    const esperado = transactionType === 'INCOME' ? 'receita' : 'despesa';
    throw new RuleViolation(
      `Esta categoria é de ${categoryType === 'INCOME' ? 'receita' : 'despesa'}, e o lançamento é de ${esperado}`,
      'CATEGORY_TYPE_MISMATCH',
    );
  }
}

/**
 * Normaliza a descrição (§9.6).
 *
 * Colapsa espaços e tira o lixo que extrato de banco costuma trazer. O
 * resultado é o que vai para o banco: é ele que o usuário vê na tabela, e na
 * etapa 9 é dele que sai o `importHash` que detecta a linha repetida. Por isso
 * a normalização entra AGORA e não junto com a importação — mudar a regra
 * depois mudaria o hash de tudo que já foi importado.
 */
export function normalizeDescription(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

/** Forma canônica para comparação: sem acento, sem caixa, sem pontuação. */
export function descriptionKey(raw: string): string {
  return normalizeDescription(raw)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
