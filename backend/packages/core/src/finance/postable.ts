/**
 * "Esta conta aceita lançamento?" — a pergunta, num lugar só.
 *
 * Ela é feita em quatro caminhos diferentes: ao criar ou editar um lançamento
 * (etapa 3), ao cadastrar um previsto que aponta para a conta, ao confirmar
 * uma ocorrência (etapa 4) e ao parcelar uma compra (etapa 8). Se a regra
 * vivesse em cada um deles, o usuário receberia quatro mensagens diferentes
 * para a mesma recusa.
 *
 * A trava de cartão que existia aqui saiu na etapa 8: compra em cartão agora
 * resolve a fatura em `resolveInvoiceFor`, e deixar de barrar aqui é
 * justamente o que libera o previsto recorrente no cartão (a assinatura, a
 * mensalidade) a valer como qualquer outro.
 */

import { ConflictError } from '../ctx';

export interface PostableAccount {
  type: string;
  name: string;
  archivedAt: Date | null;
}

export function assertPostable(account: PostableAccount): void {
  if (account.archivedAt) {
    throw new ConflictError(
      `"${account.name}" está arquivada e não recebe lançamento. Desarquive para usá-la.`,
      'ACCOUNT_ARCHIVED',
    );
  }
}

/**
 * Cartão não é origem de transferência.
 *
 * Sair dinheiro DE um cartão é saque em cartão de crédito — uma operação de
 * crédito com juros próprios, fora do escopo do MVP (§6.3). Deixar passar
 * criaria um lançamento que não entra em fatura nenhuma e que some do controle
 * do limite. A transferência PARA o cartão continua valendo: é o pagamento da
 * fatura (UC-068).
 */
export function assertNotCardSource(account: PostableAccount): void {
  if (account.type === 'CREDIT_CARD') {
    throw new ConflictError(
      `"${account.name}" é um cartão: dele só saem compras e para ele só entram pagamentos de fatura.`,
      'CARD_CANNOT_SEND_TRANSFER',
    );
  }
}
