import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url(),
  NATS_URL: z.string().min(1),
  NATS_TOKEN: z.string().optional(),
  WORKER_PORT: z.coerce.number().int().positive().default(3002),
  /** Onde os extratos e comprovantes ficam. Volume compartilhado API/worker. */
  UPLOAD_DIR: z.string().default('./data/uploads'),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().default(10),

  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  TZ: z.string().default('America/Sao_Paulo'),

  // E-mail é OPCIONAL (UC-125). Sem `SMTP_HOST` o worker sobe igual e só o
  // canal de e-mail fica desligado — por isso nada aqui é obrigatório.
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().default('Fina <fina@localhost>'),
  /** Para os links dentro do e-mail apontarem para a aplicação certa. */
  APP_URL: z.string().url().default('http://localhost:3000'),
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
export const SERVICE_NAME = 'worker';
