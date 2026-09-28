/**
 * Subjects (§9.1).
 *
 *   fina.ws.{workspaceId}.{aggregate}.{action}   domínio financeiro
 *   fina.user.{userId}.{aggregate}.{action}      identidade
 *   fina.sys.{action}                            sistema
 *   fina.dlq.{consumer}                          mensagens esgotadas
 *
 * O catálogo da §9.2 usa a forma curta (`transaction.created`); o prefixo é
 * montado aqui, a partir do escopo do evento e dos ids do envelope. Ninguém
 * escreve subject à mão.
 */

export const STREAM_NAME = 'FINA';
export const STREAM_WILDCARD = 'fina.>';

export type EventScope = 'ws' | 'user' | 'sys';

export class SubjectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SubjectError';
  }
}

export interface SubjectIds {
  workspaceId?: string;
  userId?: string;
}

/** Monta o subject completo de um evento a partir do escopo e do nome curto. */
export function buildSubject(scope: EventScope, name: string, ids: SubjectIds = {}): string {
  switch (scope) {
    case 'ws':
      if (!ids.workspaceId) {
        throw new SubjectError(`o evento "${name}" é de workspace e exige workspaceId`);
      }
      return `fina.ws.${ids.workspaceId}.${name}`;
    case 'user':
      if (!ids.userId) {
        throw new SubjectError(`o evento "${name}" é de usuário e exige userId`);
      }
      return `fina.user.${ids.userId}.${name}`;
    case 'sys':
      return `fina.sys.${name}`;
  }
}

/** Tudo que acontece num workspace — o SSE assina isto (§9.4). */
export function workspaceWildcard(workspaceId: string): string {
  return `fina.ws.${workspaceId}.>`;
}

/** Tudo que acontece com um usuário. */
export function userWildcard(userId: string): string {
  return `fina.user.${userId}.>`;
}

/** Filtro de um consumer durável por nome curto, em todos os workspaces. */
export function filterForName(scope: EventScope, name: string): string {
  switch (scope) {
    case 'ws':
      return `fina.ws.*.${name}`;
    case 'user':
      return `fina.user.*.${name}`;
    case 'sys':
      return `fina.sys.${name}`;
  }
}

/** Tudo que foi para a DLQ, de qualquer consumer. */
export const DLQ_WILDCARD = 'fina.dlq.>';

export function dlqSubject(consumer: string): string {
  return `fina.dlq.${consumer}`;
}

/** Quebra um subject de volta em partes. Útil no SSE e no admin. */
export function parseSubject(subject: string): {
  scope: EventScope;
  name: string;
  workspaceId?: string;
  userId?: string;
} {
  const parts = subject.split('.');
  if (parts[0] !== 'fina') throw new SubjectError(`subject fora do namespace: ${subject}`);

  if (parts[1] === 'ws') {
    return { scope: 'ws', workspaceId: parts[2], name: parts.slice(3).join('.') };
  }
  if (parts[1] === 'user') {
    return { scope: 'user', userId: parts[2], name: parts.slice(3).join('.') };
  }
  if (parts[1] === 'sys') {
    return { scope: 'sys', name: parts.slice(2).join('.') };
  }
  throw new SubjectError(`escopo desconhecido em: ${subject}`);
}
