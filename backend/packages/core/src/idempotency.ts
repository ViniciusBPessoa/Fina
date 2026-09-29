/**
 * UC-059 Não duplicar por falha de rede.
 *
 * O celular perde o sinal no meio do `POST`, o app repete, e o usuário fica com
 * duas transações iguais. O header `Idempotency-Key` resolve: a segunda chamada
 * com a mesma chave devolve a resposta da primeira, sem executar nada.
 *
 * Entra na etapa 2 porque o registro e o convite já se beneficiam, e porque é
 * infraestrutura de request — quando as transações chegarem na etapa 3, o
 * mecanismo já estará rodando e testado.
 */

import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '@fina/db';
import { ConflictError } from './ctx';

export interface StoredResponse {
  status: number;
  body: unknown;
}

/** O corpo da requisição, normalizado, para detectar reuso indevido da chave. */
export function hashRequest(body: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(body ?? null))
    .digest('hex');
}

/**
 * Procura uma resposta já dada para esta chave.
 *
 * Mesma chave + mesmo corpo → devolve a resposta original.
 * Mesma chave + corpo DIFERENTE → 409: a chave é do cliente, e reutilizá-la
 * para outra coisa é erro dele, não uma repetição legítima (§10).
 */
export async function findIdempotentResponse(
  prisma: PrismaClient,
  userId: string,
  key: string,
  body: unknown,
): Promise<StoredResponse | null> {
  const record = await prisma.idempotencyKey.findUnique({
    where: { userId_key: { userId, key } },
    select: { requestHash: true, responseStatus: true, responseBody: true },
  });

  if (!record) return null;

  if (record.requestHash !== hashRequest(body)) {
    throw new ConflictError(
      'Esta chave de idempotência já foi usada com outro conteúdo',
      'IDEMPOTENCY_KEY_REUSED',
    );
  }

  // `responseBody` é uma coluna Json NÃO anulável, e um 204 não tem corpo:
  // ele foi gravado como `JsonNull` e volta do Prisma como `null` de JavaScript.
  // Devolver `undefined` faz a repetição responder igual à primeira chamada —
  // com `null` o Nest escreveria o literal `null` no corpo de um 204.
  return {
    status: record.responseStatus,
    body: record.responseBody === null ? undefined : record.responseBody,
  };
}

export async function saveIdempotentResponse(
  prisma: PrismaClient,
  userId: string,
  key: string,
  body: unknown,
  response: StoredResponse,
): Promise<void> {
  await prisma.idempotencyKey.upsert({
    where: { userId_key: { userId, key } },
    create: {
      userId,
      key,
      requestHash: hashRequest(body),
      responseStatus: response.status,
      // Um 204 (revogar sessão, apagar anexo) chega aqui com `body` indefinido,
      // e para o Prisma `undefined` significa "campo não informado" — não
      // "nulo". Numa coluna obrigatória isso vira erro de validação, e antes
      // deste `??` ele derrubava o processo inteiro da API pela gravação de uma
      // resposta vazia. `JsonNull` grava o nulo do JSON, que é o que se quer.
      responseBody: (response.body ?? Prisma.JsonNull) as Prisma.InputJsonValue,
    },
    // Corrida entre duas chamadas simultâneas: a primeira a gravar vence e a
    // segunda não sobrescreve — as duas devolvem o mesmo resultado.
    update: {},
  });
}

/** UC-136. TTL de 24 h, no cron de limpeza. */
export async function purgeExpiredIdempotencyKeys(
  prisma: PrismaClient,
  olderThanHours = 24,
): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanHours * 60 * 60 * 1000);
  const { count } = await prisma.idempotencyKey.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });
  return count;
}

/** UC-136. Sessões expiradas ou revogadas há tempo suficiente. */
export async function purgeExpiredSessions(prisma: PrismaClient): Promise<number> {
  const { count } = await prisma.session.deleteMany({
    where: {
      OR: [
        { expiresAt: { lt: new Date() } },
        // Revogadas há mais de 30 dias: já não servem nem para detectar reuso
        { revokedAt: { lt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
      ],
    },
  });
  return count;
}
