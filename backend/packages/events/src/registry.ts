/**
 * O catálogo de eventos (§9.2), tipado.
 *
 * Cada evento declara escopo e schema do payload. Publicar um evento que não
 * está aqui não compila; publicar com payload errado falha na hora, com a
 * mensagem do Zod.
 *
 * ETAPA 1: só `sys.ping`, que serve para provar o caminho api → outbox → relay
 * → NATS → worker de ponta a ponta. Cada etapa seguinte acrescenta os seus.
 */

import { z } from 'zod';
import { buildSubject, filterForName, type EventScope, type SubjectIds } from './subjects';

export interface EventDefinition<S extends z.ZodTypeAny = z.ZodTypeAny> {
  /** Nome curto, como no catálogo da §9.2: `transaction.created`. */
  readonly name: string;
  readonly scope: EventScope;
  readonly schema: S;
}

export type PayloadOf<D extends EventDefinition> = z.infer<D['schema']>;

function defineEvent<S extends z.ZodTypeAny>(
  name: string,
  scope: EventScope,
  schema: S,
): EventDefinition<S> {
  return { name, scope, schema };
}

/** Subject completo de um evento, com os ids do contexto. */
export function subjectOf(def: EventDefinition, ids: SubjectIds = {}): string {
  return buildSubject(def.scope, def.name, ids);
}

/** Filtro para um consumer durável escutar este evento em todos os escopos. */
export function filterOf(def: EventDefinition): string {
  return filterForName(def.scope, def.name);
}

// ------------------------------------------------------------------ etapa 1

export const SysPing = defineEvent(
  'ping',
  'sys',
  z.object({
    message: z.string(),
    /** Quem publicou: útil para ver o caminho completo no log. */
    origin: z.string(),
  }),
);

/**
 * Todos os eventos conhecidos. O worker usa para validar, o admin para listar.
 * Cada etapa registra os seus aqui.
 */
export const EVENTS = {
  SysPing,
} as const;

export type KnownEvent = (typeof EVENTS)[keyof typeof EVENTS];

export function findEventByName(name: string): KnownEvent | undefined {
  return Object.values(EVENTS).find((event) => event.name === name);
}
