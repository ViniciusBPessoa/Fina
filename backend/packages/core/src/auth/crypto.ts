/**
 * As primitivas de segredo da aplicação (§13).
 *
 * Três regras que valem para o arquivo inteiro:
 *
 *  1. **Nada reversível.** Senha e token só existem em claro no momento em que
 *     são criados ou verificados. O banco guarda hash.
 *  2. **Comparação em tempo constante.** Comparar hash com `===` vaza
 *     informação pelo tempo de execução.
 *  3. **O token vai para o usuário, o hash fica no banco.** Quem tem acesso ao
 *     dump do banco não consegue entrar na conta de ninguém.
 */

import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import argon2 from 'argon2';

/**
 * argon2**id**, não argon2i nem argon2d: é a variante recomendada por resistir
 * tanto a ataque de canal lateral quanto a GPU.
 *
 * Os parâmetros são os padrões recomendados pela OWASP; `memoryCost` é o que
 * de fato encarece o ataque em hardware dedicado.
 */
const ARGON2_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
};

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    // hash corrompido ou em formato desconhecido: nega, não explode
    return false;
  }
}

/**
 * Um hash falso, usado para gastar o mesmo tempo quando o e-mail não existe.
 *
 * Sem isso, o login responde visivelmente mais rápido para e-mail inexistente
 * (não roda argon2) do que para senha errada — e isso é um oráculo de quem tem
 * conta no sistema. A §13 exige que os dois casos sejam indistinguíveis.
 */
let dummyHash: string | undefined;

export async function wastePasswordTime(password: string): Promise<false> {
  dummyHash ??= await hashPassword('senha-que-nunca-sera-usada-por-ninguem');
  await verifyPassword(dummyHash, password);
  return false;
}

/**
 * Token opaco para refresh, convite e reset: 32 bytes de aleatoriedade real.
 *
 * base64url em vez de hex porque cabe numa URL sem escape e fica mais curto.
 */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/**
 * O que vai para o banco. SHA-256 e não argon2 de propósito: estes tokens já
 * têm 256 bits de entropia, então não há o que uma função lenta proteja — e
 * lentidão aqui custaria em toda renovação de sessão.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Comparação de hashes em tempo constante. */
export function tokensMatch(hashA: string, hashB: string): boolean {
  const a = Buffer.from(hashA, 'hex');
  const b = Buffer.from(hashB, 'hex');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
