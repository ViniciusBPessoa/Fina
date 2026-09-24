/**
 * A porta de entrada dos apps para a infraestrutura de dados.
 *
 * A API e o worker NÃO importam @fina/db nem @prisma/client — o lint quebra o
 * build se tentarem (§4.3). Mas alguém precisa criar o cliente e injetá-lo no
 * `Ctx`. Esse alguém é aqui: `core` é a única camada que enxerga o banco, e
 * reexporta só o handle e o tipo, nunca o construtor de queries.
 *
 * Na prática: os apps ganham um `prisma` para colocar no contexto e passar
 * adiante, e continuam sem conseguir escrever uma query sozinhos.
 */

import {
  disconnectPrisma,
  getPrisma,
  releaseAdvisoryLock,
  tryAdvisoryLock,
  type PrismaClient,
} from '@fina/db';

export type { PrismaClient };

/** O cliente do processo. Singleton: um pool por serviço, não um por reload. */
export function createPrisma(): PrismaClient {
  return getPrisma();
}

export { disconnectPrisma };

/** `true` se o banco responde. Vai para o `/health` dos dois serviços. */
export async function pingDatabase(prisma: PrismaClient): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

/**
 * Executa um job com lock, para que duas réplicas do worker não rodem o mesmo
 * cron ao mesmo tempo (§9.7). Quem não pegou o lock simplesmente não roda —
 * não é erro, é o funcionamento esperado.
 */
export async function withJobLock<T>(
  prisma: PrismaClient,
  jobName: string,
  fn: () => Promise<T>,
): Promise<{ ran: boolean; result?: T }> {
  const acquired = await tryAdvisoryLock(prisma, jobName);
  if (!acquired) return { ran: false };

  try {
    const result = await fn();
    return { ran: true, result };
  } finally {
    await releaseAdvisoryLock(prisma, jobName);
  }
}
