/**
 * Ambiente validado uma vez, na subida.
 *
 * Um `.env` incompleto derruba o processo com a lista do que falta, em vez de
 * virar `undefined` no meio de um request três dias depois.
 */

import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url('DATABASE_URL precisa ser uma URL de conexão do Postgres'),
  NATS_URL: z.string().min(1),
  NATS_TOKEN: z.string().optional(),
  API_PORT: z.coerce.number().int().positive().default(3001),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  TZ: z.string().default('America/Sao_Paulo'),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (cached) return cached;

  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  · ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Configuração inválida:\n${problems}\n\nCopie o .env.example para .env.`);
  }

  cached = parsed.data;
  return cached;
}

export const APP_VERSION = '0.1.0';
export const SERVICE_NAME = 'api';
