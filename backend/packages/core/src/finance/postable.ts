/**
 * "Esta conta aceita lançamento?" — a pergunta, num lugar só.
 *
 * Ela é feita em três caminhos diferentes: ao criar ou editar um lançamento
 * (etapa 3), ao cadastrar um previsto que aponta para a conta e ao confirmar
 * uma ocorrência (etapa 4). Se a regra vivesse em cada um deles, o usuário
 * receberia três mensagens diferentes para a mesma recusa — e a que fala da
 * etapa 8 teria que ser atualizada em três lugares quando o cartão chegar.
 */

import { ConflictError } from '../ctx';

export interface PostableAccount {
  type: string;
  name: string;
  archivedAt: Date | null;
}

/**
 * Cartão barra por pendência declarada da etapa 3: lançar em cartão exige
 * resolver a fatura, que mora na etapa 8. Barrar aqui é o que evita transação
 * de cartão sem `invoiceId`.
 */
export function assertPostable(account: PostableAccount): void {
  if (account.type === 'CREDIT_CARD') {
    throw new ConflictError(
      `"${account.name}" é um cartão de crédito. Lançar em cartão chega na etapa 8, junto com a fatura.`,
      'CREDIT_CARD_NOT_READY',
    );
  }
  if (account.archivedAt) {
    throw new ConflictError(
      `"${account.name}" está arquivada e não recebe lançamento. Desarquive para usá-la.`,
      'ACCOUNT_ARCHIVED',
    );
  }
}
