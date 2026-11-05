/**
 * Infra dos testes de integração (§14).
 *
 * Postgres de VERDADE, não mock. As coisas que estes testes precisam provar —
 * unique parcial, transação que desfaz tudo, isolamento entre workspaces —
 * são justamente as que um mock não tem como errar, e por isso não provaria
 * nada.
 *
 * O banco é o `fina_test` no mesmo container do desenvolvimento. Trocar por
 * Testcontainers depois é questão de mudar a URL: nada aqui depende de o
 * container ser desta ou daquela forma.
 */

// Pelo @fina/db, e não por @prisma/client direto: é a mesma porta que o core
// usa, e o pnpm nem resolveria a dependência indireta a partir daqui.
import { PrismaClient } from '@fina/db';
import { uuidv7 } from '@fina/utils';
import type { Ctx } from '../src/ctx';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://fina:fina@localhost:5432/fina_test';

export const prisma = new PrismaClient({ datasourceUrl: TEST_DATABASE_URL });

/**
 * Limpa tudo entre os testes.
 *
 * `TRUNCATE ... CASCADE` em vez de `deleteMany` por tabela: é uma ida ao banco
 * só, não depende da ordem das chaves estrangeiras e não deixa resto quando
 * uma tabela nova aparece no schema.
 *
 * O `ORDER BY tablename` não é estética. `TRUNCATE` pega ACCESS EXCLUSIVE em
 * cada tabela, na ordem em que elas aparecem na lista, e `pg_tables` não
 * promete ordem nenhuma. Duas limpezas concorrentes com listas em ordens
 * diferentes pegam as travas cruzadas e o Postgres mata uma com deadlock
 * (40P01). Ordenar faz a segunda ESPERAR em vez de morrer. Acontecia de
 * verdade: a suíte passava isolada e falhava dentro do `pnpm test`, onde o
 * CPU disputado deixa o processo de um arquivo se sobrepor ao do próximo.
 */
export async function resetDatabase(): Promise<void> {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
    ORDER BY tablename
  `;

  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  if (list) await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} CASCADE`);
}

export function ctxFor(actorId: string, workspaceId?: string): Ctx {
  return { prisma, actorId, workspaceId, requestId: `test-${uuidv7()}` };
}

/** Contexto sem ator identificado, para registro e login. */
export const anonCtx: Ctx = { prisma, actorId: '', requestId: 'test-anon' };

export async function closeDatabase(): Promise<void> {
  await prisma.$disconnect();
}
