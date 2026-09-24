/**
 * @fina/db — camada de infraestrutura do banco (§4.2).
 *
 * Só @fina/core importa este pacote. A API e o worker falam com o banco
 * exclusivamente por casos de uso, e o ESLint quebra o build se tentarem o
 * atalho (§4.3).
 */

import { PrismaClient } from '@prisma/client';

export * from '@prisma/client';
export { PrismaClient };

/**
 * Tipo do cliente dentro de uma transação. Todo caso de uso recebe isto, e não
 * o PrismaClient inteiro, justamente para não conseguir abrir outra transação
 * por dentro nem escapar da que já está aberta.
 */
export type PrismaTx = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'
>;

let singleton: PrismaClient | undefined;

/**
 * Um cliente por processo. Em dev o Next e o Nest recarregam módulos várias
 * vezes; sem o singleton, cada reload abriria um pool novo e o Postgres
 * chegaria no limite de conexões em poucos minutos.
 */
export function getPrisma(): PrismaClient {
  if (!singleton) {
    singleton = new PrismaClient({
      log:
        process.env.NODE_ENV === 'production'
          ? ['warn', 'error']
          : ['warn', 'error'],
    });
  }
  return singleton;
}

export async function disconnectPrisma(): Promise<void> {
  if (singleton) {
    await singleton.$disconnect();
    singleton = undefined;
  }
}

/**
 * Lock de job por nome, para que duas réplicas do worker não rodem o mesmo
 * cron ao mesmo tempo (§9.7). O lock cai sozinho quando a sessão termina.
 *
 * Devolve `false` quando outra réplica já está com o job.
 */
export async function tryAdvisoryLock(prisma: PrismaClient, jobName: string): Promise<boolean> {
  const key = hashJobName(jobName);
  const rows = await prisma.$queryRaw<
    Array<{ locked: boolean }>
  >`SELECT pg_try_advisory_lock(${key}::bigint) AS locked`;
  return rows[0]?.locked === true;
}

export async function releaseAdvisoryLock(prisma: PrismaClient, jobName: string): Promise<void> {
  const key = hashJobName(jobName);
  await prisma.$queryRaw`SELECT pg_advisory_unlock(${key}::bigint)`;
}

/** Hash estável de 63 bits (o advisory lock usa bigint com sinal). */
function hashJobName(name: string): bigint {
  let hash = 0xcbf29ce484222325n;
  for (const char of name) {
    hash ^= BigInt(char.charCodeAt(0));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return BigInt.asIntN(64, hash);
}

export * from './default-categories';
